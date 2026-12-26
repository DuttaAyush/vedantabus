import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { disconnectPrisma, getAuthHeader, uniqueId, uniquePhone } from '../helpers/testUtils';

describe('Integration: Offers, Support, Tracking & Homepage APIs', () => {
  const tag = uniqueId('misc');
  let user1Id: string;
  let user2Id: string;
  let busId: string;
  let routeId: string;
  let tripId: string;
  let bookingId: string;
  let activeOfferId: string;
  let expiredOfferId: string;
  let inquiryId: string | null = null;
  let ticketId: string | null = null;

  const activeCode = `VTACT${Date.now().toString().slice(-5)}`;
  const expiredCode = `VTEXP${Date.now().toString().slice(-5)}`;

  beforeAll(async () => {
    const [u1, u2, bus, route, activeOffer, expiredOffer] = await Promise.all([
      prisma.user.create({
        data: {
          name: 'Misc Test User 1',
          email: `${tag}_u1@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.user.create({
        data: {
          name: 'Misc Test User 2',
          email: `${tag}_u2@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.bus.create({
        data: {
          plateNumber: `MH-88-VT-${Math.floor(1000 + Math.random() * 9000)}`,
          type: 'Test Tracker Bus',
          totalSeats: 40,
          amenities: { gps: true },
          status: 'Active',
        },
      }),
      prisma.route.create({
        data: {
          originCity: `TrackFrom_${tag}`,
          destinationCity: `TrackTo_${tag}`,
          waypoints: ['Toll'],
          distanceKm: 250,
        },
      }),
      prisma.offer.create({
        data: {
          code: activeCode,
          discountPercentage: 20,
          maxDiscountAmount: 500,
          validUntil: new Date('2030-12-31'),
          isActive: true,
        },
      }),
      prisma.offer.create({
        data: {
          code: expiredCode,
          discountPercentage: 25,
          maxDiscountAmount: 600,
          validUntil: new Date('2020-01-01'),
          isActive: true,
        },
      }),
    ]);

    user1Id = u1.id;
    user2Id = u2.id;
    busId = bus.id;
    routeId = route.id;
    activeOfferId = activeOffer.id;
    expiredOfferId = expiredOffer.id;

    const dep = new Date(Date.now() - 2 * 3600 * 1000);
    const arr = new Date(Date.now() + 2 * 3600 * 1000);
    const trip = await prisma.trip.create({
      data: {
        busId,
        routeId,
        departureDatetime: dep,
        arrivalDatetime: arr,
        baseFare: 600,
        status: 'On_Time',
      },
    });
    tripId = trip.id;

    const booking = await prisma.busBooking.create({
      data: {
        id: `YB-TRK-${Date.now().toString().slice(-6)}`,
        userId: user1Id,
        tripId,
        seatNumbers: ['L1'],
        totalAmount: 600,
        status: 'Confirmed',
      },
    });
    bookingId = booking.id;
  });

  afterAll(async () => {
    try {
      if (ticketId) await prisma.supportTicket.deleteMany({ where: { id: ticketId } });
      if (inquiryId) await prisma.contactInquiry.deleteMany({ where: { id: inquiryId } });
      if (bookingId) await prisma.busBooking.deleteMany({ where: { id: bookingId } });
      if (tripId) await prisma.trip.deleteMany({ where: { id: tripId } });
      if (busId) await prisma.bus.deleteMany({ where: { id: busId } });
      if (routeId) await prisma.route.deleteMany({ where: { id: routeId } });
      const offerIds = [activeOfferId, expiredOfferId].filter(Boolean);
      if (offerIds.length > 0) await prisma.offer.deleteMany({ where: { id: { in: offerIds } } });
      const userIds = [user1Id, user2Id].filter(Boolean);
      if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } catch {
      // ignore cleanup error
    }
    await disconnectPrisma();
  });

  describe('Homepage (/api/homepage)', () => {
    it('returns offers, popularRoutes, and featuredPackages on / and /data', async () => {
      for (const path of ['/api/homepage', '/api/homepage/data']) {
        const res = await request(app).get(path);
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Array.isArray(res.body.data.offers)).toBe(true);
        expect(Array.isArray(res.body.data.popularRoutes)).toBe(true);
        expect(Array.isArray(res.body.data.featuredPackages)).toBe(true);
      }
    });
  });

  describe('Offers (/api/offers)', () => {
    it('GET /api/offers returns only active non-expired offers', async () => {
      const res = await request(app).get('/api/offers');
      expect(res.status).toBe(200);
      const codes = res.body.data.map((o: any) => o.code);
      expect(codes).toContain(activeCode);
      expect(codes).not.toContain(expiredCode);
    });

    it('POST /api/offers/validate rejects missing, unknown, and expired codes, and accepts valid trimmed/lowercase code', async () => {
      const missing = await request(app).post('/api/offers/validate').send({});
      expect(missing.status).toBe(400);

      const unknown = await request(app).post('/api/offers/validate').send({ code: 'NO_SUCH_CODE' });
      expect(unknown.status).toBe(400);

      const expired = await request(app).post('/api/offers/validate').send({ code: expiredCode });
      expect(expired.status).toBe(400);

      const valid = await request(app)
        .post('/api/offers/validate')
        .send({ code: `  ${activeCode.toLowerCase()}  ` });
      expect(valid.status).toBe(200);
      expect(valid.body.data.code).toBe(activeCode);
      expect(valid.body.data.discountPercentage).toBe(20);
      expect(valid.body.data.maxDiscountAmount).toBe(500);
    });

    it('hides coupon from GET /api/offers and /api/homepage when isHidden is true, while allowing direct POST /api/offers/validate', async () => {
      const hideRes = await request(app)
        .patch(`/api/admin/offers/${activeOfferId}`)
        .set(getAuthHeader(user1Id, 'ADMIN'))
        .send({ isHidden: true });
      expect(hideRes.status).toBe(200);
      expect(hideRes.body.data.isHidden).toBe(true);

      const publicOffers = await request(app).get('/api/offers');
      expect(publicOffers.status).toBe(200);
      expect(publicOffers.body.data.map((o: any) => o.code)).not.toContain(activeCode);

      const homeRes = await request(app).get('/api/homepage');
      expect(homeRes.status).toBe(200);
      expect(homeRes.body.data.offers.map((o: any) => o.code)).not.toContain(activeCode);

      const validateHidden = await request(app)
        .post('/api/offers/validate')
        .send({ code: activeCode });
      expect(validateHidden.status).toBe(200);
      expect(validateHidden.body.data.code).toBe(activeCode);

      const unhideRes = await request(app)
        .patch(`/api/admin/offers/${activeOfferId}`)
        .set(getAuthHeader(user1Id, 'ADMIN'))
        .send({ isHidden: false });
      expect(unhideRes.status).toBe(200);
      expect(unhideRes.body.data.isHidden).toBe(false);
    });

    it('supports flat rupee discount when discountPercentage is omitted/0, enforces minBookingAmount, and clamps discount so price is never negative', async () => {
      const flatCode = `FLAT${Date.now().toString().slice(-5)}`;
      const createRes = await request(app)
        .post('/api/admin/offers')
        .set(getAuthHeader(user1Id, 'ADMIN'))
        .send({
          code: flatCode,
          maxDiscountAmount: 1000,
          minBookingAmount: 300,
          validUntil: '2030-12-31',
          applicableOn: 'ALL',
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.discountPercentage).toBe(0);
      expect(Number(createRes.body.data.minBookingAmount)).toBe(300);
      const flatOfferId = createRes.body.data.id;

      try {
        // Below minBookingAmount -> rejected
        const belowMin = await request(app)
          .post('/api/offers/validate')
          .send({ code: flatCode, bookingType: 'BUS', subtotal: 250 });
        expect(belowMin.status).toBe(400);

        // Above minBookingAmount (500) even when flat discount (1000) > subtotal (500) -> clamped to 500 (final price 0, never negative)
        const clamped = await request(app)
          .post('/api/offers/validate')
          .send({ code: flatCode, bookingType: 'BUS', subtotal: 500 });
        expect(clamped.status).toBe(200);
        expect(clamped.body.data.discountPercentage).toBe(0);
        expect(clamped.body.data.discountAmount).toBe(500);
      } finally {
        await prisma.offer.deleteMany({ where: { id: flatOfferId } });
      }
    });

    it('supports percentage-only coupon when maxDiscountAmount is blank/0 with description, and rejects when both are blank', async () => {
      const missingBoth = await request(app)
        .post('/api/admin/offers')
        .set(getAuthHeader(user1Id, 'ADMIN'))
        .send({ code: `EMPTY${Date.now().toString().slice(-4)}`, validUntil: '2030-12-31' });
      expect(missingBoth.status).toBe(400);

      const pctCode = `PCTONLY${Date.now().toString().slice(-4)}`;
      const createRes = await request(app)
        .post('/api/admin/offers')
        .set(getAuthHeader(user1Id, 'ADMIN'))
        .send({
          code: pctCode,
          description: '20% off uncapped festive offer',
          discountPercentage: 20,
          validUntil: '2030-12-31',
          applicableOn: 'ALL',
        });
      expect(createRes.status).toBe(201);
      expect(Number(createRes.body.data.maxDiscountAmount)).toBe(0);
      expect(createRes.body.data.description).toBe('20% off uncapped festive offer');
      const pctOfferId = createRes.body.data.id;

      try {
        const validateRes = await request(app)
          .post('/api/offers/validate')
          .send({ code: pctCode, bookingType: 'BUS', subtotal: 2000 });
        expect(validateRes.status).toBe(200);
        expect(validateRes.body.data.description).toBe('20% off uncapped festive offer');
        expect(validateRes.body.data.discountAmount).toBe(400);
      } finally {
        await prisma.offer.deleteMany({ where: { id: pctOfferId } });
      }
    });
  });

  describe('Support & Contact Inquiries (/api/support)', () => {
    it('POST /api/support/contact creates public ContactInquiry lead and validates required fields', async () => {
      const bad = await request(app).post('/api/support/contact').send({ name: 'No Phone' });
      expect(bad.status).toBe(400);

      const ok = await request(app).post('/api/support/contact').send({
        name: `Lead ${tag}`,
        mobile: '+919988776655',
        email: `${tag}_lead@vedbus-test.local`,
        service: 'Corporate Charter',
        note: 'Automated test inquiry',
      });
      expect(ok.status).toBe(201);
      expect(ok.body.data.inquiry.status).toBe('New');
      inquiryId = ok.body.data.inquiry.id;
    });

    it('POST & GET /api/support require auth, validate subject length, and isolate tickets per user', async () => {
      const unauth = await request(app).get('/api/support');
      expect(unauth.status).toBe(401);

      const shortSubj = await request(app)
        .post('/api/support')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ subject: 'Hey', message: 'Too short' });
      expect(shortSubj.status).toBe(400);

      const createRes = await request(app)
        .post('/api/support')
        .set(getAuthHeader(user1Id, 'USER'))
        .send({ subject: `Test Ticket ${tag}`, message: 'Boarding point help needed' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.ticket.status).toBe('Open');
      ticketId = createRes.body.data.ticket.id;

      const u1Tickets = await request(app)
        .get('/api/support')
        .set(getAuthHeader(user1Id, 'USER'));
      expect(u1Tickets.status).toBe(200);
      expect(u1Tickets.body.data.some((t: any) => t.id === ticketId)).toBe(true);

      const u2Tickets = await request(app)
        .get('/api/support')
        .set(getAuthHeader(user2Id, 'USER'));
      expect(u2Tickets.status).toBe(200);
      expect(u2Tickets.body.data.some((t: any) => t.id === ticketId)).toBe(false);
    });
  });

  describe('Tracking (/api/tracking)', () => {
    it('tracks trip progress by Trip ID and by YB- Booking ID', async () => {
      const byTrip = await request(app).get(`/api/tracking/${tripId}`);
      expect(byTrip.status).toBe(200);
      expect(byTrip.body.data.tripId).toBe(tripId);
      expect(byTrip.body.data.origin).toBe(`TrackFrom_${tag}`);
      expect(byTrip.body.data.progressPercentage).toBeGreaterThanOrEqual(0);
      expect(byTrip.body.data.progressPercentage).toBeLessThanOrEqual(100);
      expect(byTrip.body.data.gps.simulated).toBe(true);

      const byBooking = await request(app).get(`/api/tracking/${bookingId}`);
      expect(byBooking.status).toBe(200);
      expect(byBooking.body.data.tripId).toBe(tripId);
      expect(byBooking.body.data.ticketId).toBe(bookingId);
    });

    it('GET /api/tracking/:tripId should return 404 for unknown trip ID instead of falling back', async () => {
      const res = await request(app).get('/api/tracking/nonexistent-trip-99999');
      expect(res.status).toBe(404);
    });
  });
});
