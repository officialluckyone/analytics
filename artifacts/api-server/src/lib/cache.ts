/**
 * Simple in-memory cache with per-entry TTL.
 * Used to avoid hammering platform rate limits — 15-minute default TTL.
 * Pass ?refresh=true on any analytics endpoint to bypass the cache.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T> {
  private store = new Map<string, CacheEntry<T>>();
  private readonly ttlMs: number;

  constructor(ttlMinutes = 15) {
    this.ttlMs = ttlMinutes * 60 * 1000;
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  /** Delete all entries whose key matches the predicate. Returns count removed. */
  deleteWhere(predicate: (key: string) => boolean): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (predicate(key)) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  /** Remove all expired entries (call periodically if memory is a concern). */
  prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (now > entry.expiresAt) this.store.delete(key);
    }
  }
}

/** Shared cache for all analytics payloads. Typed as unknown; callers narrow at use. */
export const analyticsCache = new TtlCache<unknown>(15);

export function cacheKey(...parts: (string | number)[]): string {
  return parts.join(":");
}
