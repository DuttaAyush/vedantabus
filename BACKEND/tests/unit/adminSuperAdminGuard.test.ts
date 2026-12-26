import request from 'supertest';
import jwt from 'jsonwebtoken';

jest.mock('../../src/prisma', () => ({
  prisma: {
    admin: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
  },
}));

import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { ACCESS_SECRET } from '../../src/middleware/auth';

const mockPrisma = prisma as any;

function superAdminToken() {
  return jwt.sign({ id: 'sa-1', email: 'superadmin@vedantabus.co.in', role: 'SUPER_ADMIN' }, ACCESS_SECRET, {
    expiresIn: '15m',
  });
}

describe('Unit: Admin Creation Super-Admin Guard (/api/admin/admins)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('POST /api/admin/admins rejects SUPER_ADMIN creation with 403 and exact UI message', async () => {
    const res = await request(app)
      .post('/api/admin/admins')
      .set('Authorization', `Bearer ${superAdminToken()}`)
      .send({
        name: 'Test Super',
        email: 'newsuper@vedantabus.co.in',
        phone: '9999999999',
        password: 'password123',
        role: 'SUPER_ADMIN',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Super admin cannot be created from UI.');
    expect(mockPrisma.admin.create).not.toHaveBeenCalled();
  });

  test('PATCH /api/admin/admins/:id rejects promoting an ADMIN to SUPER_ADMIN with 403', async () => {
    mockPrisma.admin.findUnique.mockResolvedValueOnce({
      id: 'adm-1',
      email: 'ops@vedantabus.co.in',
      role: 'ADMIN',
    });

    const res = await request(app)
      .patch('/api/admin/admins/adm-1')
      .set('Authorization', `Bearer ${superAdminToken()}`)
      .send({ role: 'SUPER_ADMIN' });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Super admin cannot be created from UI.');
    expect(mockPrisma.admin.update).not.toHaveBeenCalled();
  });
});
