import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { sendError } from '../utils/response';

const router = Router();

// ── GET /api/homepage & /api/homepage/data ────────────────────────
// Public — aggregated live database data for the landing page
router.get(['/', '/data'], async (_req: Request, res: Response) => {
  try {
    const [offers, popularRoutes, featuredPackages] = await Promise.all([
      prisma.offer.findMany({
        where: { isActive: true, isHidden: false, validUntil: { gte: new Date() } },
        take: 3,
        orderBy: { validUntil: 'asc' },
      }),
      prisma.route.findMany({
        take: 6,
        include: { _count: { select: { trips: true } } },
        orderBy: { trips: { _count: 'desc' } },
      }),
      prisma.tourPackage.findMany({
        where: { isActive: true },
        take: 6,
        orderBy: { pricePerPerson: 'asc' },
      }),
    ]);

    const shapedRoutes = popularRoutes.map((r) => ({
      id: r.id,
      from: r.originCity,
      to: r.destinationCity,
      distanceKm: r.distanceKm,
      totalTrips: r._count?.trips || 0,
    }));

    const shapedPackages = featuredPackages.map((p) => {
      const it: any = typeof p.itinerary === 'object' && p.itinerary ? p.itinerary : {};
      return {
        ...it,
        id: p.id,
        title: p.title,
        category: p.category,
        durationDays: p.durationDays,
        pricePerPerson: Number(p.pricePerPerson),
        price: `₹${Number(p.pricePerPerson).toLocaleString('en-IN')}`,
      };
    });

    const responseData = {
      offers,
      popularRoutes: shapedRoutes,
      featuredPackages: shapedPackages,
    };

    return res.status(200).json({
      success: true,
      data: responseData,
      ...responseData,
    });
  } catch (err) {
    console.error('[homepage GET]', err);
    return sendError(res, 'Failed to fetch homepage data.', 500);
  }
});

export default router;
