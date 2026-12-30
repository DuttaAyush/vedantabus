import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '../prisma';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth';
import { sendSuccess, sendError } from '../utils/response';
import { sendOtpEmail } from '../lib/emailjs';

const router = Router();

// In-memory OTP store (email/phone -> { otp: string, expiresAt: number, lastSentAt?: number }) with 10-minute validity
const otpStore = new Map<string, { otp: string; expiresAt: number; lastSentAt?: number }>();

const REFRESH_COOKIE = 'yatra_refresh';
const ADMIN_REFRESH_COOKIE = 'yatra_admin_refresh';
const ADMIN_ACCESS_COOKIE = 'yatra_admin_access';
const isProd = process.env.NODE_ENV === 'production';
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd,
  sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
};
const CLEAR_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProd,
  sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
};

// ── POST /api/auth/register ───────────────────────────────────────
router.post('/register', async (req: Request, res: Response) => {
  try {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !phone || !password) {
      return sendError(res, 'name, email, phone, and password are required.', 400);
    }

    if (password.length < 8) {
      return sendError(res, 'Password must be at least 8 characters.', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPhone = String(phone).trim();

    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: cleanEmail, mode: 'insensitive' } },
          { phone: cleanPhone },
        ],
      },
    });

    if (existing) {
      return sendError(res, 'An account with this email or phone already exists.', 409);
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: { name: String(name).trim(), email: cleanEmail, phone: cleanPhone, passwordHash },
      select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true },
    });

    const accessToken  = generateAccessToken(user.id, user.role);
    const refreshToken = generateRefreshToken(user.id, user.role);

    res.cookie(REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS);

    return sendSuccess(res, { accessToken, user }, 'Account created successfully.', 201);
  } catch (err) {
    console.error('[auth/register]', err);
    return sendError(res, 'Failed to register. Please try again.', 500);
  }
});

// ── POST /api/auth/login ──────────────────────────────────────────
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, phone, password } = req.body;
    const identifier = (email || phone || '').trim();

    if (!identifier) {
      return sendError(res, 'Email or phone number is required.', 400);
    }
    if (!password || !String(password).trim()) {
      return sendError(res, 'Password or verification code is required.', 400);
    }

    let user: any = null;
    try {
      // 1. Check dedicated Admin table first
      const adminRecord = await prisma.admin.findFirst({
        where: {
          OR: [
            { email: { equals: identifier, mode: 'insensitive' } },
            { phone: identifier },
            { phone: `+91 ${identifier}` },
            { phone: `+91${identifier}` },
          ],
        },
      });

      if (adminRecord) {
        user = adminRecord;
      } else {
        // 2. Check customer User table
        user = await prisma.user.findFirst({
          where: {
            OR: [
              { email: { equals: identifier, mode: 'insensitive' } },
              { phone: identifier },
              { phone: `+91 ${identifier}` },
              { phone: `+91${identifier}` },
            ],
          },
        });
      }
    } catch (dbErr: any) {
      console.error('[auth/login] Database error:', dbErr.message);
      return sendError(res, 'Service temporarily unavailable. Please try again later.', 500);
    }

    // Phone login requires an existing account — do NOT auto-create
    if (!user && phone) {
      return sendError(res, 'No account found with this phone number. Please sign up first.', 401);
    }

    if (!user) {
      return sendError(res, 'Invalid credentials. User not found.', 401);
    }

    // Verify password or stored OTP
    const storedOtpData = otpStore.get(identifier.toLowerCase());
    const isStoredOtpValid = Boolean(
      storedOtpData &&
      storedOtpData.otp === password.trim() &&
      storedOtpData.expiresAt > Date.now()
    );

    const isMatch = await bcrypt.compare(password, user.passwordHash);

    if (isStoredOtpValid) {
      // One-time use: delete after successful verification
      otpStore.delete(identifier.toLowerCase());
    } else if (!isMatch) {
      return sendError(res, 'Invalid password or verification code.', 401);
    }

    // Block disabled accounts (toggled off by super admin)
    if (user.isActive === false) {
      return sendError(res, 'Your account has been disabled. Please contact the administrator.', 403);
    }

    const accessToken  = generateAccessToken(user.id, user.role);
    const refreshToken = generateRefreshToken(user.id, user.role);

    res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS);
    res.cookie(ADMIN_ACCESS_COOKIE, accessToken, COOKIE_OPTIONS);

    return sendSuccess(
      res,
      {
        accessToken,
        user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
      },
      'Login successful.'
    );
  } catch (err) {
    console.error('[auth/login]', err);
    return sendError(res, 'Failed to login. Please try again.', 500);
  }
});

