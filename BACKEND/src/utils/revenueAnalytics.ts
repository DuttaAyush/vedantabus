import { prisma } from '../prisma';

export interface DailyRevenueEntry {
  bus: number;
  packages: number;
  total: number;
}

export async function getConfirmedRevenueStats(fromDate: Date) {
  const [busBookings, packageBookings] = await Promise.all([
    prisma.busBooking.findMany({
      where: { status: 'Confirmed', bookingDate: { gte: fromDate } },
      select: { bookingDate: true, totalAmount: true },
      orderBy: { bookingDate: 'asc' },
    }),
    prisma.packageBooking.findMany({
      where: { status: 'Confirmed', travelDate: { gte: fromDate } },
      select: { travelDate: true, totalAmount: true },
      orderBy: { travelDate: 'asc' },
    }),
  ]);

  const dailyMap: Record<string, DailyRevenueEntry> = {};
  let totalBus = 0;
  let totalPackages = 0;

  for (const b of busBookings) {
    const amount = Number(b.totalAmount);
    totalBus += amount;
    const day = b.bookingDate.toISOString().split('T')[0];
    if (!dailyMap[day]) dailyMap[day] = { bus: 0, packages: 0, total: 0 };
    dailyMap[day].bus += amount;
    dailyMap[day].total += amount;
  }

  for (const p of packageBookings) {
    const amount = Number(p.totalAmount);
    totalPackages += amount;
    const day = p.travelDate.toISOString().split('T')[0];
    if (!dailyMap[day]) dailyMap[day] = { bus: 0, packages: 0, total: 0 };
    dailyMap[day].packages += amount;
    dailyMap[day].total += amount;
  }

  return {
    totalBus,
    totalPackages,
    total: totalBus + totalPackages,
    dailyMap,
  };
}
