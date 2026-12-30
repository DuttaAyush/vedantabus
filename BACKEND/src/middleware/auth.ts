import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { sendError, sendRouteError } from '../utils/response';

// ── Validate secrets or fail fast in production ───────────────────
if (
  process.env.NODE_ENV === 'production' &&
  (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET)
) {
  throw new Error(
    '[FATAL] JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be set in production.'
  );
}

export const ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ||
  'yatrabus_jwt_access_secret_fallback_key_2026_super_secure_random_production_default';
export const REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ||
  'yatrabus_jwt_refresh_secret_fallback_key_2026_super_secure_random_production_default';

if (!process.env.JWT_ACCESS_SECRET || !process.env.JWT_REFRESH_SECRET) {
  console.warn(
    '[WARN] JWT_ACCESS_SECRET or JWT_REFRESH_SECRET is not set in environment. Using non-production fallback secrets.'
  );
}

// ── Extended Request type ─────────────────────────────────────────
export interface AuthRequest extends Request {
  user?: { id: string; role: string };
  jwtChecked?: boolean;
  jwtMissing?: boolean;
  jwtInvalid?: boolean;
}

function extractAccessToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }
  if (req.originalUrl?.startsWith('/api/admin') && req.cookies?.yatra_admin_access) {
    return req.cookies.yatra_admin_access as string;
  }
  if (req.cookies?.yatra_access || req.cookies?.vedbus_access) {
    return (req.cookies.yatra_access || req.cookies.vedbus_access) as string;
  }
  return null;
}

// ── Global middleware: verify JWT once per incoming request ───────
export const attachOptionalUser = (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): void => {
  const token = extractAccessToken(req);
  req.jwtChecked = true;

  if (!token) {
    req.jwtMissing = true;
    next();
    return;
  }

  try {
    req.user = jwt.verify(token, ACCESS_SECRET!) as { id: string; role: string };
  } catch {
    req.jwtInvalid = true;
  }
  next();
};

// ── Token generators ──────────────────────────────────────────────
export const generateAccessToken = (id: string, role: string): string =>
  jwt.sign({ id, role }, ACCESS_SECRET!, {
    expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN as any) || '7d',
  });

export const generateRefreshToken = (id: string, role: string): string =>
  jwt.sign({ id, role }, REFRESH_SECRET!, {
    expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN as any) || '30d',
  });

export const verifyRefreshToken = (token: string): { id: string; role: string } =>
  jwt.verify(token, REFRESH_SECRET!) as { id: string; role: string };

// ── Middleware: verify access token ───────────────────────────────
export const authenticateJWT = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (req.jwtChecked) {
    if (req.user) {
      next();
      return;
    }
    if (req.jwtInvalid) {
      sendError(res, 'Invalid or expired access token.', 403);
      return;
    }
    sendError(res, 'Authorization header missing or malformed.', 401);
    return;
  }

  const token = extractAccessToken(req);
  if (!token) {
    sendError(res, 'Authorization header missing or malformed.', 401);
    return;
  }

  try {
    const payload = jwt.verify(token, ACCESS_SECRET!) as { id: string; role: string };
    req.user = payload;
    next();
  } catch {
    sendError(res, 'Invalid or expired access token.', 403);
  }
};

// ── Short-TTL Admin Session Cache (prevents DB hit on every call, evicted on admin update/delete) ──
const ADMIN_AUTH_CACHE_TTL_MS = 20 * 1000; // 20 seconds
const adminAuthCache = new Map<
  string,
  { role: string; isActive: boolean; exists: boolean; checkedAt: number }
>();

export function invalidateAdminAuthCache(adminId?: string): void {
  if (adminId) {
    adminAuthCache.delete(adminId);
  } else {
    adminAuthCache.clear();
  }
}

async function getAdminAuthState(adminId: string) {
  const cached = adminAuthCache.get(adminId);
  const now = Date.now();
  if (cached && now - cached.checkedAt < ADMIN_AUTH_CACHE_TTL_MS) {
    return cached;
  }

  const admin = await prisma.admin.findUnique({
    where: { id: adminId },
    select: { id: true, role: true, isActive: true },
  });

  const state = admin
    ? { role: admin.role, isActive: admin.isActive, exists: true, checkedAt: now }
    : { role: '', isActive: false, exists: false, checkedAt: now };

  adminAuthCache.set(adminId, state);
  return state;
}

// ── Middleware: require ADMIN or SUPER_ADMIN role (cached DB check) ─
export const isAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'SUPER_ADMIN')) {
    sendError(res, 'Access denied. Admins only.', 403);
    return;
  }

  try {
    const admin = await getAdminAuthState(req.user.id);

    if (!admin.exists) {
      sendError(res, 'Admin account no longer exists. Please sign in again.', 401);
      return;
    }
    if (!admin.isActive) {
      sendError(res, 'Your admin access has been revoked. Please contact the administrator.', 403);
      return;
    }
    if (admin.role !== 'ADMIN' && admin.role !== 'SUPER_ADMIN') {
      sendError(res, 'Access denied. Admins only.', 403);
      return;
    }

    req.user.role = admin.role;
    next();
  } catch (err) {
    console.error('[auth/isAdmin]', err);
    sendRouteError(res, err, 'Failed to verify admin session.', 500);
  }
};

// ── Middleware: require SUPER_ADMIN role only (cached DB check) ────
export const isSuperAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  if (!req.user || req.user.role !== 'SUPER_ADMIN') {
    sendError(res, 'Access denied. Super Admins only.', 403);
    return;
  }

  try {
    const admin = await getAdminAuthState(req.user.id);

    if (!admin.exists) {
      sendError(res, 'Admin account no longer exists. Please sign in again.', 401);
      return;
    }
    if (!admin.isActive || admin.role !== 'SUPER_ADMIN') {
      sendError(res, 'Access denied. Super Admins only.', 403);
      return;
    }

    next();
  } catch (err) {
    console.error('[auth/isSuperAdmin]', err);
    sendRouteError(res, err, 'Failed to verify super admin session.', 500);
  }
};
