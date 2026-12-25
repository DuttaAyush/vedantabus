import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { disconnectPrisma, getAuthHeader, uniqueId, uniquePhone } from '../helpers/testUtils';

describe('Integration: Tour Packages API (/api/packages)', () => {
  const tag = uniqueId('pkg');
  let user1Id: string;
  let user2Id: string;
  let packageId: string;
  let createdPkgBookingId: string;
  const slugId = `slug-${tag}`;

  beforeAll(async () => {
    const [u1, u2, pkg] = await Promise.all([
      prisma.user.create({
        data: {
          name: 'Package Traveler 1',
          email: `${tag}_u1@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.user.create({
        data: {
          name: 'Package Traveler 2',
          email: `${tag}_u2@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.tourPackage.create({
        data: {
          title: `Test Himalayan Retreat ${tag}`,
          category: 'Spiritual',
          pricePerPerson: 12000,
          durationDays: 4,
          itinerary: {
            id: slugId,
            duration: '4 Days / 3 Nights',
            highlights: ['Darshan', 'Meals'],
          },
          isActive: true,
        },
      }),
    ]);

    user1Id = u1.id;
    user2Id = u2.id;
    packageId = pkg.id;
  });

  afterAll(async () => {
    try {
      if (packageId) {
        await prisma.packageBooking.deleteMany({ where: { packageId } });
        await prisma.tourPackage.deleteMany({ where: { id: packageId } });
      }
      const userIds = [user1Id, user2Id].filter(Boolean);
      if (userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } catch {
      // ignore cleanup error
    }
    await disconnectPrisma();
  });

  describe('GET /api/packages & GET /api/packages/:id', () => {
    it('lists active packages and filters by category', async () => {
      const allRes = await request(app).get('/api/packages');
      expect(allRes.status).toBe(200);
      expect(Array.isArray(allRes.body)).toBe(true);
      expect(allRes.body.some((p: any) => p.id === packageId && p.title.includes(tag))).toBe(true);

      const filteredRes = await request(app)
        .get('/api/packages')
        .query({ category: 'spiritual' });
      expect(filteredRes.status).toBe(200);
      for (const pkg of filteredRes.body) {
        expect(pkg.category).toBe('Spiritual');
      }
    });

    it('retrieves single package by UUID or itinerary slug and returns 404 for unknown', async () => {
      const byUuid = await request(app).get(`/api/packages/${packageId}`);
      expect(byUuid.status).toBe(200);
      expect(byUuid.body.title).toContain(tag);
      expect(byUuid.body.id).toBe(packageId);

      const bySlug = await request(app).get(`/api/packages/${slugId}`);
      expect(bySlug.status).toBe(200);
      expect(bySlug.body.title).toContain(tag);
      expect(bySlug.body.id).toBe(packageId);

      const missing = await request(app).get('/api/packages/nonexistent-pkg-99999');
      expect(missing.status).toBe(404);
    });
  });

  describe('POST /api/packages/book & cancellation', () => {
    it('requires authentication (401) and required fields (400)', async () => {
      const unauth = await request(app).post('/api/packages/book').send({ packageId, travelersCount: 2 });
      expect(unauth.status).toBe(401);

      const badBody = await request(app)
        .post('/api/packages/book')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ travelersCount: 2 });
      expect(badBody.status).toBe(400);
    });

    it('books a package cleanly and returns PB- ID', async () => {
      const res = await request(app)
        .post('/api/packages/book')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({
          packageId,
          travelersCount: 2,
          travelDate: '2027-01-15',
          totalAmount: 24000,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.booking.id).toMatch(/^PB-/);
      expect(res.body.booking.status).toBe('Pending');
      expect(res.body.booking.paymentExpiresAt).toBeTruthy();
      expect(res.body.booking.packageId).toBe(packageId);
      createdPkgBookingId = res.body.booking.id;
    });

    it('enforces ownership on cancel and cancels via POST /cancel/:id and DELETE /bookings/:id', async () => {
      const forbidden = await request(app)
        .post(`/api/packages/cancel/${createdPkgBookingId}`)
        .set(getAuthHeader(user2Id, 'USER'));
      expect(forbidden.status).toBe(403);

      const notFound = await request(app)
        .delete('/api/packages/bookings/PB-MISSING-999')
        .set(getAuthHeader(user1Id, 'USER'));
      expect(notFound.status).toBe(404);

      const cancelRes = await request(app)
        .post(`/api/packages/cancel/${createdPkgBookingId}`)
        .set(getAuthHeader(user1Id, 'USER'));
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.booking.status).toBe('Cancelled');

      const delRes = await request(app)
        .delete(`/api/packages/bookings/${createdPkgBookingId}`)
        .set(getAuthHeader(user1Id, 'USER'));
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.booking.status).toBe('Cancelled');
    });
  });

  describe('Security & Pricing regression specs', () => {
    it('POST /api/packages/book should return 404 for unknown packageId instead of falling back', async () => {
      const res = await request(app)
        .post('/api/packages/book')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ packageId: 'completely-unknown-pkg-id', travelersCount: 2 });
      expect(res.status).toBe(404);
    });

    it('POST /api/packages/book should compute totalAmount server-side instead of trusting client amount', async () => {
      const res = await request(app)
        .post('/api/packages/book')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ packageId, travelersCount: 2, totalAmount: 1 });
      expect(res.status).toBe(201);
      expect(Number(res.body.booking.totalAmount)).toBe(24000);
    });

    it('POST /api/packages/book should compute hotelTier, transportMode, insurance, and 5% GST server-side', async () => {
      // (12000 + 4500 4star) * 2 = 33000 + 5000 (sedan) + 598 (insurance 299*2) = 38598; 5% GST = 1930 -> 40528
      const res = await request(app)
        .post('/api/packages/book')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({
          packageId,
          travelersCount: 2,
          hotelTier: '4star',
          transportMode: 'private-sedan',
          includeTravelInsurance: true,
          includeAirportTransfer: false,
          includeTaxes: true,
        });
      expect(res.status).toBe(201);
      expect(Number(res.body.booking.totalAmount)).toBe(40528);
    });
  });
});
