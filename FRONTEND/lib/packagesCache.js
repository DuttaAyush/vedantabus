import { apiFetch } from '@/lib/api';
import { allPackagesData } from '@/lib/data/packagesData';

const CACHE_KEY = 'vedantabus_packages_cache_v1';
let memoryCache = null;
let inFlightPromise = null;

/**
 * Normalizes static packagesData into the shape expected by /packages cards & modals.
 */
export function getStaticPackages() {
  const raw = Object.values(allPackagesData);
  return Array.from(new Map(raw.map((item) => [item.id, item])).values()).map((p) => ({
    ...p,
    destinations: p.subtitle || p.destinations,
    description: p.description || p.shortPlan || p.subtitle,
    price: `₹${Number(p.basePrice).toLocaleString('en-IN')}`,
    pricePerPerson: p.basePrice,
  }));
}

/**
 * Returns the freshest available package list synchronously (memory -> sessionStorage -> static fallback).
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

  return getStaticPackages();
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
      if (res.ok) {
        const data = await res.json();
        const items = Array.isArray(data) ? data : data.data || [];
        if (items.length > 0) {
          memoryCache = items;
          if (typeof window !== 'undefined') {
            try {
              sessionStorage.setItem(CACHE_KEY, JSON.stringify(items));
            } catch {
              // Ignore quota errors
            }
          }
          return items;
        }
      }
    } catch (err) {
      console.warn('[packagesCache] Prefetch failed, using cached/static packages:', err?.message || err);
    } finally {
      inFlightPromise = null;
    }
    return getCachedPackages();
  })();

  return inFlightPromise;
}
