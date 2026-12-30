import { Response } from 'express';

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
 * Standard error response envelope.
 * All routes must use this — never call res.json({ error }) directly.
 */
export const sendError = (
  res: Response,
  message = 'Something went wrong.',
  statusCode = 500
) => {
  return res.status(statusCode).json({ success: false, message });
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
  fallbackStatus = 500
) => {
  if (isDbPoolExhaustedError(err)) {
    res.set('Retry-After', '5');
    return res.status(503).json({
      success: false,
      code: 'DB_POOL_EXHAUSTED',
      message: 'Database connections are temporarily busy. Please retry in a few seconds.',
    });
  }
  return sendError(res, fallbackMessage, fallbackStatus);
};
