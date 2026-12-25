import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError } from '../../utils/response';
import { getConfirmedRevenueStats } from '../../utils/revenueAnalytics';

const router = Router();

// ── GET /api/admin/dashboard & /api/admin/dashboard/stats ─────────
router.get(['/', '/stats'], async (_req: Request, res: Response) => {
  try {
    const now     = new Date();
    const day30   = new Date(now);
    day30.setDate(day30.getDate() - 30);

    const [
      totalUsers,
      totalBusBookings,
      totalPackageBookings,
      activeTrips,
      revenueResult,
      recentBusBookings,
      recentPackageBookings,
      revenue30Stats,
    ] = await Promise.all([
      // Total registered users
      prisma.user.count({ where: { role: 'USER' } }),

      // Total bus bookings
      prisma.busBooking.count(),

      // Total package bookings
      prisma.packageBooking.count(),

      // Currently active trips (not cancelled/completed)
      prisma.trip.count({ where: { status: { in: ['Scheduled', 'On_Time'] } } }),

      // Total confirmed revenue (bus + package combined)
      Promise.all([
        prisma.busBooking.aggregate({
          _sum: { totalAmount: true },
          where: { status: { in: ['Confirmed'] } },
        }),
        prisma.packageBooking.aggregate({
          _sum: { totalAmount: true },
          where: { status: { in: ['Confirmed'] } },
        }),
      ]),

      // Last 10 bus bookings for recent activity table
      prisma.busBooking.findMany({
        take: 10,
        orderBy: { bookingDate: 'desc' },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          trip: { include: { route: true, bus: true } },
        },
      }),

      // Last 10 package bookings for recent activity table
      prisma.packageBooking.findMany({
        take: 10,
        orderBy: { travelDate: 'desc' },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          package: true,
        },
      }),

      // Last 30 days confirmed revenue (shared helper)
      getConfirmedRevenueStats(day30),
    ]);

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

    return sendSuccess(res, {
      stats: {
        totalUsers,
        totalBookings:  totalBusBookings + totalPackageBookings,
        busBookings:    totalBusBookings,
        packageBookings: totalPackageBookings,
        activeTrips,
        totalRevenue,
        busRevenue,
        packageRevenue,
      },
      revenueChart,
      recentBookings: combinedRecentBookings,
    });
  } catch (err: any) {
    console.error('[admin/dashboard] Database query failed:', err.message);
    return sendError(res, 'Failed to fetch dashboard stats.', 500);
  }
});

export default router;
