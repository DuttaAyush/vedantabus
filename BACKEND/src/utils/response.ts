import { Response } from 'express';

export const ERROR_CODES = {
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  DB_POOL_EXHAUSTED: 'DB_POOL_EXHAUSTED',
} as const;

export function getErrorCodeForStatus(statusCode: number): string {
  switch (statusCode) {
    case 400:
      return ERROR_CODES.BAD_REQUEST;
    case 401:
      return ERROR_CODES.UNAUTHORIZED;
    case 403:
      return ERROR_CODES.FORBIDDEN;
    case 404:
      return ERROR_CODES.NOT_FOUND;
    case 409:
      return ERROR_CODES.CONFLICT;
    case 429:
      return ERROR_CODES.RATE_LIMITED;
    case 503:
      return ERROR_CODES.SERVICE_UNAVAILABLE;
    default:
      return statusCode >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.BAD_REQUEST;
  }
}

const DEFAULT_PUBLIC_MESSAGES: Record<number, string> = {
  400: 'Invalid request. Please check your details and try again.',
  401: 'Authentication required. Please sign in to continue.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested resource was not found.',
  409: 'This request conflicts with an existing record or state.',
  429: 'Too many requests. Please try again in a moment.',
  500: 'Something went wrong. Please try again later.',
  503: 'Service temporarily unavailable. Please try again shortly.',
};

const TECHNICAL_LEAK_PATTERN =
  /prisma|postgres|postgresql|p20\d{2}|p10\d{2}|\bsql\b|econnrefused|econnreset|etimedout|enotfound|invalid `prisma\.|invocation in|stack|syntaxerror|unexpected token|hdfc request failed|jwt|secret|socket|sharp|multer|[a-z]:\\|\/var\/|\/home\/|\/usr\//i;

export function sanitizePublicErrorMessage(statusCode: number, message?: string): string {
  const cleaned = String(message || '').trim();
  const fallback =
    DEFAULT_PUBLIC_MESSAGES[statusCode] ||
    (statusCode >= 500 ? DEFAULT_PUBLIC_MESSAGES[500] : 'Something went wrong.');
  if (!cleaned || TECHNICAL_LEAK_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

/**
 * Standard success response envelope.
 * All routes must use this — never call res.json() directly.
 */
export const sendSuccess = (
  res: Response,
  data: unknown,
  message = 'Success',
  statusCode = 200
) => {
  return res.status(statusCode).json({ success: true, message, data });
};

/**
 * Standard error response envelope with canonical error code & sanitized message.
 * All routes must use this — never call res.json({ error }) directly.
 */
export const sendError = (
  res: Response,
  message = 'Something went wrong.',
  statusCode = 500,
  code?: string
) => {
  const resolvedCode = code || getErrorCodeForStatus(statusCode);
  return res.status(statusCode).json({
    success: false,
    code: resolvedCode,
    message: sanitizePublicErrorMessage(statusCode, message),
  });
};

const DB_POOL_ERROR_CODES = new Set(['P2037', 'P2024', 'P1001']);

/**
 * Returns true when an error indicates exhausted or unreachable PostgreSQL connection slots.
 */
export function isDbPoolExhaustedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  if (typeof e.code === 'string' && DB_POOL_ERROR_CODES.has(e.code)) {
    return true;
  }
  const msg = String(e.message || '').toLowerCase();
  return (
    msg.includes('remaining connection slots are reserved') ||
    msg.includes('too many database connections') ||
    msg.includes('too many clients') ||
    msg.includes('timed out fetching a new connection from the connection pool')
  );
}

/**
 * Sends a 503 with Retry-After on database pool exhaustion, otherwise falls back to sendError.
 */
export const sendRouteError = (
  res: Response,
  err: unknown,
  fallbackMessage = 'Something went wrong.',
  fallbackStatus = 500,
  code?: string
) => {
  if (isDbPoolExhaustedError(err)) {
    res.set('Retry-After', '5');
    return sendError(
      res,
      'Database connections are temporarily busy. Please retry in a few seconds.',
      503,
      ERROR_CODES.DB_POOL_EXHAUSTED
    );
  }
  return sendError(res, fallbackMessage, fallbackStatus, code);
};
