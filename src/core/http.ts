export interface CacheStore {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export interface JsonResponse {
  status: number;
  body: unknown;
  cached: boolean;
}

export class SourceUnavailableError extends Error {
  readonly host: string;
  readonly reason: string;
  constructor(host: string, reason: string) {
    super(`${host}: ${reason}`);
    this.host = host;
    this.reason = reason;
  }
}

interface HostQueue {
  active: number;
  waiters: Array<() => void>;
  lastStart: number;
}

export interface HttpOptions {
  cache?: CacheStore;
  /** Max concurrent requests per host. */
  perHost?: number;
  /** Minimum spacing between request starts on one host (ms). */
  minIntervalMs?: number;
  retries?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Small polite HTTP client: per-host concurrency limit, request spacing, exponential backoff on 429/5xx,
 * and a pluggable cache. Only successful (200) and definitive-not-found (404) answers are cached,
 * so transient failures are never remembered as "not found".
 */
export class Http {
  private queues = new Map<string, HostQueue>();
  private downUntil = new Map<string, number>();
  private readonly opts: Required<Omit<HttpOptions, 'cache'>> & { cache?: CacheStore };

  constructor(opts: HttpOptions = {}) {
    this.opts = {
      perHost: opts.perHost ?? 2,
      minIntervalMs: opts.minIntervalMs ?? 120,
      retries: opts.retries ?? 3,
      timeoutMs: opts.timeoutMs ?? 15000,
      fetchImpl: opts.fetchImpl ?? globalThis.fetch.bind(globalThis),
      cache: opts.cache,
    };
  }

  async getJson(url: string): Promise<JsonResponse> {
    const cached = await this.opts.cache?.get(url);
    if (cached !== undefined) {
      const c = cached as { status: number; body: unknown };
      return { status: c.status, body: c.body, cached: true };
    }
    const u = new URL(url);
    const host = u.host;
    // Breaker scope: one endpoint family per host. Quotas differ per endpoint (OpenAlex full-text search is metered,
    // its autocomplete and record lookups are not), so an exhausted search must not block the free endpoints.
    const scope = `${host}/${u.pathname.split('/')[1] ?? ''}${u.searchParams.has('search') ? '?search' : ''}`;
    const downUntil = this.downUntil.get(scope) ?? 0;
    if (Date.now() < downUntil) throw new SourceUnavailableError(host, 'temporarily unavailable (recent failures or quota exhausted)');
    let lastReason = 'unknown error';
    for (let attempt = 0; attempt <= this.opts.retries; attempt++) {
      if (attempt > 0) await sleep(800 * 2 ** (attempt - 1) + Math.random() * 300);
      const release = await this.acquire(host);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
        let res: Response;
        try {
          res = await this.opts.fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
        } finally {
          clearTimeout(timer);
        }
        if (res.status === 200 || res.status === 404) {
          const body = res.status === 200 ? await res.json() : null;
          await this.opts.cache?.set(url, { status: res.status, body });
          return { status: res.status, body, cached: false };
        }
        lastReason = `HTTP ${res.status}`;
        if (res.status === 429 && Number(res.headers.get('retry-after') ?? 0) > 30) {
          // A long Retry-After means a daily quota, not a burst limit: stop asking this host for a while.
          lastReason = 'daily quota exhausted';
          break;
        }
        if (res.status !== 429 && res.status < 500) {
          // Other client errors (400 for malformed DOI etc.) are definitive for this URL but not cached.
          return { status: res.status, body: null, cached: false };
        }
      } catch (err) {
        lastReason = err instanceof Error ? err.message : String(err);
      } finally {
        release();
      }
    }
    // Circuit breaker: after a host has failed every retry, skip it for five minutes instead of stalling each reference.
    this.downUntil.set(scope, Date.now() + 5 * 60_000);
    throw new SourceUnavailableError(host, lastReason);
  }

  /** Forget recent host failures (user-initiated retry). */
  resetBreaker(): void {
    this.downUntil.clear();
  }

  private async acquire(host: string): Promise<() => void> {
    let q = this.queues.get(host);
    if (!q) {
      q = { active: 0, waiters: [], lastStart: 0 };
      this.queues.set(host, q);
    }
    const queue = q;
    while (queue.active >= this.opts.perHost) {
      const { promise, resolve } = Promise.withResolvers<void>();
      queue.waiters.push(resolve);
      await promise;
    }
    queue.active++;
    const wait = queue.lastStart + this.opts.minIntervalMs - Date.now();
    queue.lastStart = Math.max(Date.now(), queue.lastStart + this.opts.minIntervalMs);
    if (wait > 0) await sleep(wait);
    return () => {
      queue.active--;
      queue.waiters.shift()?.();
    };
  }
}

function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}
