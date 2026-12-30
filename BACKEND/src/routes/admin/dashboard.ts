import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError, sendRouteError, isDbPoolExhaustedError } from '../../utils/response';
import { getConfirmedRevenueStats } from '../../utils/revenueAnalytics';

const router = Router();

// 15-minute lazy cache + 0–120s per-second jitter (bypassed via ?refresh=1)
const DASHBOARD_CACHE_TTL_MS = 15 * 60 * 1000;
const DASHBOARD_JITTER_MAX_SECONDS = 120;
const statsCache = new Map<string, { payload: any; cachedAt: number; expiresAt: number }>();

const NOTIF_CACHE_TTL_MS = 45 * 1000;
let notifCache: { items: any[]; cachedAt: number; expiresAt: number } | null = null;
let notifInFlight: Promise<any[]> | null = null;

function getJitteredExpiry(now: number): number {
  const jitterMs = Math.floor(Math.random() * (DASHBOARD_JITTER_MAX_SECONDS + 1)) * 1000;
  return now + DASHBOARD_CACHE_TTL_MS + jitterMs;
}

function resolveDateRange(query: Request['query']) {
  const range = String(query.range || 'lifetime').toLowerCase();
  const now = new Date();
  let start: Date | null = null;
  let end: Date | null = null;

  if (range === '1d' || range === 'today') {
    start = new Date(now);
    start.setHours(0, 0, 0, 0);
  } else if (range === '7d') {
    start = new Date(now);
    start.setDate(start.getDate() - 7);
  } else if (range === '30d') {
    start = new Date(now);
    start.setDate(start.getDate() - 30);
  } else if (range === '90d') {
    start = new Date(now);
    start.setDate(start.getDate() - 90);
  } else if (range === 'custom') {
    if (query.from) {
      const f = new Date(String(query.from));
      if (!isNaN(f.getTime())) start = f;
    }
    if (query.to) {
      const t = new Date(String(query.to));
      if (!isNaN(t.getTime())) {
        t.setHours(23, 59, 59, 999);
        end = t;
      }
    }
  }

  const key =
    range === 'custom'
      ? `custom:${start?.toISOString().slice(0, 10) || ''}:${end?.toISOString().slice(0, 10) || ''}`
      : range;

  return { range, start, end, key };
}

