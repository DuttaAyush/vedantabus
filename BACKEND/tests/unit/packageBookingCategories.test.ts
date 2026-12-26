import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { generateAccessToken } from '../../src/middleware/auth';

describe('Unit/Mocked Integration: Category Package Bookings & Real Trip Search', () => {
  const userToken = generateAccessToken('user_cat_1', 'USER');

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    {
      category: 'Domestic',
      slug: 'kerala-backwaters',
      pkgId: 'pkg-dom-1',
      title: 'Kerala Backwaters & Munnar Tea Trails',
      pricePerPerson: '58500.00',
      travelersCount: 2,
      expectedAmount: Math.round(58500 * 2 * 1.05),
    },
    {
      category: 'International',
      slug: 'europe-wonders',
      pkgId: 'pkg-intl-1',
      title: 'Grand Wonders of Europe: Swiss & Paris',
      pricePerPerson: '224999.00',
      travelersCount: 2,
      expectedAmount: Math.round(224999 * 2 * 1.05),
    },
    {
      category: 'Spiritual',
      slug: 'chardham',
      pkgId: 'pkg-spir-1',
      title: 'Char Dham Yatra & Haridwar Special',
      pricePerPerson: '74999.00',
      travelersCount: 2,
      expectedAmount: Math.round(74999 * 2 * 1.05),
    },
  ])(
    'creates a Pending $category package booking ($slug) from backend DB pricing',
    async ({ category, slug, pkgId, title, pricePerPerson, travelersCount, expectedAmount }) => {
      jest.spyOn(prisma.tourPackage, 'findFirst').mockResolvedValue({
        id: pkgId,
        title,
        category,
        pricePerPerson,
        durationDays: 5,
        itinerary: { id: slug, addons: [] },
        isActive: true,
      } as any);
      jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
        id: 'user_cat_1',
        email: 'cat@test.local',
      } as any);
      const createSpy = jest
        .spyOn(prisma.packageBooking, 'create')
        .mockImplementation(((args: any) => Promise.resolve({ ...args.data })) as any);

      const res = await request(app)
        .post('/api/packages/book')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          packageId: slug,
          travelersCount,
          travelDate: '2027-01-03',
          hotelTier: '3star',
          transportMode: 'coach',
          includeTaxes: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.booking.packageId).toBe(pkgId);
      expect(res.body.booking.status).toBe('Pending');
      expect(res.body.booking.totalAmount).toBe(expectedAmount);
      expect(createSpy).toHaveBeenCalledTimes(1);
    }
  );

  it('returns empty array (never synthetic fallback trips) when no routes/trips match', async () => {
    jest.spyOn(prisma.route, 'findMany').mockResolvedValue([]);
    jest.spyOn(prisma.trip, 'findMany').mockResolvedValue([]);

    const res = await request(app).get(
      '/api/buses/search?from=UnknownOrigin&to=UnknownDest&date=2027-01-03'
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});
