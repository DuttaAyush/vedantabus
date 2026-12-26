import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { sendError } from '../utils/response';
import { getCatalogCache, setCatalogCache } from '../utils/catalogCache';
import { resolvePublicImageUrl } from '../utils/imageProcessor';

const router = Router();

// ── GET /api/homepage & /api/homepage/data ────────────────────────
// Public — aggregated live database data for the landing page
router.get(['/', '/data'], async (req: Request, res: Response) => {
  try {
    const cacheKey = 'homepage:data';
    const cached = getCatalogCache<any>(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      return res.status(200).json(cached);
    }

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
        ...(it.image ? { image: resolvePublicImageUrl(req, it.image) } : {}),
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

    const payload = {
      success: true,
      data: responseData,
      ...responseData,
    };
    setCatalogCache(cacheKey, payload, 60_000);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.status(200).json(payload);
  } catch (err) {
    console.error('[homepage GET]', err);
    return sendError(res, 'Failed to fetch homepage data.', 500);
  }
});

export default router;
