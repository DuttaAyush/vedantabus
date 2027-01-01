import { EventEmitter } from 'events';
import https from 'https';
import { Response } from 'express';
import {
  sendSuccess,
  sendError,
  isDbPoolExhaustedError,
  sendRouteError,
  ERROR_CODES,
} from '../../src/utils/response';
import { sendOtpEmail } from '../../src/lib/emailjs';

describe('Unit: Response Helpers & EmailJS Client', () => {
  describe('utils/response.ts', () => {
    function createRes(): Response {
      const res: Partial<Response> = {};
      res.status = jest.fn().mockReturnValue(res);
      res.json = jest.fn().mockReturnValue(res);
      res.set = jest.fn().mockReturnValue(res);
      return res as Response;
    }

    it('sendSuccess formats standard envelope with default and custom status codes', () => {
      const res = createRes();
      sendSuccess(res, { id: 1 }, 'Created', 201);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Created',
        data: { id: 1 },
      });
    });

    it('sendError formats standard error envelope with code and sanitizes technical leaks', () => {
      const res = createRes();
      sendError(res, 'Bad request', 400);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Bad request',
      });

      const dbLeakRes = createRes();
      sendError(dbLeakRes, 'Invalid `prisma.user.findUnique()` invocation in /var/app/src/routes/bookings.ts', 500);
      expect(dbLeakRes.status).toHaveBeenCalledWith(500);
      expect(dbLeakRes.json).toHaveBeenCalledWith({
        success: false,
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Something went wrong. Please try again later.',
      });

      const conflictRes = createRes();
      sendError(conflictRes, 'Seat already booked', 409);
      expect(conflictRes.json).toHaveBeenCalledWith({
        success: false,
        code: ERROR_CODES.CONFLICT,
        message: 'Seat already booked',
      });
    });

    it('isDbPoolExhaustedError detects P2037 and pool messages', () => {
      expect(isDbPoolExhaustedError({ code: 'P2037', message: 'Too many connections' })).toBe(true);
      expect(isDbPoolExhaustedError({ code: 'P2024', message: 'Timed out' })).toBe(true);
      expect(isDbPoolExhaustedError(new Error('FATAL: remaining connection slots are reserved'))).toBe(true);
      expect(isDbPoolExhaustedError(new Error('Some unrelated validation failure'))).toBe(false);
    });

    it('sendRouteError returns 503 with Retry-After when DB pool is exhausted', () => {
      const res = createRes();
      sendRouteError(res, { code: 'P2037', message: 'FATAL: remaining connection slots are reserved' }, 'Fallback', 500);
      expect(res.set).toHaveBeenCalledWith('Retry-After', '5');
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: 'DB_POOL_EXHAUSTED',
        message: 'Database connections are temporarily busy. Please retry in a few seconds.',
      });
    });

    it('sendRouteError delegates non-pool errors to fallback status and message', () => {
      const res = createRes();
      sendRouteError(res, new Error('Unexpected failure'), 'Failed to load data.', 500);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Failed to load data.',
      });
    });
  });

  describe('lib/emailjs.ts', () => {
    const origEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...origEnv };
      jest.restoreAllMocks();
    });

    it('returns fallback when EmailJS env credentials are missing', async () => {
      delete process.env.EMAILJS_SERVICE_ID;
      delete process.env.EMAILJS_TEMPLATE_ID_OTP;
      delete process.env.EMAILJS_TEMPLATE_ID;
      delete process.env.EMAILJS_PUBLIC_KEY;

      const result = await sendOtpEmail('user@example.com', '123456');
      expect(result).toEqual({ success: false, provider: 'fallback' });
    });

    it('returns emailjs success when API responds 200', async () => {
      process.env.EMAILJS_SERVICE_ID = 'svc_test';
      process.env.EMAILJS_TEMPLATE_ID_OTP = 'otp_login';
      process.env.EMAILJS_PUBLIC_KEY = 'pub_test';

      const mockReq = new EventEmitter() as any;
      mockReq.write = jest.fn();
      mockReq.end = jest.fn();

      jest.spyOn(https, 'request').mockImplementation((_opts: any, cb: any) => {
        const mockRes = new EventEmitter() as any;
        mockRes.statusCode = 200;
        process.nextTick(() => {
          cb(mockRes);
          mockRes.emit('data', 'OK');
          mockRes.emit('end');
        });
        return mockReq;
      });

      const result = await sendOtpEmail('user@example.com', '654321');
      expect(result).toEqual({ success: true, provider: 'emailjs' });
      expect(mockReq.write).toHaveBeenCalled();
      expect(mockReq.end).toHaveBeenCalled();
    });

    it('returns fallback when EmailJS API errors or returns non-2xx', async () => {
      process.env.EMAILJS_SERVICE_ID = 'svc_test';
      process.env.EMAILJS_TEMPLATE_ID_OTP = 'otp_login';
      process.env.EMAILJS_PUBLIC_KEY = 'pub_test';

      const mockReq = new EventEmitter() as any;
      mockReq.write = jest.fn();
      mockReq.end = jest.fn();

      jest.spyOn(https, 'request').mockImplementation((_opts: any, _cb: any) => {
        process.nextTick(() => {
          mockReq.emit('error', new Error('Network down'));
        });
        return mockReq;
      });

      const result = await sendOtpEmail('user@example.com', '654321');
      expect(result).toEqual({ success: false, provider: 'fallback' });
    });
  });
});
