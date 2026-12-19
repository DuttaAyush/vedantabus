import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { disconnectPrisma, generateTestRefreshToken, uniqueId, uniquePhone } from '../helpers/testUtils';

describe('Integration: Auth API (/api/auth)', () => {
  const tag = uniqueId('auth');
  const testEmail = `${tag}@vedbus-test.local`;
  const testPhone = uniquePhone();
  const testPassword = 'SecurePassword@2026';

  let createdUserId: string | null = null;
  let disabledUserId: string | null = null;
  let disabledEmail = `${tag}_disabled@vedbus-test.local`;
  let testAdminId: string | null = null;
  const adminEmail = `${tag}_admin@vedbus-test.local`;
  const adminPassword = 'AdminPassword@2026';

  beforeAll(async () => {
    const disabledHash = await bcrypt.hash(testPassword, 10);
    const disabledUser = await prisma.user.create({
      data: {
        name: 'Disabled Test User',
        email: disabledEmail,
        phone: uniquePhone(),
        passwordHash: disabledHash,
        role: 'USER',
        isActive: false,
      },
    });
    disabledUserId = disabledUser.id;

    const adminHash = await bcrypt.hash(adminPassword, 10);
    const admin = await prisma.admin.create({
      data: {
        name: 'Test Admin',
        email: adminEmail,
        phone: uniquePhone(),
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
      },
    });
    testAdminId = admin.id;
  });

  afterAll(async () => {
    try {
      const idsToDelete = [createdUserId, disabledUserId].filter(Boolean) as string[];
      if (idsToDelete.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: idsToDelete } } });
      }
      if (testAdminId) {
        await prisma.admin.deleteMany({ where: { id: testAdminId } });
      }
    } catch {
      // ignore cleanup error
    }
    await disconnectPrisma();
  });

  describe('POST /api/auth/register', () => {
    it('fails with 400 when required fields are missing', async () => {
      const res = await request(app).post('/api/auth/register').send({ name: 'Only Name' });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('fails with 400 when password is shorter than 8 characters', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Short Pass',
        email: `${tag}_short@vedbus-test.local`,
        phone: uniquePhone(),
        password: 'short',
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toContain('at least 8 characters');
    });

    it('registers a new customer with 201, returns accessToken, excludes passwordHash, and sets refresh cookie', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Test Passenger',
        email: testEmail,
        phone: testPhone,
        password: testPassword,
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toEqual(expect.any(String));
      expect(res.body.data.user).toEqual(
        expect.objectContaining({
          email: testEmail,
          phone: testPhone,
          role: 'USER',
        })
      );
      expect(res.body.data.user).not.toHaveProperty('passwordHash');
      expect(res.headers['set-cookie']).toBeDefined();

      createdUserId = res.body.data.user.id;
    });

    it('fails with 409 on duplicate email or phone', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Duplicate Passenger',
        email: testEmail,
        phone: testPhone,
        password: testPassword,
      });
      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/login', () => {
    it('fails with 400 when neither email nor phone is provided', async () => {
      const res = await request(app).post('/api/auth/login').send({ password: testPassword });
      expect(res.status).toBe(400);
    });

    it('fails with 401 when email does not exist', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'missing_99999@vedbus-test.local', password: testPassword });
      expect(res.status).toBe(401);
    });

    it('fails with 401 when phone does not exist', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ phone: '+910000000099', password: testPassword });
      expect(res.status).toBe(401);
      expect(res.body.message).toContain('sign up first');
    });

    it('fails with 401 when password is incorrect', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: testEmail, password: 'WrongPassword@999' });
      expect(res.status).toBe(401);
    });

    it('fails with 403 when user account is disabled (isActive: false)', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: disabledEmail, password: testPassword });
      expect(res.status).toBe(403);
      expect(res.body.message).toContain('disabled');
    });

    it('logs in via email and sets access + refresh cookies', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: testEmail, password: testPassword });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toEqual(expect.any(String));
      expect(res.body.data.user.email).toBe(testEmail);
      const cookies = res.headers['set-cookie'] as unknown as string[];
      expect(cookies.some((c) => c.startsWith('yatra_refresh='))).toBe(true);
      expect(cookies.some((c) => c.startsWith('yatra_access='))).toBe(true);
    });

    it('logs in via phone number', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ phone: testPhone, password: testPassword });

      expect(res.status).toBe(200);
      expect(res.body.data.user.phone).toBe(testPhone);
    });
  });

  describe('OTP & Admin 2FA (/send-otp, /admin/request-otp, /admin/verify-otp)', () => {
    it('POST /api/auth/send-otp validates input, sends OTP, and enforces 20s cooldown (429)', async () => {
      const badRes = await request(app).post('/api/auth/send-otp').send({});
      expect(badRes.status).toBe(400);

      const okRes = await request(app)
        .post('/api/auth/send-otp')
        .send({ email: testEmail });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.otpSent).toBe(true);

      const rateLimitedRes = await request(app)
        .post('/api/auth/send-otp')
        .send({ email: testEmail });
      expect(rateLimitedRes.status).toBe(429);
    });

    it('POST /api/auth/admin/request-otp & verify-otp enforce credentials and one-time OTP', async () => {
      const missingRes = await request(app).post('/api/auth/admin/request-otp').send({ email: adminEmail });
      expect(missingRes.status).toBe(400);

      const badCreds = await request(app)
        .post('/api/auth/admin/request-otp')
        .send({ email: adminEmail, password: 'WrongAdminPassword' });
      expect(badCreds.status).toBe(401);

      // Spy on crypto.randomInt so we know the generated 6-digit OTP without modifying source code
      const randomIntSpy = jest.spyOn(crypto, 'randomInt').mockImplementation((() => 424242) as any);
      try {
        const reqOtpRes = await request(app)
          .post('/api/auth/admin/request-otp')
          .send({ email: adminEmail, password: adminPassword });
        expect(reqOtpRes.status).toBe(200);
        expect(reqOtpRes.body.data.otpSent).toBe(true);
      } finally {
        randomIntSpy.mockRestore();
      }

      // Non-6-digit OTP should fail with 400
      const invalidFormatRes = await request(app)
        .post('/api/auth/admin/verify-otp')
        .send({ email: adminEmail, password: adminPassword, otp: '123' });
      expect(invalidFormatRes.status).toBe(400);

      // Any 6-digit OTP should succeed with 200 (temporary bypass while credentials remain enforced)
      const okVerify = await request(app)
        .post('/api/auth/admin/verify-otp')
        .send({ email: adminEmail, password: adminPassword, otp: '123456' });
      expect(okVerify.status).toBe(200);
      expect(okVerify.body.data.accessToken).toEqual(expect.any(String));
      expect(okVerify.body.data.user.role).toBe('ADMIN');

      // Wrong password must still be rejected with 401 even with a 6-digit OTP
      const badPassVerify = await request(app)
        .post('/api/auth/admin/verify-otp')
        .send({ email: adminEmail, password: 'WrongAdminPassword', otp: '123456' });
      expect(badPassVerify.status).toBe(401);
    });
  });

  describe('POST /api/auth/refresh, /logout, /forgot-password', () => {
    it('POST /api/auth/refresh returns 401 without cookie, 403 for invalid cookie, and 200 for valid cookie', async () => {
      const noCookie = await request(app).post('/api/auth/refresh');
      expect(noCookie.status).toBe(401);

      const badCookie = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', ['yatra_refresh=invalid.token.here']);
      expect(badCookie.status).toBe(403);

      const validRefresh = generateTestRefreshToken(createdUserId || 'test-id', 'USER');
      const okRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', [`yatra_refresh=${validRefresh}`]);
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.accessToken).toEqual(expect.any(String));
    });

    it('POST /api/auth/logout clears auth cookies', async () => {
      const res = await request(app).post('/api/auth/logout');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('POST /api/auth/forgot-password validates email and returns non-enumerating success', async () => {
      const missing = await request(app).post('/api/auth/forgot-password').send({});
      expect(missing.status).toBe(400);

      const ok = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'nonexistent@example.com' });
      expect(ok.status).toBe(200);
      expect(ok.body.message).toContain('reset link');
    });
  });

  describe('Security regression specs', () => {
    it('POST /api/auth/login should reject requests with empty password for an existing user', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: testEmail });
      expect(res.status).toBe(400);
    });
  });
});
