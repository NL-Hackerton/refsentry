import type { CacheStore } from '../core/http';

const PREFIX = 'refsentry:v1:';
const TTL_MS = 7 * 24 * 3600 * 1000;

/** Browser cache for API answers (7 days). Falls back to memory when storage is full or unavailable. */
export class LocalCache implements CacheStore {
  private memory = new Map<string, unknown>();
  /** Keys answered from storage during the current run; used to label results as cached. */
  hits = 0;

  async get(key: string): Promise<unknown | undefined> {
    if (this.memory.has(key)) {
      this.hits++;
      return this.memory.get(key);
    }
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (!raw) return undefined;
      const { t, v } = JSON.parse(raw) as { t: number; v: unknown };
      if (Date.now() - t > TTL_MS) {
        localStorage.removeItem(PREFIX + key);
        return undefined;
      }
      this.memory.set(key, v);
      this.hits++;
      return v;
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    this.memory.set(key, value);
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify({ t: Date.now(), v: value }));
    } catch {
      // Quota exceeded: drop our oldest half and keep going with the in-memory copy.
      const keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX));
      for (const k of keys.slice(0, Math.ceil(keys.length / 2))) localStorage.removeItem(k);
    }
  }
}