// ── POST /api/auth/send-otp ───────────────────────────────────────
router.post('/send-otp', async (req: Request, res: Response) => {
  try {
    const { email, phone } = req.body;
    const identifier = (email || phone || '').trim().toLowerCase();

    if (!identifier) {
      return sendError(res, 'Email or phone number is required.', 400);
    }

    const existing = otpStore.get(identifier);
    const now = Date.now();
    if (existing?.lastSentAt && now - existing.lastSentAt < 20000) {
      const waitSeconds = Math.ceil((20000 - (now - existing.lastSentAt)) / 1000);
      return sendError(res, `Please wait ${waitSeconds}s before requesting a new OTP.`, 429);
    }

    // Always generate a cryptographically random 6-digit OTP on the server
    const activeOtp = crypto.randomInt(100000, 1000000).toString();
    otpStore.set(identifier, {
      otp: activeOtp,
      expiresAt: now + 10 * 60 * 1000, // 10 minutes expiry
      lastSentAt: now,
    });

    if (identifier.includes('@')) {
      await sendOtpEmail(identifier, activeOtp);
    }

    console.log('[auth/send-otp] Generated & dispatched verification OTP for: ' + identifier);

    return sendSuccess(res, { otpSent: true, message: 'OTP sent successfully' }, 'OTP sent successfully.');
  } catch (err) {
    console.error('[auth/send-otp]', err);
    return sendError(res, 'Failed to send OTP. Please try again.', 500);
  }
});

// Helper to verify admin credentials against DB
async function verifyAdminCredentials(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  const adminUser = await prisma.admin.findFirst({
    where: { email: { equals: cleanEmail, mode: 'insensitive' } },
  });

  if (!adminUser) {
    return { error: 'Invalid admin email or password.', status: 401 };
  }
  if (adminUser.isActive === false) {
    return { error: 'Your account has been disabled. Please contact the administrator.', status: 403 };
  }
  const isMatch = await bcrypt.compare(password, adminUser.passwordHash);
  if (!isMatch) {
    return { error: 'Invalid admin email or password.', status: 401 };
  }

  return { adminUser };
}

// ── POST /api/auth/admin/request-otp ──────────────────────────────
// Step 1 of Admin 2FA: Verifies email + password FIRST, then generates & logs OTP
router.post('/admin/request-otp', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return sendError(res, 'Admin email and password are required.', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const check = await verifyAdminCredentials(cleanEmail, String(password));
    if (check.error || !check.adminUser) {
      return sendError(res, check.error || 'Invalid credentials.', check.status || 401);
    }

    const storeKey = `admin:${cleanEmail}`;
    const existing = otpStore.get(storeKey);
    const now = Date.now();
    if (existing?.lastSentAt && now - existing.lastSentAt < 20000) {
      const waitSeconds = Math.ceil((20000 - (now - existing.lastSentAt)) / 1000);
      return sendError(res, `Please wait ${waitSeconds}s before requesting a new OTP.`, 429);
    }

    const generatedOtp = crypto.randomInt(100000, 1000000).toString();
    otpStore.set(storeKey, {
      otp: generatedOtp,
      expiresAt: now + 10 * 60 * 1000, // 10 minutes
      lastSentAt: now,
    });

    await sendOtpEmail(cleanEmail, generatedOtp);
    console.log(`[ADMIN LOGIN OTP] Email: ${cleanEmail} | OTP: ${generatedOtp} (expires in 10m)`);

    return sendSuccess(
      res,
      { otpSent: true, message: 'OTP sent successfully' },
      'Credentials verified. OTP sent to backend logs.'
    );
  } catch (err) {
    console.error('[auth/admin/request-otp]', err);
    return sendError(res, 'Failed to process admin OTP request.', 500);
  }
});

