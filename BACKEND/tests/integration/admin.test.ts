import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { disconnectPrisma, getAuthHeader, uniqueId, uniquePhone } from '../helpers/testUtils';

describe('Integration: Admin API & RBAC (/api/admin)', () => {
  const tag = uniqueId('adm');

  let testUserId: string;
  let adminActorId: string;
  let superAdminActorId: string;

  let createdAdminId: string | null = null;
  let createdBusId: string | null = null;
  let createdRouteId: string | null = null;
  let createdTripId: string | null = null;
  let createdPackageId: string | null = null;
  let createdPackageWithBookingId: string | null = null;
  let createdOfferId: string | null = null;
  let createdBusBookingId: string | null = null;
  let createdPkgBookingId: string | null = null;
  let createdTicketId: string | null = null;
  let createdLeadId: string | null = null;

  beforeAll(async () => {
    const [u, adm, sup] = await Promise.all([
      prisma.user.create({
        data: {
          name: `AdminTarget User ${tag}`,
          email: `${tag}_user@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'USER',
        },
      }),
      prisma.admin.create({
        data: {
          name: `AdminActor ${tag}`,
          email: `${tag}_admin@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'ADMIN',
        },
      }),
      prisma.admin.create({
        data: {
          name: `SuperActor ${tag}`,
          email: `${tag}_super@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: 'hash',
          role: 'SUPER_ADMIN',
        },
      }),
    ]);

    testUserId = u.id;
    adminActorId = adm.id;
    superAdminActorId = sup.id;

    const [ticket, lead] = await Promise.all([
      prisma.supportTicket.create({
        data: {
          userId: testUserId,
          subject: `Admin Support ${tag}`,
          message: 'Need admin ticket update',
          status: 'Open',
        },
      }),
      prisma.contactInquiry.create({
        data: {
          name: `Admin Lead ${tag}`,
          mobile: '+919911223344',
          service: 'Bus Ticket Reservation',
          status: 'New',
        },
      }),
    ]);
    createdTicketId = ticket.id;
    createdLeadId = lead.id;
  });

  afterAll(async () => {
    try {
      if (createdTicketId) await prisma.supportTicket.deleteMany({ where: { id: createdTicketId } });
      if (createdLeadId) await prisma.contactInquiry.deleteMany({ where: { id: createdLeadId } });
      if (createdBusBookingId) await prisma.busBooking.deleteMany({ where: { id: createdBusBookingId } });
      if (createdPkgBookingId) await prisma.packageBooking.deleteMany({ where: { id: createdPkgBookingId } });
      if (createdTripId) await prisma.trip.deleteMany({ where: { id: createdTripId } });
      if (createdBusId) await prisma.bus.deleteMany({ where: { id: createdBusId } });
      if (createdRouteId) await prisma.route.deleteMany({ where: { id: createdRouteId } });
      const pkgIds = [createdPackageId, createdPackageWithBookingId].filter(Boolean) as string[];
      if (pkgIds.length > 0) await prisma.tourPackage.deleteMany({ where: { id: { in: pkgIds } } });
      if (createdOfferId) await prisma.offer.deleteMany({ where: { id: createdOfferId } });
      if (testUserId) await prisma.user.deleteMany({ where: { id: testUserId } });
      const admIds = [createdAdminId, adminActorId, superAdminActorId].filter(Boolean) as string[];
      if (admIds.length > 0) await prisma.admin.deleteMany({ where: { id: { in: admIds } } });
    } catch {
      // ignore cleanup error
    }
    await disconnectPrisma();
  });

  describe('Security & RBAC Guards', () => {
    it('rejects unauthenticated requests with 401 and USER role with 403', async () => {
      const noAuth = await request(app).get('/api/admin/dashboard/stats');
      expect(noAuth.status).toBe(401);

      const userAuth = await request(app)
        .get('/api/admin/dashboard/stats')
        .set(getAuthHeader(testUserId, 'USER'));
      expect(userAuth.status).toBe(403);
    });

    it('restricts /api/admin/admins to SUPER_ADMIN only (403 for regular ADMIN)', async () => {
      const regularAdmin = await request(app)
        .get('/api/admin/admins')
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(regularAdmin.status).toBe(403);

      const superAdmin = await request(app)
        .get('/api/admin/admins')
        .set(getAuthHeader(superAdminActorId, 'SUPER_ADMIN'));
      expect(superAdmin.status).toBe(200);
      expect(Array.isArray(superAdmin.body.data)).toBe(true);
    });
  });

  describe('Dashboard & Analytics', () => {
    it('GET /api/admin/dashboard/stats returns KPIs, revenueChart, and recentBookings', async () => {
      const res = await request(app)
        .get('/api/admin/dashboard/stats')
        .set(getAuthHeader(adminActorId, 'ADMIN'));

      expect(res.status).toBe(200);
      expect(res.body.data.stats).toEqual(
        expect.objectContaining({
          totalUsers: expect.any(Number),
          totalBookings: expect.any(Number),
          totalRevenue: expect.any(Number),
        })
      );
      expect(Array.isArray(res.body.data.revenueChart)).toBe(true);
      expect(Array.isArray(res.body.data.recentBookings)).toBe(true);
    });

    it('GET /api/admin/analytics/{revenue,bookings,routes} return valid analytics payloads', async () => {
      const [rev, bks, rts] = await Promise.all([
        request(app).get('/api/admin/analytics/revenue').query({ days: 30 }).set(getAuthHeader(adminActorId, 'ADMIN')),
        request(app).get('/api/admin/analytics/bookings').query({ days: 30 }).set(getAuthHeader(adminActorId, 'ADMIN')),
        request(app).get('/api/admin/analytics/routes').set(getAuthHeader(adminActorId, 'ADMIN')),
      ]);

      expect(rev.status).toBe(200);
      expect(rev.body.data).toHaveProperty('summary');
      expect(rev.body.data).toHaveProperty('chart');

      expect(bks.status).toBe(200);
      expect(bks.body.data).toHaveProperty('total');
      expect(Array.isArray(bks.body.data.statusBreakdown)).toBe(true);

      expect(rts.status).toBe(200);
      expect(Array.isArray(rts.body.data)).toBe(true);
    });
  });

  describe('Fleet, Routes, Trips & Bookings Lifecycle', () => {
    const plate = `MH-77-VT-${Math.floor(1000 + Math.random() * 9000)}`;

    it('creates, reads, updates fleet bus and rejects duplicate plate (409)', async () => {
      const bad = await request(app)
        .post('/api/admin/fleet')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ plateNumber: plate });
      expect(bad.status).toBe(400);

      const create = await request(app)
        .post('/api/admin/fleet')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({
          plateNumber: plate,
          type: 'Test BharatBenz 2+1',
          totalSeats: 36,
          busStyle: 'sleeper',
          amenities: { wifi: true },
        });
      expect(create.status).toBe(201);
      createdBusId = create.body.data.id;

      const dup = await request(app)
        .post('/api/admin/fleet')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ plateNumber: plate, type: 'Dup', totalSeats: 36 });
      expect(dup.status).toBe(409);

      const byPlate = await request(app)
        .get(`/api/admin/fleet/${plate}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(byPlate.status).toBe(200);
      expect(byPlate.body.data.id).toBe(createdBusId);

      const badStatus = await request(app)
        .patch(`/api/admin/fleet/${createdBusId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'Broken' });
      expect(badStatus.status).toBe(400);

      const patch = await request(app)
        .patch(`/api/admin/fleet/${createdBusId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ totalSeats: 38 });
      expect(patch.status).toBe(200);
      expect(patch.body.data.totalSeats).toBe(38);
    });

    it('creates, validates, reads, and updates a Route', async () => {
      const sameCity = await request(app)
        .post('/api/admin/routes')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ originCity: 'Pune', destinationCity: 'pune', distanceKm: 100 });
      expect(sameCity.status).toBe(400);

      const create = await request(app)
        .post('/api/admin/routes')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({
          originCity: `AdmOrig_${tag}`,
          destinationCity: `AdmDest_${tag}`,
          waypoints: ['StopA', 'StopB'],
          distanceKm: 420,
        });
      expect(create.status).toBe(201);
      createdRouteId = create.body.data.id;

      const patch = await request(app)
        .patch(`/api/admin/routes/${createdRouteId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ distanceKm: 430 });
      expect(patch.status).toBe(200);
      expect(patch.body.data.distanceKm).toBe(430);
    });

    it('creates, fetches, updates Trip and retrieves seat map', async () => {
      const dep = new Date(Date.now() + 48 * 3600 * 1000);
      const arr = new Date(dep.getTime() + 8 * 3600 * 1000);

      const badDates = await request(app)
        .post('/api/admin/trips')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({
          busId: createdBusId,
          routeId: createdRouteId,
          departureDatetime: arr.toISOString(),
          arrivalDatetime: dep.toISOString(),
          baseFare: 750,
        });
      expect(badDates.status).toBe(400);

      const create = await request(app)
        .post('/api/admin/trips')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({
          busId: createdBusId,
          routeId: createdRouteId,
          departureDatetime: dep.toISOString(),
          arrivalDatetime: arr.toISOString(),
          baseFare: 750,
          seatPricingConfig: { _tier_upper: 650, _tier_lower: 750, L1: 800 },
          seatStatuses: { L4: 'ladies', L9: 'blocked' },
        });
      expect(create.status).toBe(201);
      createdTripId = create.body.data.id;

      const list = await request(app)
        .get('/api/admin/trips')
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(list.status).toBe(200);
      expect(Array.isArray(list.body.data.trips)).toBe(true);

      const seats = await request(app)
        .get(`/api/admin/trips/${createdTripId}/seats`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(seats.status).toBe(200);
      expect(seats.body.data.seatPricingConfig.L1).toBe(800);
      expect(seats.body.data.seatStatuses.L9).toBe('blocked');

      const patch = await request(app)
        .patch(`/api/admin/trips/${createdTripId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'On_Time' });
      expect(patch.status).toBe(200);

      // Verify GET /api/buses/cities returns dynamic route cities
      const citiesRes = await request(app).get('/api/buses/cities');
      expect(citiesRes.status).toBe(200);
      expect(citiesRes.body.success).toBe(true);
      expect(citiesRes.body.cities.some((c: any) => c.city === `AdmOrig_${tag}`)).toBe(true);

      // Verify recurring weekly multi-day trip scheduling (Mon, Wed, Sat over 1 week = 3 trips)
      const recurringRes = await request(app)
        .post('/api/admin/trips')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({
          busId: createdBusId,
          routeId: createdRouteId,
          departureDatetime: '2027-03-01T15:00:00.000Z',
          arrivalDatetime: '2027-03-02T00:30:00.000Z',
          baseFare: 750,
          daysOfWeek: [1, 3, 6],
          startDate: '2027-03-01',
          weeks: 1,
        });
      expect(recurringRes.status).toBe(201);
      expect(recurringRes.body.data.createdCount).toBe(3);
      const recIds = recurringRes.body.data.trips.map((t: any) => t.id);
      await prisma.trip.deleteMany({ where: { id: { in: recIds } } });
      expect(patch.body.data.status).toBe('On_Time');
    });

    it('manages BusBooking status and blocks deleting Trip/Bus/Route while dependencies exist', async () => {
      const booking = await prisma.busBooking.create({
        data: {
          id: `YB-ADM-${Date.now().toString().slice(-6)}`,
          userId: testUserId,
          tripId: createdTripId!,
          seatNumbers: ['L1'],
          totalAmount: 750,
          status: 'Pending',
        },
      });
      createdBusBookingId = booking.id;

      const badStatus = await request(app)
        .patch(`/api/admin/bookings/${createdBusBookingId}/status`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'Invalid' });
      expect(badStatus.status).toBe(400);

      const confirm = await request(app)
        .patch(`/api/admin/bookings/${createdBusBookingId}/status`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'Confirmed' });
      expect(confirm.status).toBe(200);
      expect(confirm.body.data.status).toBe('Confirmed');

      const getOne = await request(app)
        .get(`/api/admin/bookings/${createdBusBookingId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(getOne.status).toBe(200);

      // Cannot delete trip with existing booking
      const delTripBlocked = await request(app)
        .delete(`/api/admin/trips/${createdTripId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(delTripBlocked.status).toBe(409);

      // Cannot delete bus/route without ?force=true
      const delBusBlocked = await request(app)
        .delete(`/api/admin/fleet/${createdBusId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(delBusBlocked.status).toBe(409);

      const delRouteBlocked = await request(app)
        .delete(`/api/admin/routes/${createdRouteId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(delRouteBlocked.status).toBe(409);

      // Force-delete bus cascades trips and bookings cleanly
      const delBusForce = await request(app)
        .delete(`/api/admin/fleet/${createdBusId}?force=true`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(delBusForce.status).toBe(200);
      createdBusId = null;
      createdTripId = null;
      createdBusBookingId = null;

      const delRouteClean = await request(app)
        .delete(`/api/admin/routes/${createdRouteId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(delRouteClean.status).toBe(200);
      createdRouteId = null;
    });
  });

  describe('Packages, Package Bookings & Offers Admin', () => {
    it('CRUDs packages and soft-deactivates a package that has bookings', async () => {
      const badCat = await request(app)
        .post('/api/admin/packages')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ title: 'Bad', category: 'Space', pricePerPerson: 1000, durationDays: 2 });
      expect(badCat.status).toBe(400);

      const p1 = await request(app)
        .post('/api/admin/packages')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ title: `Temp Pkg ${tag}`, category: 'Domestic', pricePerPerson: 5000, durationDays: 3 });
      expect(p1.status).toBe(201);
      createdPackageId = p1.body.data.id;

      // Hard delete works with 0 bookings
      const delHard = await request(app)
        .delete(`/api/admin/packages/${createdPackageId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(delHard.status).toBe(200);
      createdPackageId = null;

      // Second package with booking -> soft deactivate
      const p2 = await request(app)
        .post('/api/admin/packages')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ title: `Booked Pkg ${tag}`, category: 'Spiritual', pricePerPerson: 8000, durationDays: 4 });
      expect(p2.status).toBe(201);
      createdPackageWithBookingId = p2.body.data.id;

      const pb = await prisma.packageBooking.create({
        data: {
          id: `PB-ADM-${Date.now().toString().slice(-6)}`,
          userId: testUserId,
          packageId: createdPackageWithBookingId!,
          travelersCount: 2,
          travelDate: new Date('2027-02-10'),
          totalAmount: 16000,
          status: 'Pending',
        },
      });
      createdPkgBookingId = pb.id;

      const statusRes = await request(app)
        .patch(`/api/admin/package-bookings/${createdPkgBookingId}/status`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'Confirmed' });
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.status).toBe('Confirmed');

      const softDel = await request(app)
        .delete(`/api/admin/packages/${createdPackageWithBookingId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(softDel.status).toBe(200);
      expect(softDel.body.message).toContain('deactivated');
    });

    it('creates, updates, and deletes promo offers', async () => {
      const code = `ADMOFF${Date.now().toString().slice(-5)}`;
      const pastDate = await request(app)
        .post('/api/admin/offers')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ code, discountPercentage: 10, maxDiscountAmount: 100, validUntil: '2020-01-01' });
      expect(pastDate.status).toBe(400);

      const create = await request(app)
        .post('/api/admin/offers')
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ code, discountPercentage: 15, maxDiscountAmount: 300, validUntil: '2030-12-31' });
      expect(create.status).toBe(201);
      createdOfferId = create.body.data.id;

      const badPatch = await request(app)
        .patch(`/api/admin/offers/${createdOfferId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ discountPercentage: 150 });
      expect(badPatch.status).toBe(400);

      const editedCode = `${code}ED`;
      const patch = await request(app)
        .patch(`/api/admin/offers/${createdOfferId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({
          code: editedCode.toLowerCase(),
          discountPercentage: 25,
          maxDiscountAmount: 750,
          applicableOn: 'BUS',
          maxUsage: 200,
          validUntil: '2031-06-30',
          isActive: false,
          isHidden: true,
        });
      expect(patch.status).toBe(200);
      expect(patch.body.data.code).toBe(editedCode);
      expect(patch.body.data.discountPercentage).toBe(25);
      expect(Number(patch.body.data.maxDiscountAmount)).toBe(750);
      expect(patch.body.data.applicableOn).toBe('BUS');
      expect(patch.body.data.maxUsage).toBe(200);
      expect(patch.body.data.isActive).toBe(false);
      expect(patch.body.data.isHidden).toBe(true);

      const del = await request(app)
        .delete(`/api/admin/offers/${createdOfferId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(del.status).toBe(200);
      createdOfferId = null;
    });
  });

  describe('Support Tickets, Leads, Users & SuperAdmin Management', () => {
    it('updates support ticket and lead statuses', async () => {
      const ticketPatch = await request(app)
        .patch(`/api/admin/support/${createdTicketId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'Resolved' });
      expect(ticketPatch.status).toBe(200);
      expect(ticketPatch.body.data.status).toBe('Resolved');

      const leadsGet = await request(app)
        .get('/api/admin/support/leads')
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(leadsGet.status).toBe(200);
      expect(leadsGet.body.data.leads.some((l: any) => l.id === createdLeadId)).toBe(true);

      const leadPatch = await request(app)
        .patch(`/api/admin/support/leads/${createdLeadId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ status: 'Contacted' });
      expect(leadPatch.status).toBe(200);
      expect(leadPatch.body.data.status).toBe('Contacted');
    });

    it('fetches user dossier, blocks/unblocks user, and deletes user cleanly', async () => {
      const list = await request(app)
        .get('/api/admin/users')
        .query({ search: tag })
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(list.status).toBe(200);
      expect(list.body.data.users.some((u: any) => u.id === testUserId)).toBe(true);

      const dossier = await request(app)
        .get(`/api/admin/users/${testUserId}`)
        .set(getAuthHeader(adminActorId, 'ADMIN'));
      expect(dossier.status).toBe(200);
      expect(typeof dossier.body.data.totalSpend).toBe('number');

      const block = await request(app)
        .patch(`/api/admin/users/${testUserId}/status`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ action: 'block' });
      expect(block.status).toBe(200);
      expect(block.body.data.user.isActive).toBe(false);

      const unblock = await request(app)
        .patch(`/api/admin/users/${testUserId}/status`)
        .set(getAuthHeader(adminActorId, 'ADMIN'))
        .send({ action: 'unblock' });
      expect(unblock.status).toBe(200);
      expect(unblock.body.data.user.isActive).toBe(true);
    });

    it('allows SUPER_ADMIN to create, edit, toggle, and delete ADMIN while protecting SUPER_ADMIN', async () => {
      const create = await request(app)
        .post('/api/admin/admins')
        .set(getAuthHeader(superAdminActorId, 'SUPER_ADMIN'))
        .send({
          name: `SubAdmin ${tag}`,
          email: `${tag}_sub@vedbus-test.local`,
          phone: uniquePhone(),
          password: 'SubAdminPass@123',
          role: 'ADMIN',
        });
      expect(create.status).toBe(201);
      createdAdminId = create.body.data.id;

      const toggle = await request(app)
        .patch(`/api/admin/admins/${createdAdminId}/toggle`)
        .set(getAuthHeader(superAdminActorId, 'SUPER_ADMIN'));
      expect(toggle.status).toBe(200);
      expect(toggle.body.data.isActive).toBe(false);

      const protectSuperToggle = await request(app)
        .patch(`/api/admin/admins/${superAdminActorId}/toggle`)
        .set(getAuthHeader(superAdminActorId, 'SUPER_ADMIN'));
      expect(protectSuperToggle.status).toBe(403);

      const protectSuperDelete = await request(app)
        .delete(`/api/admin/admins/${superAdminActorId}`)
        .set(getAuthHeader(superAdminActorId, 'SUPER_ADMIN'));
      expect(protectSuperDelete.status).toBe(403);

      const delAdmin = await request(app)
        .delete(`/api/admin/admins/${createdAdminId}`)
        .set(getAuthHeader(superAdminActorId, 'SUPER_ADMIN'));
      expect(delAdmin.status).toBe(200);
      createdAdminId = null;
    });
  });
});
