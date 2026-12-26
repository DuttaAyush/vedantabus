interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const store = new Map<string, CacheEntry<any>>();

/**
 * Reads a cached catalog payload by key. Disabled in unit/integration tests so mocked DB calls always execute.
 */
export function getCatalogCache<T>(key: string): T | null {
  if (process.env.NODE_ENV === 'test') return null;
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

/**
 * Stores a public catalog payload in memory with a bounded TTL.
 */
export function setCatalogCache<T>(key: string, value: T, ttlMs = 60_000): void {
  if (process.env.NODE_ENV === 'test') return;
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

/**
 * Clears cached entries matching a prefix (or all entries if omitted).
 */
export function invalidateCatalogCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}
