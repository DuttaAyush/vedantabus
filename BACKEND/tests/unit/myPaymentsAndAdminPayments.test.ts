import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { generateAccessToken } from '../../src/middleware/auth';
import * as hdfc from '../../src/services/hdfcSmartGateway';

describe('Unit: Customer My Payments & Admin Payments Endpoints', () => {
  const origEnv = { ...process.env };
  const userToken = generateAccessToken('user_ayush', 'USER');
  const adminToken = generateAccessToken('admin_1', 'ADMIN');

  beforeEach(() => {
    process.env.HDFC_API_KEY = 'test_api_key';
    jest.spyOn(prisma.payment, 'findMany').mockResolvedValue([]);
    jest.spyOn(prisma.busBooking, 'findMany').mockResolvedValue([]);
    jest.spyOn(prisma.packageBooking, 'updateMany').mockResolvedValue({ count: 0 } as any);
  });

  afterEach(() => {
    process.env = { ...origEnv };
    jest.restoreAllMocks();
  });

  it('GET /api/users/my-payments requires authentication and returns Bus, Spiritual, Domestic, and International payments for the user', async () => {
    const unauth = await request(app).get('/api/users/my-payments');
    expect(unauth.status).toBe(401);

    const mockPayments = [
      {
        id: '41ab204c-c2bc-4bd8-9938-57f9c14a1ae3',
        bookingType: 'PACKAGE',
        busBookingId: null,
        packageBookingId: 'PB-359746417',
        merchantOrderId: 'VBP35974641782359894',
        providerOrderId: 'VBP35974641782359894',
        providerTransactionId: 'SG6996-VBP35974641782359894-1',
        amount: '110875',
        currency: 'INR',
        status: 'SUCCESS',
        paymentMethod: 'MASTERCARD',
        paidAt: new Date('2026-12-26T10:53:57.880Z'),
        createdAt: new Date('2026-12-26T10:52:39.895Z'),
        packageBooking: {
          id: 'PB-359746417',
          status: 'Confirmed',
          package: { id: 'pkg_sp', title: 'Shirdi Sai & Shani Shingnapur Express', category: 'Spiritual', durationDays: 3 },
        },
        busBooking: null,
        refunds: [],
      },
      {
        id: 'pay_dom_1',
        bookingType: 'PACKAGE',
        busBookingId: null,
        packageBookingId: 'PB-1002',
        merchantOrderId: 'VBP1002',
        providerOrderId: 'VBP1002',
        providerTransactionId: 'SG-DOM-1',
        amount: '24500',
        currency: 'INR',
        status: 'SUCCESS',
        paymentMethod: 'UPI',
        packageBooking: {
          id: 'PB-1002',
          status: 'Confirmed',
          package: { id: 'pkg_dom', title: 'Kerala Backwaters Escape', category: 'Domestic', durationDays: 5 },
        },
        busBooking: null,
        refunds: [],
      },
      {
        id: 'pay_intl_1',
        bookingType: 'PACKAGE',
        busBookingId: null,
        packageBookingId: 'PB-1003',
        merchantOrderId: 'VBP1003',
        providerOrderId: 'VBP1003',
        providerTransactionId: 'SG-INTL-1',
        amount: '89999',
        currency: 'INR',
        status: 'PENDING',
        paymentMethod: null,
        packageBooking: {
          id: 'PB-1003',
          status: 'Pending',
          package: { id: 'pkg_intl', title: 'Dubai Dunes Explorer', category: 'International', durationDays: 6 },
        },
        busBooking: null,
        refunds: [],
      },
      {
        id: 'pay_bus_1',
        bookingType: 'BUS',
        busBookingId: 'YB-1004',
        packageBookingId: null,
        merchantOrderId: 'VBB1004',
        providerOrderId: 'VBB1004',
        providerTransactionId: 'SG-BUS-1',
        amount: '1250',
        currency: 'INR',
        status: 'SUCCESS',
        paymentMethod: 'VISA',
        busBooking: {
          id: 'YB-1004',
          status: 'Confirmed',
          trip: { route: { originCity: 'Nagpur', destinationCity: 'Pune' } },
        },
        packageBooking: null,
        refunds: [],
      },
    ];

    const findManySpy = jest.spyOn(prisma.payment, 'findMany').mockImplementation((async (args: any) => {
      // First call is expireOverduePendingPayments()
      if (args?.where?.status?.in) return [];
      return mockPayments;
    }) as any);
    jest.spyOn(hdfc, 'getHdfcOrderStatus').mockResolvedValue({ status: 'PENDING_VBV' } as any);

    const res = await request(app)
      .get('/api/users/my-payments')
      .set('Authorization', `Bearer ${userToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.payments).toHaveLength(4);
    expect(res.body.data.payments.map((p: any) => p.packageBooking?.package?.category || p.bookingType)).toEqual([
      'Spiritual',
      'Domestic',
      'International',
      'BUS',
    ]);
    // Ensure ownership scoping + receipt detail selection was issued for user_ayush
    const customerQuery = findManySpy.mock.calls.find((call) => Array.isArray((call[0] as any)?.where?.OR));
    expect((customerQuery?.[0] as any)?.where?.OR).toEqual([
      { busBooking: { is: { userId: 'user_ayush' } } },
      { packageBooking: { is: { userId: 'user_ayush' } } },
    ]);
    expect((customerQuery?.[0] as any)?.select?.packageBooking?.select).toMatchObject({
      passengerDetails: true,
      fareBreakdown: true,
    });
    expect((customerQuery?.[0] as any)?.select?.busBooking?.select).toMatchObject({
      passengerDetails: true,
      fareBreakdown: true,
    });
  });

  it('GET /api/users/my-bookings includes payment createdAt/paidAt timestamps for chronological sorting', async () => {
    const busSpy = jest.spyOn(prisma.busBooking, 'findMany').mockResolvedValue([] as any);
    const pkgSpy = jest.spyOn(prisma.packageBooking, 'findMany').mockResolvedValue([] as any);

    const res = await request(app)
      .get('/api/users/my-bookings')
      .set('Authorization', `Bearer ${userToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const pkgCall = pkgSpy.mock.calls.find((c) => c[0]?.where?.userId === 'user_ayush');
    const busCall = busSpy.mock.calls.find((c) => c[0]?.where?.userId === 'user_ayush');
    expect((pkgCall?.[0] as any)?.include?.payments?.select).toMatchObject({ createdAt: true, paidAt: true });
    expect((busCall?.[0] as any)?.include?.payments?.select).toMatchObject({ createdAt: true, paidAt: true });
  });

  it('GET /api/admin/payments rejects non-admins and supports category, bookingType, status, and search filters', async () => {
    const forbidden = await request(app)
      .get('/api/admin/payments')
      .set('Authorization', `Bearer ${userToken}`);
    expect(forbidden.status).toBe(403);

    const findManySpy = jest.spyOn(prisma.payment, 'findMany').mockImplementation((async (args: any) => {
      if (args?.where?.status?.in) return [];
      return [
        {
          id: '41ab204c-c2bc-4bd8-9938-57f9c14a1ae3',
          bookingType: 'PACKAGE',
          packageBookingId: 'PB-359746417',
          merchantOrderId: 'VBP35974641782359894',
          status: 'SUCCESS',
          amount: '110875',
          packageBooking: {
            id: 'PB-359746417',
            user: { name: 'Ayush Dutta', email: 'ayushdutta230@gmail.com', phone: '9123456789' },
            package: { title: 'Shirdi Sai & Shani Shingnapur Express', category: 'Spiritual' },
          },
          busBooking: null,
          refunds: [],
        },
      ];
    }) as any);
    jest.spyOn(prisma.payment, 'count').mockResolvedValue(1);
    jest.spyOn(prisma.payment, 'groupBy').mockResolvedValue([
      { status: 'SUCCESS', _count: { _all: 1 }, _sum: { amount: 110875 } },
    ] as any);

    const res = await request(app)
      .get('/api/admin/payments?category=Spiritual&status=SUCCESS&search=ayushdutta230')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.payments).toHaveLength(1);
    expect(res.body.data.summary).toMatchObject({
      totalCount: 1,
      successCount: 1,
      successAmount: 110875,
    });
    const adminQuery = findManySpy.mock.calls.find((call) => Array.isArray((call[0] as any)?.where?.AND));
    expect((adminQuery?.[0] as any)?.where?.AND).toEqual(
      expect.arrayContaining([
        { status: 'SUCCESS' },
        { bookingType: 'PACKAGE', packageBooking: { is: { package: { is: { category: 'Spiritual' } } } } },
      ])
    );
  });
});
