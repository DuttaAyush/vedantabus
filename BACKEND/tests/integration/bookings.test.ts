import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { releaseSeats } from '../../src/utils/seatLock';
import { disconnectPrisma, getAuthHeader, uniqueId, uniquePhone } from '../helpers/testUtils';

describe('Integration: Bookings & Seat Lock API (/api/bookings)', () => {
  const tag = uniqueId('bk');
  let user1Id: string;
  let user2Id: string;
  let busId: string;
  let routeId: string;
  let tripId: string;
  let createdBookingId: string;

  const holderA = `holderA_${tag}`;
  const holderB = `holderB_${tag}`;

  beforeAll(async () => {
    const [u1, u2, bus, route] = await Promise.all([
      prisma.user.create({
        data: {
          name: 'Booking User 1',
          email: `${tag}_u1@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.user.create({
        data: {
          name: 'Booking User 2',
          email: `${tag}_u2@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.bus.create({
        data: {
          plateNumber: `MH-99-VT-${Math.floor(1000 + Math.random() * 9000)}`,
          type: 'Test Volvo Sleeper (2+1)',
          totalSeats: 36,
          amenities: { wifi: true, charging: true },
          busStyle: 'sleeper',
          status: 'Active',
        },
      }),
      prisma.route.create({
        data: {
          originCity: `BkOrigin_${tag}`,
          destinationCity: `BkDest_${tag}`,
          waypoints: ['Midpoint'],
          distanceKm: 320,
        },
      }),
    ]);

    user1Id = u1.id;
    user2Id = u2.id;
    busId = bus.id;
    routeId = route.id;

    const dep = new Date(Date.now() + 3 * 24 * 3600 * 1000);
    const arr = new Date(dep.getTime() + 6 * 3600 * 1000);
    const trip = await prisma.trip.create({
      data: {
        busId,
        routeId,
        departureDatetime: dep,
        arrivalDatetime: arr,
        baseFare: 800,
        status: 'Scheduled',
        seatPricingConfig: { L1: 900, L2: 800 },
        seatStatuses: { L9: 'blocked' },
      },
    });
    tripId = trip.id;
  });

  afterAll(async () => {
    try {
      await releaseSeats(tripId, ['L1', 'L2', 'L3', 'L4', 'U1'], holderA);
      await releaseSeats(tripId, ['L1', 'L2', 'L3', 'L4', 'U1'], holderB);
      if (tripId) {
        await prisma.busBooking.deleteMany({ where: { tripId } });
        await prisma.trip.deleteMany({ where: { id: tripId } });
      }
      if (busId) await prisma.bus.deleteMany({ where: { id: busId } });
      if (routeId) await prisma.route.deleteMany({ where: { id: routeId } });
      const userIds = [user1Id, user2Id].filter(Boolean);
      if (userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } catch {
      // ignore cleanup error
    }
    await disconnectPrisma();
  });

  describe('GET /api/bookings/seats', () => {
    it('fails with 400 when neither tripId nor busId is provided', async () => {
      const res = await request(app).get('/api/bookings/seats');
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('returns seat map, seatPricingConfig, and seatStatuses by tripId', async () => {
      const res = await request(app)
        .get('/api/bookings/seats')
        .query({ tripId });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.tripId).toBe(tripId);
      expect(res.body.data.seatPricingConfig).toEqual({ L1: 900, L2: 800 });
      expect(res.body.data.seatStatuses).toEqual({ L9: 'blocked' });
    });
  });

  describe('POST /api/bookings/hold & /release', () => {
    it('fails with 400 when selectedSeats is missing or empty', async () => {
      const res = await request(app)
        .post('/api/bookings/hold')
        .send({ tripId, selectedSeats: [] });
      expect(res.status).toBe(400);
    });

    it('acquires hold, reflects in /seats, rejects rival hold with 409, and releases cleanly', async () => {
      const holdRes = await request(app)
        .post('/api/bookings/hold')
        .send({ tripId, selectedSeats: ['L1', 'L2'], lockHolderId: holderA });

      expect(holdRes.status).toBe(200);
      expect(holdRes.body.success).toBe(true);
      expect(holdRes.body.heldSeats).toEqual(['L1', 'L2']);

      const seatsRes = await request(app).get('/api/bookings/seats').query({ tripId });
      expect(seatsRes.body.data.heldSeats).toEqual(expect.arrayContaining(['L1', 'L2']));

      const conflictRes = await request(app)
        .post('/api/bookings/hold')
        .send({ tripId, selectedSeats: ['L2'], lockHolderId: holderB });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.conflictingSeats).toEqual(['L2']);

      const releaseBad = await request(app)
        .post('/api/bookings/release')
        .send({ tripId, selectedSeats: ['L1'] });
      expect(releaseBad.status).toBe(400);

      const releaseOk = await request(app)
        .post('/api/bookings/release')
        .send({ tripId, selectedSeats: ['L1', 'L2'], lockHolderId: holderA });
      expect(releaseOk.status).toBe(200);

      // Rival can now hold L2
      const rivalAfterRelease = await request(app)
        .post('/api/bookings/hold')
        .send({ tripId, selectedSeats: ['L2'], lockHolderId: holderB });
      expect(rivalAfterRelease.status).toBe(200);
    });
  });

  describe('POST /api/bookings, GET /:id, DELETE /:id', () => {
    it('fails with 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .send({ tripId, selectedSeats: ['L3'] });
      expect(res.status).toBe(401);
    });

    it('fails with 400 when selectedSeats is missing', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ tripId });
      expect(res.status).toBe(400);
    });

    it('rejects booking with 409 when seat is held by another lockHolderId', async () => {
      // L2 is currently held by holderB
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({
          tripId,
          selectedSeats: ['L2'],
          lockHolderId: holderA,
        });
      expect(res.status).toBe(409);
    });

    it('creates pending booking, persists gender markers in Trip.seatStatuses, and releases lock', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({
          tripId,
          selectedSeats: [
            { id: 'L2', gender: 'Female' },
            { id: 'L3', gender: 'Male' },
          ],
          lockHolderId: holderB,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.booking.id).toMatch(/^YB-/);
      expect(res.body.booking.status).toBe('Pending');
      expect(res.body.booking.paymentExpiresAt).toBeTruthy();
      expect(Number(res.body.booking.totalAmount)).toBe(1600);
      createdBookingId = res.body.booking.id;

      const updatedTrip = await prisma.trip.findUnique({ where: { id: tripId } });
      expect((updatedTrip?.seatStatuses as Record<string, string>).L2).toBe('ladies');
      expect((updatedTrip?.seatStatuses as Record<string, string>).L3).toBe('male');
      expect((updatedTrip?.seatStatuses as Record<string, string>).L9).toBe('blocked');
    });

    it('rejects double-booking the same seat with 409', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user2Id, 'USER'))
        .send({
          tripId,
          selectedSeats: ['L2'],
        });
      expect(res.status).toBe(409);
    });

    it('GET /api/bookings/:id enforces ownership (403 for other USER, 200 for owner, 404 for missing)', async () => {
      const otherRes = await request(app)
        .get(`/api/bookings/${createdBookingId}`)
        .set(getAuthHeader(user2Id, 'USER'));
      expect(otherRes.status).toBe(403);

      const ownerRes = await request(app)
        .get(`/api/bookings/${createdBookingId}`)
        .set(getAuthHeader(user1Id, 'USER'));
      expect(ownerRes.status).toBe(200);
      expect(ownerRes.body.data.id).toBe(createdBookingId);

      const notFoundRes = await request(app)
        .get('/api/bookings/YB-NONEXISTENT-999')
        .set(getAuthHeader(user1Id, 'USER'));
      expect(notFoundRes.status).toBe(404);
    });

    it('DELETE /api/bookings/:id enforces ownership, cancels booking, and frees gender markers', async () => {
      const otherRes = await request(app)
        .delete(`/api/bookings/${createdBookingId}`)
        .set(getAuthHeader(user2Id, 'USER'));
      expect(otherRes.status).toBe(403);

      const delRes = await request(app)
        .delete(`/api/bookings/${createdBookingId}`)
        .set(getAuthHeader(user1Id, 'USER'));
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.booking.status).toBe('Cancelled');

      const tripAfterCancel = await prisma.trip.findUnique({ where: { id: tripId } });
      const statuses = tripAfterCancel?.seatStatuses as Record<string, string>;
      expect(statuses.L2).toBeUndefined();
      expect(statuses.L3).toBeUndefined();
      expect(statuses.L9).toBe('blocked');

      // Cancelled seat L2 can now be booked again
      const rebookRes = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user2Id, 'USER'))
        .send({ tripId, selectedSeats: ['L2'] });
      expect(rebookRes.status).toBe(201);
    });
  });

  describe('Security & Pricing regression specs', () => {
    it('POST /api/bookings should reject unauthenticated userIdHint impersonation', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .send({ tripId, selectedSeats: ['U1'], userId: user1Id });
      expect(res.status).toBe(401);
    });

    it('POST /api/bookings should compute fare using seatPricingConfig when configured', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ tripId, selectedSeats: ['L1'] });
      expect(res.status).toBe(201);
      expect(Number(res.body.booking.totalAmount)).toBe(900);
    });

    it('POST /api/bookings should return 404 for procedural or nonexistent tripId instead of falling back', async () => {
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ tripId: 'trip_proc_1', busId: 'bus_proc_1', selectedSeats: ['L1'] });
      expect(res.status).toBe(404);
    });

    it('POST /api/bookings should compute checkout add-ons and 5% GST server-side when includeTaxes is true', async () => {
      // L4 baseFare=800 + insurance(15) + satvikMeal(149) = 964; 5% GST = Math.round(964*0.05) = 48 -> 1012
      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({
          tripId,
          selectedSeats: ['L4'],
          includeInsurance: true,
          includeCabPickup: false,
          includeSatvikMeal: true,
          includeTaxes: true,
        });
      expect(res.status).toBe(201);
      expect(Number(res.body.booking.totalAmount)).toBe(1012);
    });

    it('POST /api/bookings should reject booking when seat is held by another session even if lockHolderId is omitted', async () => {
      const holdRes = await request(app)
        .post('/api/bookings/hold')
        .send({ tripId, selectedSeats: ['L5'], lockHolderId: holderA });
      expect(holdRes.status).toBe(200);

      const res = await request(app)
        .post('/api/bookings')
        .set(getAuthHeader(user2Id, 'USER'))
        .send({ tripId, selectedSeats: ['L5'] });
      expect(res.status).toBe(409);

      await releaseSeats(tripId, ['L5'], holderA);
    });
  });
});