// ── GET /api/admin/dashboard & /api/admin/dashboard/stats ─────────
router.get(['/', '/stats'], async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const { start, end, key } = resolveDateRange(req.query);

    if (!forceRefresh) {
      const cached = statsCache.get(key);
      if (cached && Date.now() < cached.expiresAt) {
        return sendSuccess(res, {
          ...cached.payload,
          cachedAt: new Date(cached.cachedAt).toISOString(),
        });
      }
    }

    const now = new Date();
    const day30 = new Date(now);
    day30.setDate(day30.getDate() - 30);
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const dateFilter =
      start || end
        ? {
            ...(start ? { gte: start } : {}),
            ...(end ? { lte: end } : {}),
          }
        : undefined;

    const busDateWhere = dateFilter ? { bookingDate: dateFilter } : {};
    const pkgDateWhere = dateFilter ? { travelDate: dateFilter } : {};
    const userDateWhere = dateFilter ? { role: 'USER' as const, createdAt: dateFilter } : { role: 'USER' as const };
    const tripDateWhere = dateFilter
      ? { status: { in: ['Scheduled', 'On_Time'] as any }, departureDatetime: dateFilter }
      : { status: { in: ['Scheduled', 'On_Time'] as any } };

    // Run dashboard queries in small batches (2-3 at a time) to avoid DB connection spikes
    const [totalUsers, activeTrips, openLeadsCount] = await Promise.all([
      prisma.user.count({ where: userDateWhere }),
      prisma.trip.count({ where: tripDateWhere }),
      prisma.contactInquiry.count({ where: { status: { notIn: ['Resolved', 'Closed'] } } }),
    ]);

    const [busRevAgg, pkgRevAgg, next24hDeparturesCount] = await Promise.all([
      prisma.busBooking.aggregate({
        _sum: { totalAmount: true },
        where: { status: 'Confirmed', ...busDateWhere },
      }),
      prisma.packageBooking.aggregate({
        _sum: { totalAmount: true },
        where: { status: 'Confirmed', ...pkgDateWhere },
      }),
      prisma.trip.count({
        where: {
          status: { in: ['Scheduled', 'On_Time'] },
          departureDatetime: { gte: now, lte: next24h },
        },
      }),
    ]);

    const [busStatusGroups, pkgStatusGroups] = await Promise.all([
      prisma.busBooking.groupBy({
        by: ['status'],
        where: busDateWhere,
        _count: { status: true },
      }),
      prisma.packageBooking.groupBy({
        by: ['status'],
        where: pkgDateWhere,
        _count: { status: true },
      }),
    ]);

    const [busFailedToday, pkgFailedToday, revenue30Stats] = await Promise.all([
      prisma.busBooking.count({ where: { status: 'Cancelled', bookingDate: { gte: todayStart } } }),
      prisma.packageBooking.count({ where: { status: 'Cancelled', travelDate: { gte: todayStart } } }),
      getConfirmedRevenueStats(day30),
    ]);

    const [recentBusBookings, recentPackageBookings] = await Promise.all([
      prisma.busBooking.findMany({
        take: 10,
        orderBy: { bookingDate: 'desc' },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          trip: { include: { route: true, bus: true } },
        },
      }),
      prisma.packageBooking.findMany({
        take: 10,
        orderBy: { travelDate: 'desc' },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          package: true,
        },
      }),
    ]);

    const busCountByStatus: Record<string, number> = {};
    for (const g of busStatusGroups) busCountByStatus[g.status] = g._count.status;
    const pkgCountByStatus: Record<string, number> = {};
    for (const g of pkgStatusGroups) pkgCountByStatus[g.status] = g._count.status;

    const totalBusBookings = Object.values(busCountByStatus).reduce((s, n) => s + n, 0);
    const totalPackageBookings = Object.values(pkgCountByStatus).reduce((s, n) => s + n, 0);
    const busConfirmedCount = busCountByStatus['Confirmed'] || 0;
    const pkgConfirmedCount = pkgCountByStatus['Confirmed'] || 0;
    const busFailedCount = busCountByStatus['Cancelled'] || 0;
    const pkgFailedCount = pkgCountByStatus['Cancelled'] || 0;
    const busRefundedCount = busCountByStatus['Refunded'] || 0;
    const pkgRefundedCount = pkgCountByStatus['Refunded'] || 0;

    const revenueResult = [busRevAgg, pkgRevAgg];

    const busRevenue     = Number(revenueResult[0]._sum.totalAmount || 0);
    const packageRevenue = Number(revenueResult[1]._sum.totalAmount || 0);
    const totalRevenue   = busRevenue + packageRevenue;
    const revenueChart   = Object.entries(revenue30Stats.dailyMap)
      .map(([date, values]) => ({ date, amount: values.total }))
      .sort((a, b) => a.date.localeCompare(b.date));

    // Format bus bookings
    const formattedBus = (recentBusBookings || []).map((b) => ({
      id: b.id,
      type: 'Bus',
      customer: b.user?.name || 'Passenger',
      email: b.user?.email || '',
      phone: b.user?.phone || '',
      route: b.trip?.route ? `${b.trip.route.originCity} → ${b.trip.route.destinationCity}` : 'Intercity Route',
      via: b.trip?.route?.waypoints && b.trip.route.waypoints.length > 0 ? b.trip.route.waypoints.join(', ') : 'Direct Express',
      date: b.trip?.departureDatetime ? b.trip.departureDatetime.toISOString() : (b.bookingDate ? b.bookingDate.toISOString() : new Date().toISOString()),
      rawDate: b.bookingDate || new Date(),
      amount: Number(b.totalAmount || 0),
      status: b.status,
      seats: b.seatNumbers || [],
    }));

    // Format package bookings
    const formattedPkg = (recentPackageBookings || []).map((p) => ({
      id: p.id,
      type: 'Package',
      customer: p.user?.name || 'Traveler',
      email: p.user?.email || '',
      phone: p.user?.phone || '',
      route: p.package?.title || 'Tour Package',
      via: p.package?.category || 'Holiday',
      date: p.travelDate ? p.travelDate.toISOString() : new Date().toISOString(),
      rawDate: p.travelDate || new Date(),
      amount: Number(p.totalAmount || 0),
      status: p.status,
      seats: [`${p.travelersCount || 1} Travelers`],
    }));

    // Combine and sort by date descending
    const combinedRecentBookings = [...formattedBus, ...formattedPkg]
      .sort((a, b) => new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime())
      .slice(0, 10);

    const payload = {
      stats: {
        totalUsers,
        totalBookings: totalBusBookings + totalPackageBookings,
        busBookings: totalBusBookings,
        packageBookings: totalPackageBookings,
        activeTrips,
        totalRevenue,
        busRevenue,
        packageRevenue,
        confirmedBookings: busConfirmedCount + pkgConfirmedCount,
      },
      funnel: {
        confirmed: busConfirmedCount + pkgConfirmedCount,
        failed: busFailedCount + pkgFailedCount,
        refunded: busRefundedCount + pkgRefundedCount,
        failedToday: busFailedToday + pkgFailedToday,
      },
      openLeadsCount,
      next24hDeparturesCount,
      revenueChart,
      recentBookings: combinedRecentBookings,
    };

    const cachedAt = Date.now();
    statsCache.set(key, { payload, cachedAt, expiresAt: getJitteredExpiry(cachedAt) });

    return sendSuccess(res, {
      ...payload,
      cachedAt: new Date(cachedAt).toISOString(),
    });
  } catch (err: any) {
    console.error('[admin/dashboard] Database query failed:', err.message);
    return sendRouteError(res, err, 'Failed to fetch dashboard stats.', 500);
  }
});

