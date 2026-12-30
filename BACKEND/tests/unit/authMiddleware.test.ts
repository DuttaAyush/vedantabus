import { Response, NextFunction } from 'express';
import {
  authenticateJWT,
  isAdmin,
  isSuperAdmin,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  AuthRequest,
} from '../../src/middleware/auth';

function createMockRes(): Response {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('Unit: Auth Middleware & Token Helpers (src/middleware/auth.ts)', () => {
  it('generates and verifies refresh tokens round-trip', () => {
    const token = generateRefreshToken('user-123', 'USER');
    const payload = verifyRefreshToken(token);
    expect(payload.id).toBe('user-123');
    expect(payload.role).toBe('USER');
  });

  it('rejects tampered refresh tokens', () => {
    expect(() => verifyRefreshToken('invalid.jwt.token')).toThrow();
  });

  describe('authenticateJWT', () => {
    it('returns 401 when neither Authorization header nor auth cookies are present', () => {
      const req = { headers: {}, cookies: {} } as unknown as AuthRequest;
      const res = createMockRes();
      const next = jest.fn() as NextFunction;

      authenticateJWT(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: false })
      );
      expect(next).not.toHaveBeenCalled();
    });

    it('authenticates valid Bearer token and populates req.user', () => {
      const token = generateAccessToken('u-1', 'USER');
      const req = {
        headers: { authorization: `Bearer ${token}` },
        cookies: {},
      } as unknown as AuthRequest;
      const res = createMockRes();
      const next = jest.fn() as NextFunction;

      authenticateJWT(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(req.user).toEqual(expect.objectContaining({ id: 'u-1', role: 'USER' }));
    });

    it('authenticates via yatra_access or vedbus_access cookie', () => {
      const token = generateAccessToken('u-cookie', 'ADMIN');
      for (const cookieName of ['yatra_access', 'vedbus_access']) {
        const req = {
          headers: {},
          cookies: { [cookieName]: token },
        } as unknown as AuthRequest;
        const res = createMockRes();
        const next = jest.fn() as NextFunction;

        authenticateJWT(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user?.id).toBe('u-cookie');
        expect(req.user?.role).toBe('ADMIN');
      }
    });

    it('authenticates /api/admin routes via yatra_admin_access without leaking to customer routes', () => {
      const adminToken = generateAccessToken('admin-1', 'ADMIN');
      const userToken = generateAccessToken('user-1', 'USER');

      const adminReq = {
        originalUrl: '/api/admin/bookings',
        headers: {},
        cookies: { yatra_admin_access: adminToken, yatra_access: userToken },
      } as unknown as AuthRequest;
      const adminRes = createMockRes();
      const adminNext = jest.fn() as NextFunction;
      authenticateJWT(adminReq, adminRes, adminNext);
      expect(adminNext).toHaveBeenCalledTimes(1);
      expect(adminReq.user).toEqual(expect.objectContaining({ id: 'admin-1', role: 'ADMIN' }));

      const customerReq = {
        originalUrl: '/api/bookings',
        headers: {},
        cookies: { yatra_admin_access: adminToken },
      } as unknown as AuthRequest;
      const customerRes = createMockRes();
      const customerNext = jest.fn() as NextFunction;
      authenticateJWT(customerReq, customerRes, customerNext);
      expect(customerRes.status).toHaveBeenCalledWith(401);
      expect(customerNext).not.toHaveBeenCalled();
    });

    it('returns 403 for invalid Bearer token', () => {
      const req = {
        headers: { authorization: 'Bearer malformed.token.value' },
        cookies: {},
      } as unknown as AuthRequest;
      const res = createMockRes();
      const next = jest.fn() as NextFunction;

      authenticateJWT(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('isAdmin & isSuperAdmin', () => {
    it('isAdmin allows ADMIN and SUPER_ADMIN and blocks USER', () => {
      const next = jest.fn() as NextFunction;

      const userReq = { user: { id: 'u1', role: 'USER' } } as AuthRequest;
      const userRes = createMockRes();
      isAdmin(userReq, userRes, next);
      expect(userRes.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();

      const adminReq = { user: { id: 'a1', role: 'ADMIN' } } as AuthRequest;
      isAdmin(adminReq, createMockRes(), next);
      expect(next).toHaveBeenCalledTimes(1);

      const superReq = { user: { id: 'sa1', role: 'SUPER_ADMIN' } } as AuthRequest;
      isAdmin(superReq, createMockRes(), next);
      expect(next).toHaveBeenCalledTimes(2);
    });

    it('isSuperAdmin blocks regular ADMIN and USER and allows SUPER_ADMIN', () => {
      const next = jest.fn() as NextFunction;

      const adminReq = { user: { id: 'a1', role: 'ADMIN' } } as AuthRequest;
      const adminRes = createMockRes();
      isSuperAdmin(adminReq, adminRes, next);
      expect(adminRes.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();

      const superReq = { user: { id: 'sa1', role: 'SUPER_ADMIN' } } as AuthRequest;
      isSuperAdmin(superReq, createMockRes(), next);
      expect(next).toHaveBeenCalledTimes(1);
    });
  });
});
