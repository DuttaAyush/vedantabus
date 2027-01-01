import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';

import authRoutes     from './routes/auth';
import userRoutes     from './routes/users';
import busRoutes      from './routes/buses';
import bookingRoutes  from './routes/bookings';
import packageRoutes  from './routes/packages';
import homepageRoutes from './routes/homepage';
import supportRoutes  from './routes/support';
import offerRoutes    from './routes/offers';
import trackingRoutes from './routes/tracking';
import adminRoutes    from './routes/admin/index';
import paymentRoutes, { processHdfcWebhook } from './routes/payments';
import { attachOptionalUser } from './middleware/auth';
import { prisma }     from './prisma';
import { isDbPoolExhaustedError, ERROR_CODES, sendError } from './utils/response';

export const app = express();

// Trust the first reverse proxy (Nginx / Cloudflare / Railway / Render) so req.ip is accurate
app.set('trust proxy', 1);

// ── Security headers ──────────────────────────────────────────────
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// Serve compressed uploaded images statically
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads'), { maxAge: '7d' }));

// ── CORS — dynamic & flexible origin handling ─────────────────────
const configuredOrigins = [
  process.env.FRONTEND_URL,
  process.env.ADMIN_URL,
  ...(process.env.CORS_ALLOWED_ORIGINS ? process.env.CORS_ALLOWED_ORIGINS.split(',').map((o) => o.trim()) : []),
]
  .filter(Boolean)
  .map((o) => String(o).replace(/\/+$/, ''));

const isAllowedOrigin = (origin: string | undefined): boolean => {
  // Allow requests without Origin (e.g. server-to-server, curl, Postman, mobile native apps)
  if (!origin) return true;

  const normalizedOrigin = origin.replace(/\/+$/, '');

  // Allow localhost & 127.0.0.1 only outside production (unless explicitly configured above)
  if (
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:[0-9]+)?$/i.test(normalizedOrigin)
  ) {
    return true;
  }

  // Explicitly configured origins (exact match — no prefix spoofing)
  if (configuredOrigins.some((allowed) => normalizedOrigin === allowed)) return true;

  // Allow production domain and any subdomains (e.g. vedbus.com, admin.vedbus.com, api.vedbus.com)
  const vedbusPattern = /^https?:\/\/([a-z0-9-]+\.)*vedbus\.com(:[0-9]+)?$/i;
  if (vedbusPattern.test(normalizedOrigin)) return true;

  // Allow vedantabus domain and any subdomains (e.g. admin.vedantabus.co.in, api.vedantabus.co.in)
  const domainPattern = /^https?:\/\/([a-z0-9-]+\.)*vedantabus\.(com|co\.in)(:[0-9]+)?$/i;
  if (domainPattern.test(normalizedOrigin)) return true;

  // Allow HDFC SmartGateway / Juspay HTTPS origins (for browser form POST redirects to /api/payments/hdfc-return)
  const hdfcPattern = /^https:\/\/([a-z0-9-]+\.)*(hdfc\.bank\.in|hdfcuat\.bank\.in|hdfcbank\.com|juspay\.in)$/i;
  if (hdfcPattern.test(normalizedOrigin)) return true;

  // In development mode, allow intranet / local network IPs and dev hosts automatically
  if (process.env.NODE_ENV === 'development') {
    return true;
  }

  return false;
};

app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
      } else {
        const err: any = new Error(`CORS: origin ${origin} not allowed.`);
        err.statusCode = 403;
        callback(err);
      }
    },
    credentials: true,
  })
);

// ── Rate limiting ─────────────────────────────────────────────────
// Skip rate limiting for local development and test environments
const skipLocalhostOrTest = (req: Request): boolean => {
  if (process.env.NODE_ENV === 'test') return true;
  const ip = req.ip || req.socket?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
};

const globalLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 5000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipLocalhostOrTest,
  message: { success: false, code: ERROR_CODES.RATE_LIMITED, message: 'Too many requests. Please try again later.' },
});

// Stricter limiter for auth endpoints to prevent brute-force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipLocalhostOrTest,
  message: { success: false, code: ERROR_CODES.RATE_LIMITED, message: 'Too many auth attempts. Please try again in 15 minutes.' },
});

app.use(globalLimiter);

// ── Request utilities ─────────────────────────────────────────────
app.use(compression());
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}
// HDFC signs the exact request bytes, so this route must run before JSON parsing.
app.post(
  '/api/payments/webhooks/hdfc',
  express.raw({ type: ['application/json', 'application/x-www-form-urlencoded', 'text/plain'] }),
  async (req: Request, res: Response) => {
    try {
      const result = await processHdfcWebhook(Buffer.isBuffer(req.body) ? req.body : Buffer.from(''), req.headers);
      return res.status(result.status).json({ success: result.accepted, message: result.message });
    } catch (err) {
      console.error('[hdfc webhook]', err);
      return res.status(500).json({ success: false, message: 'Webhook processing failed.' });
    }
  }
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(attachOptionalUser);

// ── Health check — used by Railway/Render/uptime monitors ─────────
app.get('/health', async (_req: Request, res: Response) => {
  let dbStatus = 'disconnected';
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
  } catch {
    dbStatus = 'unreachable';
  }

  const { getSeatLockEngineStatus } = await import('./utils/seatLock');

  res.status(200).json({
    status: 'ok',
    service: 'VedantaBus-api',
    database: dbStatus,
    seatLock: getSeatLockEngineStatus(),
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || 'development',
  });
});

// ── Routes ────────────────────────────────────────────────────────
app.use('/api/auth',     authLimiter, authRoutes);
app.use('/api/users',    userRoutes);
app.use('/api/buses',    busRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/homepage', homepageRoutes);
app.use('/api/support',  supportRoutes);
app.use('/api/offers',   offerRoutes);
app.use('/api/tracking', trackingRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin',    adminRoutes);

// ── 404 ───────────────────────────────────────────────────────────
app.use((_req: Request, res: Response) => {
  sendError(res, 'Route not found.', 404, ERROR_CODES.NOT_FOUND);
});

// ── Global error handler ──────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (isDbPoolExhaustedError(err)) {
    console.error(`[error][DB_POOL_EXHAUSTED] ${err.message}`);
    res.set('Retry-After', '5');
    sendError(
      res,
      'Database connections are temporarily busy. Please retry in a few seconds.',
      503,
      ERROR_CODES.DB_POOL_EXHAUSTED
    );
    return;
  }
  const statusCode: number = err.statusCode || err.status || 500;
  console.error(`[error] ${err.message}`);
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    sendError(res, 'Invalid JSON request payload.', 400, ERROR_CODES.BAD_REQUEST);
    return;
  }
  if (statusCode === 403 && /^CORS:/i.test(String(err.message || ''))) {
    sendError(res, 'Access denied.', 403, ERROR_CODES.FORBIDDEN);
    return;
  }
  const fallback =
    statusCode >= 500
      ? 'Something went wrong. Please try again later.'
      : String(err.message || 'Invalid request.');
  sendError(res, fallback, statusCode);
});

export default app;
