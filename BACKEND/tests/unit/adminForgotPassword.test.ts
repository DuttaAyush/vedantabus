import request from 'supertest';
import bcrypt from 'bcryptjs';

jest.mock('../../src/prisma', () => ({
  prisma: {
    admin: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  },
}));

jest.mock('../../src/lib/emailjs', () => ({
  sendOtpEmail: jest.fn().mockResolvedValue({ success: true, provider: 'emailjs' }),
}));

import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { sendOtpEmail } from '../../src/lib/emailjs';

const mockPrisma = prisma as any;
const mockSendOtpEmail = sendOtpEmail as jest.Mock;

describe('Unit: Admin Forgot & Reset Password (/api/auth/admin)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('forgot-password sends OTP via emailjs for active admin and reset-password updates passwordHash', async () => {
    mockPrisma.admin.findFirst.mockResolvedValue({
      id: 'adm-reset-1',
      email: 'ops@vedantabus.co.in',
      isActive: true,
    });
    mockPrisma.admin.update.mockResolvedValue({ id: 'adm-reset-1' });

    const forgotRes = await request(app)
      .post('/api/auth/admin/forgot-password')
      .send({ email: 'ops@vedantabus.co.in' });

    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.success).toBe(true);
    expect(mockSendOtpEmail).toHaveBeenCalledTimes(1);

    const dispatchedOtp = mockSendOtpEmail.mock.calls[0][1];
    expect(dispatchedOtp).toMatch(/^\d{6}$/);

    // Wrong OTP must fail
    const wrongOtpRes = await request(app)
      .post('/api/auth/admin/reset-password')
      .send({
        email: 'ops@vedantabus.co.in',
        otp: dispatchedOtp === '000000' ? '111111' : '000000',
        newPassword: 'NewSecurePassword123',
      });
    expect(wrongOtpRes.status).toBe(400);
    expect(mockPrisma.admin.update).not.toHaveBeenCalled();

    // Short password must fail
    const shortPwdRes = await request(app)
      .post('/api/auth/admin/reset-password')
      .send({
        email: 'ops@vedantabus.co.in',
        otp: dispatchedOtp,
        newPassword: 'short',
      });
    expect(shortPwdRes.status).toBe(400);
    expect(mockPrisma.admin.update).not.toHaveBeenCalled();

    // Valid OTP + valid password succeeds and hashes password
    const resetRes = await request(app)
      .post('/api/auth/admin/reset-password')
      .send({
        email: 'ops@vedantabus.co.in',
        otp: dispatchedOtp,
        newPassword: 'NewSecurePassword123',
      });

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.success).toBe(true);
    expect(mockPrisma.admin.update).toHaveBeenCalledTimes(1);
    const updateArg = mockPrisma.admin.update.mock.calls[0][0];
    expect(updateArg.where).toEqual({ id: 'adm-reset-1' });
    const matches = await bcrypt.compare('NewSecurePassword123', updateArg.data.passwordHash);
    expect(matches).toBe(true);
  });

  test('forgot-password returns generic 200 without sending email for unknown email', async () => {
    mockPrisma.admin.findFirst.mockResolvedValueOnce(null);

    const res = await request(app)
      .post('/api/auth/admin/forgot-password')
      .send({ email: 'unknown@vedantabus.co.in' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(mockSendOtpEmail).not.toHaveBeenCalled();
  });
});
