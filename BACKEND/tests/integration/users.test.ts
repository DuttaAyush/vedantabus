import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { disconnectPrisma, getAuthHeader, uniqueId, uniquePhone } from '../helpers/testUtils';

describe('Integration: Users API (/api/users)', () => {
  const tag = uniqueId('usr');
  let userId: string;
  let otherUserId: string;
  const userEmail = `${tag}@vedbus-test.local`;
  const otherEmail = `${tag}_other@vedbus-test.local`;
  const otherPhone = uniquePhone();

  beforeAll(async () => {
    const [u1, u2] = await Promise.all([
      prisma.user.create({
        data: {
          name: 'Profile Primary User',
          email: userEmail,
          phone: uniquePhone(),
          passwordHash: 'initial_hash',
          role: 'USER',
        },
      }),
      prisma.user.create({
        data: {
          name: 'Profile Other User',
          email: otherEmail,
          phone: otherPhone,
          passwordHash: 'initial_hash',
          role: 'USER',
        },
      }),
    ]);
    userId = u1.id;
    otherUserId = u2.id;
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({
        where: { id: { in: [userId, otherUserId].filter(Boolean) } },
      });
    } catch {
      // ignore cleanup errors
    }
    await disconnectPrisma();
  });

  it('rejects unauthenticated access to /profile and /my-bookings with 401', async () => {
    const pRes = await request(app).get('/api/users/profile');
    expect(pRes.status).toBe(401);

    const bRes = await request(app).get('/api/users/my-bookings');
    expect(bRes.status).toBe(401);
  });

  it('GET /api/users/profile returns user details without passwordHash', async () => {
    const res = await request(app)
      .get('/api/users/profile')
      .set(getAuthHeader(userId, 'USER'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.id).toBe(userId);
    expect(res.body.data.email).toBe(userEmail);
    expect(res.body.data).not.toHaveProperty('passwordHash');
  });

  it('GET /api/users/profile returns 404 when JWT references a deleted/nonexistent user', async () => {
    const res = await request(app)
      .get('/api/users/profile')
      .set(getAuthHeader('00000000-0000-0000-0000-000000000000', 'USER'));

    expect(res.status).toBe(404);
  });

  it('PATCH /api/users/profile validates empty payload, password length, and duplicate email/phone', async () => {
    const emptyRes = await request(app)
      .patch('/api/users/profile')
      .set(getAuthHeader(userId, 'USER'))
      .send({});
    expect(emptyRes.status).toBe(400);

    const shortPassRes = await request(app)
      .patch('/api/users/profile')
      .set(getAuthHeader(userId, 'USER'))
      .send({ password: '123' });
    expect(shortPassRes.status).toBe(400);

    const dupEmailRes = await request(app)
      .patch('/api/users/profile')
      .set(getAuthHeader(userId, 'USER'))
      .send({ email: otherEmail });
    expect(dupEmailRes.status).toBe(409);

    const dupPhoneRes = await request(app)
      .patch('/api/users/profile')
      .set(getAuthHeader(userId, 'USER'))
      .send({ phone: otherPhone });
    expect(dupPhoneRes.status).toBe(409);
  });

  it('PATCH /api/users/profile updates name and password and persists to DB', async () => {
    const newPassword = 'UpdatedPass@2026';
    const res = await request(app)
      .patch('/api/users/profile')
      .set(getAuthHeader(userId, 'USER'))
      .send({ name: 'Updated Profile User', password: newPassword });

    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Updated Profile User');
    expect(res.body.data).not.toHaveProperty('passwordHash');

    // Verify new password works via /api/auth/login
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: userEmail, password: newPassword });
    expect(loginRes.status).toBe(200);
  });

  it('GET /api/users/my-bookings returns busBookings and packageBookings arrays', async () => {
    const res = await request(app)
      .get('/api/users/my-bookings')
      .set(getAuthHeader(userId, 'USER'));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data.busBookings)).toBe(true);
    expect(Array.isArray(res.body.data.packageBookings)).toBe(true);
  });
});
