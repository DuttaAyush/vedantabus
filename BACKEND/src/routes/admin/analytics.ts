import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendRouteError } from '../../utils/response';
import { getConfirmedRevenueStats } from '../../utils/revenueAnalytics';

const router = Router();

const ANALYTICS_CACHE_TTL_MS = 15 * 60 * 1000;
const ANALYTICS_JITTER_MAX_SECONDS = 120;
const analyticsCache = new Map<string, { payload: any; cachedAt: number; expiresAt: number }>();

function getJitteredExpiry(now: number): number {
  const jitterMs = Math.floor(Math.random() * (ANALYTICS_JITTER_MAX_SECONDS + 1)) * 1000;
  return now + ANALYTICS_CACHE_TTL_MS + jitterMs;
}

function resolveDaysFrom(daysParam: unknown): { isAll: boolean; days: number; from: Date } {
  const raw = String(daysParam || '30').toLowerCase();
  if (raw === 'all' || raw === 'lifetime' || raw === '0') {
    return { isAll: true, days: 0, from: new Date(0) };
  }
  const parsed = Math.min(365, Math.max(1, parseInt(raw, 10) || 30));
  const from = new Date();
  if (parsed === 1) {
    from.setHours(0, 0, 0, 0);
  } else {
    from.setDate(from.getDate() - parsed);
  }
  return { isAll: false, days: parsed, from };
}

// ── GET /api/admin/analytics/revenue ─────────────────────────────
router.get('/revenue', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const { isAll, days, from } = resolveDaysFrom(req.query.days);
    const cacheKey = `revenue:${isAll ? 'all' : days}`;

    if (!forceRefresh) {
      const cached = analyticsCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return sendSuccess(res, cached.payload);
      }
    }

    const stats = await getConfirmedRevenueStats(from);

    const chart = Object.entries(stats.dailyMap)
      .map(([date, values]) => ({ date, ...values }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const payload = {
      summary: { totalBus: stats.totalBus, totalPackages: stats.totalPackages, total: stats.total },
      chart,
    };
    const nowMs = Date.now();
    analyticsCache.set(cacheKey, { payload, cachedAt: nowMs, expiresAt: getJitteredExpiry(nowMs) });

    return sendSuccess(res, payload);
  } catch (err) {
    console.error('[admin/analytics/revenue]', err);
    return sendRouteError(res, err, 'Failed to fetch revenue analytics.', 500);
  }
});

// ── GET /api/admin/analytics/bookings ────────────────────────────
router.get('/bookings', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const { isAll, days, from } = resolveDaysFrom(req.query.days);
    const cacheKey = `bookings:${isAll ? 'all' : days}`;

    if (!forceRefresh) {
      const cached = analyticsCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return sendSuccess(res, cached.payload);
      }
    }

    const busWhere = isAll ? {} : { bookingDate: { gte: from } };
    const pkgWhere = isAll ? {} : { travelDate: { gte: from } };

    const [busRows, pkgRows, statusBreakdown] = await Promise.all([
      prisma.busBooking.findMany({
        where: busWhere,
        select: { bookingDate: true },
        orderBy: { bookingDate: 'asc' },
      }),
      prisma.packageBooking.findMany({
        where: pkgWhere,
        select: { travelDate: true },
        orderBy: { travelDate: 'asc' },
      }),
      prisma.busBooking.groupBy({
        by: ['status'],
        _count: { status: true },
      }),
    ]);

    const dailyMap: Record<string, { bus: number; pkg: number }> = {};
    for (const b of busRows) {
      const key = b.bookingDate.toISOString().split('T')[0];
      if (!dailyMap[key]) dailyMap[key] = { bus: 0, pkg: 0 };
      dailyMap[key].bus += 1;
    }
    for (const p of pkgRows) {
      const key = p.travelDate.toISOString().split('T')[0];
      if (!dailyMap[key]) dailyMap[key] = { bus: 0, pkg: 0 };
      dailyMap[key].pkg += 1;
    }

    const chart = Object.entries(dailyMap)
      .map(([date, counts]) => ({ date, bus: counts.bus, pkg: counts.pkg }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const payload = {
      period: isAll ? 'lifetime' : `last ${days} days`,
      busBookings: busRows.length,
      packageBookings: pkgRows.length,
      total: busRows.length + pkgRows.length,
      statusBreakdown: statusBreakdown.map((s) => ({ status: s.status, count: s._count.status })),
      chart,
    };
    const nowMs = Date.now();
    analyticsCache.set(cacheKey, { payload, cachedAt: nowMs, expiresAt: getJitteredExpiry(nowMs) });

    return sendSuccess(res, payload);
  } catch (err) {
    console.error('[admin/analytics/bookings]', err);
    return sendRouteError(res, err, 'Failed to fetch booking analytics.', 500);
  }
});

// ── GET /api/admin/analytics/routes ──────────────────────────────
// Most popular routes by booking count and revenue
router.get('/routes', async (_req: Request, res: Response) => {
  try {
    const routeBookings = await prisma.busBooking.findMany({
      where: { status: 'Confirmed' },
      select: {
        totalAmount: true,
        trip: {
          select: {
            route: { select: { id: true, originCity: true, destinationCity: true } },
          },
        },
      },
    });

    const routeMap: Record<string, { name: string; bookings: number; revenue: number }> = {};
    for (const b of routeBookings) {
      const r = b.trip?.route;
      if (!r) continue;
      const key = r.id;
      if (!routeMap[key]) {
        routeMap[key] = { name: `${r.originCity} → ${r.destinationCity}`, bookings: 0, revenue: 0 };
      }
      routeMap[key].bookings += 1;
      routeMap[key].revenue  += Number(b.totalAmount);
    }

    const routes = Object.entries(routeMap)
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.bookings - a.bookings)
      .slice(0, 10);

    return sendSuccess(res, routes);
  } catch (err) {
    console.error('[admin/analytics/routes]', err);
    return sendRouteError(res, err, 'Failed to fetch route analytics.', 500);
  }
});

// ── GET /api/admin/analytics/packages ────────────────────────────
// Most popular packages by booking count and revenue
router.get('/packages', async (_req: Request, res: Response) => {
  try {
    const pkgBookings = await prisma.packageBooking.findMany({
      where: { status: 'Confirmed' },
      select: {
        totalAmount: true,
        package: { select: { id: true, title: true } },
      },
    });

    const pkgMap: Record<string, { name: string; bookings: number; revenue: number }> = {};
    for (const pb of pkgBookings) {
      const p = pb.package;
      if (!p) continue;
      if (!pkgMap[p.id]) {
        pkgMap[p.id] = { name: p.title, bookings: 0, revenue: 0 };
      }
      pkgMap[p.id].bookings += 1;
      pkgMap[p.id].revenue += Number(pb.totalAmount);
    }

    const packages = Object.entries(pkgMap)
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.bookings - a.bookings)
      .slice(0, 10);

    return sendSuccess(res, packages);
  } catch (err) {
    console.error('[admin/analytics/packages]', err);
    return sendRouteError(res, err, 'Failed to fetch package analytics.', 500);
  }
});

export default router;