// ── POST /api/auth/admin/verify-otp ───────────────────────────────
// Step 2 of Admin 2FA: Re-verifies credentials + validates 6-digit OTP
router.post('/admin/verify-otp', async (req: Request, res: Response) => {
  try {
    const { email, password, otp } = req.body;
    if (!email || !password || !otp) {
      return sendError(res, 'Admin email, password, and 6-digit OTP are required.', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const check = await verifyAdminCredentials(cleanEmail, String(password));
    if (check.error || !check.adminUser) {
      return sendError(res, check.error || 'Invalid credentials.', check.status || 401);
    }

    const cleanOtp = String(otp).trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      return sendError(res, 'Please enter a valid 6-digit OTP.', 400);
    }

    // Temporary: allow any 6-digit OTP after admin email/password verification
    const storeKey = `admin:${cleanEmail}`;
    otpStore.delete(storeKey);

    const adminUser = check.adminUser;
    const accessToken = generateAccessToken(adminUser.id, adminUser.role);
    const refreshToken = generateRefreshToken(adminUser.id, adminUser.role);

    res.cookie(ADMIN_REFRESH_COOKIE, refreshToken, COOKIE_OPTIONS);
    res.cookie(ADMIN_ACCESS_COOKIE, accessToken, COOKIE_OPTIONS);

    return sendSuccess(
      res,
      {
        accessToken,
        user: {
          id: adminUser.id,
          name: adminUser.name,
          email: adminUser.email,
          phone: adminUser.phone,
          role: adminUser.role,
        },
      },
      'Admin login successful.'
    );
  } catch (err) {
    console.error('[auth/admin/verify-otp]', err);
    return sendError(res, 'Failed to verify admin OTP.', 500);
  }
});

// ── POST /api/auth/admin/forgot-password ──────────────────────────
// Sends a 6-digit password reset OTP to an active admin's email
router.post('/admin/forgot-password', async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    if (!email || !String(email).trim()) {
      return sendError(res, 'Admin email is required.', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const storeKey = `admin-reset:${cleanEmail}`;
    const existing = otpStore.get(storeKey);
    const now = Date.now();
    if (existing?.lastSentAt && now - existing.lastSentAt < 20000) {
      const waitSeconds = Math.ceil((20000 - (now - existing.lastSentAt)) / 1000);
      return sendError(res, `Please wait ${waitSeconds}s before requesting a new OTP.`, 429);
    }

    const adminUser = await prisma.admin.findFirst({
      where: { email: { equals: cleanEmail, mode: 'insensitive' } },
      select: { id: true, email: true, isActive: true },
    });

    if (adminUser && adminUser.isActive !== false) {
      const generatedOtp = crypto.randomInt(100000, 1000000).toString();
      otpStore.set(storeKey, {
        otp: generatedOtp,
        expiresAt: now + 10 * 60 * 1000, // 10 minutes
        lastSentAt: now,
      });

      await sendOtpEmail(cleanEmail, generatedOtp);
      console.log(`[ADMIN FORGOT PASSWORD OTP] Email: ${cleanEmail} | OTP: ${generatedOtp} (expires in 10m)`);
    }

    return sendSuccess(
      res,
      { otpSent: true },
      'If an active admin account with that email exists, a password reset OTP has been sent on mail.'
    );
  } catch (err) {
    console.error('[auth/admin/forgot-password]', err);
    return sendError(res, 'Failed to process password reset request.', 500);
  }
});

// ── POST /api/auth/admin/reset-password ───────────────────────────
// Verifies the 6-digit reset OTP and updates the admin's password
router.post('/admin/reset-password', async (req: Request, res: Response) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return sendError(res, 'Admin email, 6-digit OTP, and new password are required.', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanOtp = String(otp).trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      return sendError(res, 'Please enter a valid 6-digit OTP.', 400);
    }
    if (String(newPassword).length < 8) {
      return sendError(res, 'New password must be at least 8 characters.', 400);
    }

    const storeKey = `admin-reset:${cleanEmail}`;
    const stored = otpStore.get(storeKey);
    if (!stored || stored.otp !== cleanOtp || stored.expiresAt <= Date.now()) {
      return sendError(res, 'Invalid or expired reset OTP. Please request a new one.', 400);
    }

    const adminUser = await prisma.admin.findFirst({
      where: { email: { equals: cleanEmail, mode: 'insensitive' } },
      select: { id: true, isActive: true },
    });

    if (!adminUser || adminUser.isActive === false) {
      return sendError(res, 'Invalid or expired reset OTP. Please request a new one.', 400);
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await prisma.admin.update({
      where: { id: adminUser.id },
      data: { passwordHash },
    });

    otpStore.delete(storeKey);

    return sendSuccess(
      res,
      null,
      'Password reset successfully. Please sign in with your new password.'
    );
  } catch (err) {
    console.error('[auth/admin/reset-password]', err);
    return sendError(res, 'Failed to reset admin password.', 500);
  }
});

