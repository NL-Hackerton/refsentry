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

export interface HostLimit {
  perHost: number;
  minIntervalMs: number;
}

export interface HttpOptions {
  cache?: CacheStore;
  /** Max concurrent requests per host. */
  perHost?: number;
  /** Minimum spacing between request starts on one host (ms). */
  minIntervalMs?: number;
  /** Stricter limits for specific hosts (e.g. Crossref's public pool). */
  hostLimits?: Record<string, HostLimit>;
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
      hostLimits: opts.hostLimits ?? {},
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
    if (Date.now() < downUntil) throw new SourceUnavailableError(host, 'paused after its quota or rate limit was reached');
    let lastReason = 'unknown error';
    for (let attempt = 0; attempt <= this.opts.retries; attempt++) {
      if (attempt > 0) await sleep(800 * 2 ** (attempt - 1) + Math.random() * 300);
      const release = await this.acquire(host);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs);
        let res: Response;
        let body: unknown = null;
        try {
          res = await this.opts.fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
          // The timeout covers the body too: a stalled body must not hold the host slot forever.
          if (res.status === 200) body = await res.json();
        } finally {
          clearTimeout(timer);
        }
        if (res.status === 200 || res.status === 404) {
          try {
            await this.opts.cache?.set(url, { status: res.status, body });
          } catch {
            // The cache is best-effort (storage may be blocked); never lose a good answer because of it.
          }
          return { status: res.status, body, cached: false };
        }
        lastReason = `HTTP ${res.status}`;
        const retryAfter = Number(res.headers.get('retry-after') ?? 0);
        const githubLimit = res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0';
        if ((res.status === 429 && retryAfter > 30) || githubLimit) {
          // A long Retry-After (or GitHub's hourly limit) is a quota, not a burst: stop asking this endpoint for a while.
          this.downUntil.set(scope, Date.now() + 5 * 60_000);
          throw new SourceUnavailableError(host, githubLimit ? 'hourly rate limit reached' : 'daily quota exhausted');
        }
        if (res.status === 429 && retryAfter > 0) await sleep(retryAfter * 1000);
        if (res.status !== 429 && res.status < 500) {
          // Other client errors (400 for malformed DOI etc.) are definitive for this URL but not cached.
          return { status: res.status, body: null, cached: false };
        }
      } catch (err) {
        if (err instanceof SourceUnavailableError) throw err;
        // Browsers report a rate-limited response without CORS headers as a network error; back off and retry.
        lastReason = err instanceof Error ? err.message : String(err);
      } finally {
        release();
      }
    }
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
    const limit = this.opts.hostLimits[host] ?? { perHost: this.opts.perHost, minIntervalMs: this.opts.minIntervalMs };
    while (queue.active >= limit.perHost) {
      const { promise, resolve } = Promise.withResolvers<void>();
      queue.waiters.push(resolve);
      await promise;
    }
    queue.active++;
    const wait = queue.lastStart + limit.minIntervalMs - Date.now();
    queue.lastStart = Math.max(Date.now(), queue.lastStart + limit.minIntervalMs);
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
