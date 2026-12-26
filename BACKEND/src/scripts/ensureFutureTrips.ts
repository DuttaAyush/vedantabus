import 'dotenv/config';
import { prisma } from '../prisma';
import { getIstDayBounds, getIstHoursMinutes, setIstTime } from '../utils/istDate';

/**
 * Ensures every active route/bus/time schedule from the current full template
 * exists for at least `daysAhead` IST days from today (default 15 days = >2 weeks),
 * without duplicating already-scheduled trips.
 */
export async function ensureFutureTrips(daysAhead = 15) {
  const now = new Date();
  const { startOfDay: refStart } = getIstDayBounds(now);
  const nextWeekEnd = getIstDayBounds(new Date(now.getTime() + 7 * 24 * 3600 * 1000)).endOfDay;

  const recentTrips = await prisma.trip.findMany({
    where: {
      status: { notIn: ['Cancelled', 'Completed'] },
      departureDatetime: { gte: refStart, lte: nextWeekEnd },
    },
    orderBy: { departureDatetime: 'asc' },
  });

  // Deduplicate unique (routeId, busId, depHourIST, depMinIST) schedule templates
  const templates = new Map<string, (typeof recentTrips)[number]>();
  for (const trip of recentTrips) {
    const { hours, minutes } = getIstHoursMinutes(trip.departureDatetime);
    const key = `${trip.routeId}|${trip.busId}|${hours}:${minutes}`;
    if (!templates.has(key)) {
      templates.set(key, trip);
    }
  }

  const endHorizon = getIstDayBounds(new Date(now.getTime() + daysAhead * 24 * 3600 * 1000)).endOfDay;
  const existingFuture = await prisma.trip.findMany({
    where: {
      departureDatetime: { gte: refStart, lte: endHorizon },
    },
    select: {
      routeId: true,
      busId: true,
      departureDatetime: true,
    },
  });

  const existingKeys = new Set<string>();
  for (const row of existingFuture) {
    const shifted = new Date(row.departureDatetime.getTime() + 5.5 * 3600 * 1000);
    const dayStr = shifted.toISOString().slice(0, 10);
    const h = shifted.getUTCHours();
    const m = shifted.getUTCMinutes();
    existingKeys.add(`${dayStr}|${row.routeId}|${row.busId}|${h}:${m}`);
  }

  const toCreate: Array<{
    busId: string;
    routeId: string;
    departureDatetime: Date;
    arrivalDatetime: Date;
    baseFare: any;
    status: 'Scheduled';
    seatPricingConfig?: any;
  }> = [];

  for (let offset = 0; offset <= daysAhead; offset++) {
    const targetDay = new Date(now.getTime() + offset * 24 * 3600 * 1000);
    const shiftedDay = new Date(targetDay.getTime() + 5.5 * 3600 * 1000);
    const dayStr = shiftedDay.toISOString().slice(0, 10);

    for (const tpl of templates.values()) {
      const { hours, minutes } = getIstHoursMinutes(tpl.departureDatetime);
      const dedupKey = `${dayStr}|${tpl.routeId}|${tpl.busId}|${hours}:${minutes}`;
      if (existingKeys.has(dedupKey)) continue;

      const depDt = setIstTime(targetDay, hours, minutes);
      const durationMs = tpl.arrivalDatetime.getTime() - tpl.departureDatetime.getTime();
      const arrDt = new Date(depDt.getTime() + (durationMs > 0 ? durationMs : 8 * 3600 * 1000));

      toCreate.push({
        busId: tpl.busId,
        routeId: tpl.routeId,
        departureDatetime: depDt,
        arrivalDatetime: arrDt,
        baseFare: tpl.baseFare,
        status: 'Scheduled',
        ...(tpl.seatPricingConfig ? { seatPricingConfig: tpl.seatPricingConfig } : {}),
      });
      existingKeys.add(dedupKey);
    }
  }

  if (toCreate.length > 0) {
    await prisma.trip.createMany({ data: toCreate });
  }

  return {
    templateCount: templates.size,
    createdCount: toCreate.length,
    daysAhead,
  };
}

if (require.main === module) {
  const days = Math.max(14, Number(process.argv[2]) || 15);
  ensureFutureTrips(days)
    .then((res) => {
      console.log(
        `[ensureFutureTrips] Templates=${res.templateCount}, Created=${res.createdCount} trips covering ${res.daysAhead} days ahead.`
      );
    })
    .catch((err) => {
      console.error('[ensureFutureTrips] Failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