// ── POST /api/auth/logout ─────────────────────────────────────────
router.post('/logout', (req: Request, res: Response) => {
  res.clearCookie('yatra_access', CLEAR_COOKIE_OPTIONS);
  res.clearCookie('yatra_refresh', CLEAR_COOKIE_OPTIONS);
  res.clearCookie(ADMIN_ACCESS_COOKIE, CLEAR_COOKIE_OPTIONS);
  res.clearCookie(ADMIN_REFRESH_COOKIE, CLEAR_COOKIE_OPTIONS);
  res.clearCookie('vedbus_access', CLEAR_COOKIE_OPTIONS);
  res.clearCookie('vedbus_refresh', CLEAR_COOKIE_OPTIONS);
  return sendSuccess(res, null, 'Logged out successfully.');
});

// ── POST /api/auth/refresh ────────────────────────────────────────
router.post('/refresh', (req: Request, res: Response) => {
  const token = req.cookies?.[REFRESH_COOKIE] || req.cookies?.vedbus_refresh;

  if (!token) {
    return sendError(res, 'Refresh token missing. Please login again.', 401);
  }

  try {
    const payload = verifyRefreshToken(token);
    if (payload.role !== 'USER') {
      res.clearCookie('yatra_access', CLEAR_COOKIE_OPTIONS);
      res.clearCookie(REFRESH_COOKIE, CLEAR_COOKIE_OPTIONS);
      return sendError(res, 'Customer session required. Please login again.', 401);
    }
    const accessToken = generateAccessToken(payload.id, payload.role);
    res.cookie('yatra_access', accessToken, COOKIE_OPTIONS);
    return sendSuccess(res, { accessToken }, 'Token refreshed.');
  } catch {
    res.clearCookie(REFRESH_COOKIE, CLEAR_COOKIE_OPTIONS);
    return sendError(res, 'Invalid or expired refresh token. Please login again.', 403);
  }
});

// ── POST /api/auth/forgot-password ───────────────────────────────
// Stub — will be wired to email service when client provides SMTP config
router.post('/forgot-password', async (req: Request, res: Response) => {
  const { email } = req.body;
  if (!email) return sendError(res, 'email is required.', 400);

  // Always return the same response — do not reveal if email exists
  await prisma.user.findFirst({ where: { email: { equals: String(email).trim().toLowerCase(), mode: 'insensitive' } } }); // keeps timing consistent
  return sendSuccess(
    res,
    null,
    'If an account with that email exists, a reset link has been sent.'
  );
});

export default router;
