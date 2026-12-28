import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError } from '../../utils/response';
import { getConfirmedRevenueStats } from '../../utils/revenueAnalytics';

const router = Router();

// ── GET /api/admin/analytics/revenue ─────────────────────────────
router.get('/revenue', async (req: Request, res: Response) => {
  try {
    const days = Math.min(90, parseInt(String(req.query.days || '30')));
    const from = new Date();
    from.setDate(from.getDate() - days);

    const stats = await getConfirmedRevenueStats(from);

    const chart = Object.entries(stats.dailyMap)
      .map(([date, values]) => ({ date, ...values }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return sendSuccess(res, {
      summary: { totalBus: stats.totalBus, totalPackages: stats.totalPackages, total: stats.total },
      chart,
    });
  } catch (err) {
    console.error('[admin/analytics/revenue]', err);
    return sendError(res, 'Failed to fetch revenue analytics.', 500);
  }
});

// ── GET /api/admin/analytics/bookings ────────────────────────────
router.get('/bookings', async (req: Request, res: Response) => {
  try {
    const days = Math.min(90, parseInt(String(req.query.days || '30')));
    const from = new Date();
    from.setDate(from.getDate() - days);

    const [busCounts, pkgCounts, statusBreakdown] = await Promise.all([
      prisma.busBooking.count({ where: { bookingDate: { gte: from } } }),
      prisma.packageBooking.count({ where: { travelDate: { gte: from } } }),
      prisma.busBooking.groupBy({
        by: ['status'],
        _count: { status: true },
      }),
    ]);

    return sendSuccess(res, {
      period: `last ${days} days`,
      busBookings:     busCounts,
      packageBookings: pkgCounts,
      total:           busCounts + pkgCounts,
      statusBreakdown: statusBreakdown.map((s) => ({ status: s.status, count: s._count.status })),
    });
  } catch (err) {
    console.error('[admin/analytics/bookings]', err);
    return sendError(res, 'Failed to fetch booking analytics.', 500);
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
    return sendError(res, 'Failed to fetch route analytics.', 500);
  }
});

export default router;