// ── GET /api/admin/dashboard/notifications ────────────────────────
// Returns the latest N (default 3, max 20) recent activity items across bookings & leads
router.get('/notifications', async (req: Request, res: Response) => {
  const limit = Math.min(20, Math.max(1, parseInt(String(req.query.limit || '3'), 10) || 3));
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

  if (!forceRefresh && notifCache && Date.now() < notifCache.expiresAt) {
    return sendSuccess(res, notifCache.items.slice(0, limit));
  }

  try {
    if (!notifInFlight) {
      notifInFlight = (async () => {
        const perSource = 10;
        // Run sequentially so notifications never consume more than 1 pooled DB connection at once
        const recentBus = await prisma.busBooking.findMany({
          take: perSource,
          orderBy: { bookingDate: 'desc' },
          include: {
            user: { select: { name: true } },
            trip: { include: { route: { select: { originCity: true, destinationCity: true } } } },
          },
        });
        const recentPkg = await prisma.packageBooking.findMany({
          take: perSource,
          orderBy: { travelDate: 'desc' },
          include: {
            user: { select: { name: true } },
            package: { select: { title: true } },
          },
        });
        const recentLeads = await prisma.contactInquiry.findMany({
          take: perSource,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            service: true,
            source: true,
            status: true,
            createdAt: true,
          },
        });

        const built = [
          ...recentBus.map((b) => ({
            id: `bus-${b.id}`,
            kind: 'bus',
            status: b.status,
            amount: Number(b.totalAmount || 0),
            title: `Bus Booking ${b.status}`,
            desc: `#${b.id.slice(-8).toUpperCase()} • ${b.user?.name || 'Passenger'} • ${b.trip?.route?.originCity || 'Origin'} → ${b.trip?.route?.destinationCity || 'Destination'}`,
            createdAt: b.bookingDate.toISOString(),
            icon: 'confirmation_number',
            color: b.status === 'Confirmed' ? '#16A34A' : b.status === 'Cancelled' ? '#DC2626' : '#D97706',
            href: `/bookings?id=${encodeURIComponent(b.id)}`,
          })),
          ...recentPkg.map((pb) => ({
            id: `pkg-${pb.id}`,
            kind: 'package',
            status: pb.status,
            amount: Number(pb.totalAmount || 0),
            title: `Package Booking ${pb.status}`,
            desc: `${pb.package?.title || 'Holiday Package'} • ${pb.user?.name || 'Guest'}`,
            createdAt: pb.travelDate.toISOString(),
            icon: 'luggage',
            color: pb.status === 'Confirmed' ? '#16A34A' : pb.status === 'Cancelled' ? '#DC2626' : '#D97706',
            href: `/package-bookings?id=${encodeURIComponent(pb.id)}`,
          })),
          ...recentLeads.map((lead) => ({
            id: `lead-${lead.id}`,
            kind: 'lead',
            status: lead.status || 'New',
            amount: null,
            title: 'New Lead / Inquiry',
            desc: `${lead.service || lead.source || 'Contact Form'} by ${lead.name}`,
            createdAt: lead.createdAt.toISOString(),
            icon: 'support_agent',
            color: '#2563EB',
            href: '/support',
          })),
        ]
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 20);

        const now = Date.now();
        notifCache = { items: built, cachedAt: now, expiresAt: now + NOTIF_CACHE_TTL_MS };
        return built;
      })().finally(() => {
        notifInFlight = null;
      });
    }

    const items = await notifInFlight;
    return sendSuccess(res, items.slice(0, limit));
  } catch (err: any) {
    console.error('[admin/dashboard/notifications]', err?.message || err);
    if (isDbPoolExhaustedError(err) && notifCache) {
      res.set('X-Cache', 'stale');
      return sendSuccess(res, notifCache.items.slice(0, limit));
    }
    return sendRouteError(res, err, 'Failed to fetch notifications.', 500);
  }
});

export default router;
