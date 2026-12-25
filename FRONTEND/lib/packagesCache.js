import { apiFetch } from '@/lib/api';

const CACHE_KEY = 'vedantabus_packages_cache_v1';
let memoryCache = null;
let inFlightPromise = null;

/**
 * Returns cached live packages from memory or sessionStorage (no static fallback).
 */
export function getCachedPackages() {
  if (Array.isArray(memoryCache) && memoryCache.length > 0) {
    return memoryCache;
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          memoryCache = parsed;
          return parsed;
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  return [];
}

/**
 * Prefetches /api/packages in the background (deduplicated) and updates memory + sessionStorage cache.
 */
export async function prefetchPackages(force = false) {
  if (!force && inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await apiFetch('/api/packages');
      if (!res.ok) {
        throw new Error(`Failed to fetch packages (${res.status})`);
      }
      const data = await res.json();
      const items = Array.isArray(data) ? data : data.data || [];
      memoryCache = items;
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify(items));
        } catch {
          // Ignore quota errors
        }
      }
      return items;
    } catch (err) {
      console.warn('[packagesCache] Live fetch failed:', err?.message || err);
      throw err;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}
