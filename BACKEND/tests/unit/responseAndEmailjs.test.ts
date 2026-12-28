import { EventEmitter } from 'events';
import https from 'https';
import { Response } from 'express';
import { sendSuccess, sendError } from '../../src/utils/response';
import { sendOtpEmail } from '../../src/lib/emailjs';

describe('Unit: Response Helpers & EmailJS Client', () => {
  describe('utils/response.ts', () => {
    function createRes(): Response {
      const res: Partial<Response> = {};
      res.status = jest.fn().mockReturnValue(res);
      res.json = jest.fn().mockReturnValue(res);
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

    it('sendError formats standard error envelope', () => {
      const res = createRes();
      sendError(res, 'Bad request', 400);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: 'Bad request',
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
