const rawApiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

function resolveApiBaseUrl() {
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    rawApiUrl.startsWith('http://') &&
    !rawApiUrl.includes('localhost') &&
    !rawApiUrl.includes('127.0.0.1')
  ) {
    return rawApiUrl.replace(/^http:\/\//i, 'https://');
  }
  return rawApiUrl;
}

export const API_BASE_URL = resolveApiBaseUrl();

/**
 * Generates a UUID v4 safely across both HTTPS secure contexts and HTTP LAN mobile browsers.
 */
export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * apiFetch — authenticated fetch for the customer frontend.
 *
 * Auth strategy (in priority order):
 * 1. httpOnly cookie sent automatically by the browser (credentials: 'include')
 * 2. Fallback: Bearer token from localStorage (for dev/compat)
 */
export async function apiFetch(endpoint, options = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;

  // Try reading token from localStorage as fallback (dev mode or if cookie is not set)
  const token =
    (typeof window !== 'undefined' &&
      (localStorage.getItem('auth_token') || localStorage.getItem('token'))) ||
    null;

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  try {
    return await fetch(url, {
      ...options,
      headers,
      credentials: 'include', // sends httpOnly auth cookie automatically
    });
  } catch (err) {
    console.warn(`[apiFetch] Network error for ${url}:`, err?.message || err);
    return {
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      json: async () => ({ success: false, message: 'Backend service temporarily unavailable', data: null }),
      text: async () => JSON.stringify({ success: false, message: 'Backend service temporarily unavailable' }),
    };
  }
}
