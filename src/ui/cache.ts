import type { CacheStore } from '../core/http';

const PREFIX = 'refsentry:v1:';
const TTL_MS = 7 * 24 * 3600 * 1000;

/** Browser cache for API answers (7 days). Falls back to memory when storage is full or unavailable. */
export class LocalCache implements CacheStore {
  private memory = new Map<string, unknown>();

  async get(key: string): Promise<unknown | undefined> {
    if (this.memory.has(key)) return this.memory.get(key);
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (!raw) return undefined;
      const { t, v } = JSON.parse(raw) as { t: number; v: unknown };
      if (Date.now() - t > TTL_MS) {
        localStorage.removeItem(PREFIX + key);
        return undefined;
      }
      this.memory.set(key, v);
      return v;
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    this.memory.set(key, value);
    const entry = JSON.stringify({ t: Date.now(), v: value });
    try {
      localStorage.setItem(PREFIX + key, entry);
    } catch {
      // Quota exceeded or storage blocked: evict entries older than a day (or all of ours), then try once more.
      try {
        const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
        const old = keys.filter((k) => {
          try {
            return Date.now() - ((JSON.parse(localStorage.getItem(k) ?? '{}') as { t?: number }).t ?? 0) > 24 * 3600 * 1000;
          } catch {
            return true;
          }
        });
        for (const k of old.length ? old : keys) localStorage.removeItem(k);
        localStorage.setItem(PREFIX + key, entry);
      } catch {
        // Storage unavailable: the in-memory copy still serves this session.
      }
    }
  }
}
