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
 * Maps raw API/network/gateway errors to safe, user-friendly messages so
 * internal backend or token details are never leaked to customers.
 */
export function toUserFriendlyError(
  status,
  rawMessage,
  fallbackMessage = 'Something went wrong. Please try again.',
  errorCode
) {
  const msg = String(rawMessage || '').trim();
  const code = String(errorCode || '').toUpperCase();
  if (
    status === 401 ||
    status === 403 ||
    code === 'UNAUTHORIZED' ||
    code === 'FORBIDDEN' ||
    /token|authorization|jwt|unauthorized/i.test(msg)
  ) {
    return status === 403 || code === 'FORBIDDEN'
      ? 'You do not have permission to perform this action.'
      : 'Your session has expired. Please sign in again to continue.';
  }
  if (status === 429 || code === 'RATE_LIMITED') {
    return 'Too many requests. Please wait a moment and try again.';
  }
  if (status === 503 || code === 'SERVICE_UNAVAILABLE' || code === 'DB_POOL_EXHAUSTED') {
    return 'Our servers are temporarily busy. Please retry in a few seconds.';
  }
  if (status >= 500 || code === 'INTERNAL_ERROR') {
    return fallbackMessage;
  }
  if (
    !msg ||
    /prisma|postgres|p20\d{2}|p10\d{2}|\bsql\b|database|hdfc request failed|not configured|gateway|socket|econn|enotfound|etimedout|fetch failed|stack|syntax|undefined|multer|sharp/i.test(
      msg
    )
  ) {
    if (status === 404 || code === 'NOT_FOUND') {
      return 'The requested record could not be found.';
    }
    if (status === 409 || code === 'CONFLICT') {
      return 'This action conflicts with a recent update. Please refresh and try again.';
    }
    return fallbackMessage;
  }
  return msg;
}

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

let refreshPromise = null;

function isCustomerJwt(token) {
  if (!token || typeof token !== 'string') return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return payload?.role === 'USER';
  } catch {
    return false;
  }
}

async function refreshAccessToken() {
  if (typeof window === 'undefined') return null;
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        const newToken = data?.data?.accessToken || data?.accessToken || null;
        if (newToken && isCustomerJwt(newToken)) {
          localStorage.setItem('auth_token', newToken);
          localStorage.removeItem('token');
          return newToken;
        }
        localStorage.removeItem('auth_token');
        localStorage.removeItem('token');
        return null;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function clearStaleClientSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('auth_user');
  localStorage.removeItem('auth_token');
  localStorage.removeItem('token');
  window.dispatchEvent(new Event('auth-change'));
  window.dispatchEvent(new CustomEvent('open-auth-modal', { detail: { mode: 'login' } }));
}

/**
 * apiFetch — authenticated fetch for the customer frontend.
 *
 * Auth strategy (in priority order):
 * 1. httpOnly cookie sent automatically by the browser (credentials: 'include')
 * 2. Fallback: Bearer token from localStorage (for dev/compat)
 * 3. On 401/403 token expiration, transparently refreshes via /api/auth/refresh and retries once.
 */
export async function apiFetch(endpoint, options = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint}`;
  const isAuthEndpoint =
    endpoint.startsWith('/api/auth/login') ||
    endpoint.startsWith('/api/auth/register') ||
    endpoint.startsWith('/api/auth/refresh') ||
    endpoint.startsWith('/api/auth/logout');

  const buildHeaders = (overrideToken) => {
    let token =
      overrideToken ||
      (typeof window !== 'undefined' &&
        (localStorage.getItem('auth_token') || localStorage.getItem('token'))) ||
      null;
    if (token && !isCustomerJwt(token)) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('token');
      }
      token = null;
    }
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    };
  };

  try {
    const res = await fetch(url, {
      ...options,
      headers: buildHeaders(),
      credentials: 'include', // sends httpOnly auth cookie automatically
    });

    if ((res.status === 401 || res.status === 403) && !isAuthEndpoint && typeof window !== 'undefined') {
      const cloned = res.clone();
      const body = await cloned.json().catch(() => null);
      const msg = String(body?.message || '');
      const isTokenError =
        res.status === 401 ||
        /invalid or expired access token|authorization header missing/i.test(msg);

      if (isTokenError) {
        const refreshedToken = await refreshAccessToken();
        if (refreshedToken) {
          return await fetch(url, {
            ...options,
            headers: buildHeaders(refreshedToken),
            credentials: 'include',
          });
        }
        clearStaleClientSession();
      }
    }

    return res;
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
