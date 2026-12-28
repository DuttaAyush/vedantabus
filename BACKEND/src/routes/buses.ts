import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { sendError } from '../utils/response';
import { getCatalogCache, setCatalogCache } from '../utils/catalogCache';
import {
  formatIstTime,
  getIstDayBounds,
  getIstHoursMinutes,
  parseFlexibleDate,
} from '../utils/istDate';

const router = Router();

// ── GET /api/buses ────────────────────────────────────────────────
// Public — all active buses in the fleet
router.get('/', async (_req: Request, res: Response) => {
  try {
    const cacheKey = 'buses:active';
    const cached = getCatalogCache<any[]>(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      return res.status(200).json(cached);
    }

    const buses = await prisma.bus.findMany({
      where: { status: 'Active' },
      orderBy: { plateNumber: 'asc' },
    });

    setCatalogCache(cacheKey, buses, 60_000);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.status(200).json(buses);
  } catch (err) {
    console.error('[buses GET]', err);
    return sendError(res, 'Failed to fetch buses.', 500);
  }
});

// ── GET /api/buses/gallery ─────────────────────────────────────────
// Public — aggregated photos and gallery items from active fleet
router.get('/gallery', async (_req: Request, res: Response) => {
  try {
    const cacheKey = 'buses:gallery';
    const cached = getCatalogCache<any>(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      return res.status(200).json(cached);
    }

    const buses = await prisma.bus.findMany({
      where: { status: 'Active' },
      select: {
        id: true,
        plateNumber: true,
        type: true,
        busStyle: true,
        totalSeats: true,
        amenities: true,
        images: true,
      },
    });

    const galleryItems: any[] = [];
    buses.forEach((b) => {
      if (Array.isArray(b.images) && b.images.length > 0) {
        b.images.forEach((img: any, idx: number) => {
          const url = typeof img === 'string' ? img : img?.url;
          if (url) {
            galleryItems.push({
              id: `${b.id}-${idx}`,
              busId: b.id,
              busPlate: b.plateNumber,
              busType: b.type,
              title: (typeof img === 'object' && img.caption) ? img.caption : `${b.type} (${b.plateNumber})`,
              category: (typeof img === 'object' && img.category) ? img.category : (b.busStyle || 'sleeper'),
              categoryName: (typeof img === 'object' && img.categoryName) ? img.categoryName : 'Fleet Gallery',
              image: url,
              description: (typeof img === 'object' && img.description) ? img.description : `Official luxury coach of VedantaBus fleet. Registration ${b.plateNumber}.`,
              badge: (typeof img === 'object' && img.badge) ? img.badge : (b.busStyle === 'sleeper' ? '36-Berth Sleeper' : 'Executive Coach'),
              isPrimary: typeof img === 'object' ? !!img.isPrimary : idx === 0,
            });
          }
        });
      }
    });

    const galleryPayload = {
      success: true,
      totalFleetBuses: buses.length,
      count: galleryItems.length,
      items: galleryItems,
    };
    setCatalogCache(cacheKey, galleryPayload, 60_000);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.status(200).json(galleryPayload);
  } catch (err) {
    console.error('[buses/gallery GET]', err);
    return sendError(res, 'Failed to fetch fleet gallery.', 500);
  }
});

// ── GET /api/buses/cities ─────────────────────────────────────────
// Public — distinct operational origin/destination cities from live Route table
router.get('/cities', async (_req: Request, res: Response) => {
  try {
    const routes = await prisma.route.findMany({
      select: { originCity: true, destinationCity: true },
      orderBy: { originCity: 'asc' },
    });

    const cityMap = new Map<string, { city: string; connectsTo: Set<string> }>();
    const ensureCity = (name: string) => {
      const clean = String(name || '').trim();
      if (!clean) return null;
      const key = clean.toLowerCase();
      if (!cityMap.has(key)) {
        cityMap.set(key, { city: clean, connectsTo: new Set<string>() });
      }
      return cityMap.get(key)!;
    };

    for (const r of routes) {
      const origin = ensureCity(r.originCity);
      const dest = ensureCity(r.destinationCity);
      if (origin && dest) {
        origin.connectsTo.add(dest.city);
      }
    }

    const cities = Array.from(cityMap.values())
      .map((entry) => ({
        city: entry.city,
        connectsTo: Array.from(entry.connectsTo).sort((a, b) => a.localeCompare(b)),
        popular: true,
      }))
      .sort((a, b) => a.city.localeCompare(b.city));

    res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    return res.status(200).json({ success: true, cities });
  } catch (err) {
    console.error('[buses/cities GET]', err);
    return sendError(res, 'Failed to fetch operational cities.', 500);
  }
});

async function getBookedSeatCountMap(tripIds: string[]): Promise<Map<string, number>> {
  const bookedSeatCountMap = new Map<string, number>();
  if (tripIds.length === 0) return bookedSeatCountMap;
  const bookingCounts = await prisma.busBooking.findMany({
    where: {
      tripId: { in: tripIds },
      OR: [
        { status: 'Confirmed' },
        { status: 'Pending', paymentExpiresAt: { gt: new Date() } },
      ],
    },
    select: { tripId: true, seatNumbers: true },
  });
  for (const b of bookingCounts) {
    if (!b.tripId) continue;
    bookedSeatCountMap.set(b.tripId, (bookedSeatCountMap.get(b.tripId) || 0) + (b.seatNumbers?.length || 1));
  }
  return bookedSeatCountMap;
}

// ── GET /api/buses/search & /api/buses/routes ─────────────────────
// Public — search trips with filters
router.get(['/search', '/routes'], async (req: Request, res: Response) => {
  try {
    const { from, to, date, category, timeSlots } = req.query;

    const targetDate = parseFlexibleDate(date) || new Date();
    const { startOfDay, endOfDay } = getIstDayBounds(targetDate);

    if (!from || !to) {
      const allTrips = await prisma.trip.findMany({
        where: {
          status: { notIn: ['Cancelled', 'Completed'] },
          departureDatetime: { gte: startOfDay, lte: endOfDay },
        },
        include: { bus: true, route: true },
        take: 10,
      });

      if (allTrips.length > 0) {
        const bookedSeatCountMap = await getBookedSeatCountMap(allTrips.map((t) => t.id));
        const formatted = allTrips.map(t => mapTripToOutput(t, bookedSeatCountMap.get(t.id) || 0));
        return res.status(200).json(formatted);
      }
      return res.status(200).json([]);
    }

    const qFrom = String(from).trim();
    const qTo = String(to).trim();

    const matchingRoutes = await prisma.route.findMany({
      where: {
        AND: [
          { originCity: { contains: qFrom, mode: 'insensitive' } },
          { destinationCity: { contains: qTo, mode: 'insensitive' } },
        ],
      },
      include: {
        trips: {
          where: {
            status: { notIn: ['Cancelled', 'Completed'] },
            departureDatetime: { gte: startOfDay, lte: endOfDay },
          },
          include: { bus: true, route: true },
        },
      },
    });

    const tripsToReturn: any[] = matchingRoutes.flatMap(r => r.trips || []);
    const bookedSeatCountMap = await getBookedSeatCountMap(tripsToReturn.map((t: any) => t.id));

    let results: any[] = tripsToReturn.map((t: any) => mapTripToOutput(t, bookedSeatCountMap.get(t.id) || 0));

    // Filter by category
    if (category && category !== 'all') {
      results = results.filter(r => r.category === String(category));
    }

    // Filter by timeSlots
    if (timeSlots && typeof timeSlots === 'string' && timeSlots.length > 0) {
      const slots = timeSlots.split(',');
      results = results.filter(r => slots.includes(r.timeSlot));
    }

    // If no direct matches, return up to 2 trips starting from A and 2 trips ending at B
    if (results.length === 0) {
      const [fromTrips, toTrips] = await Promise.all([
        prisma.trip.findMany({
          where: {
            status: { notIn: ['Cancelled', 'Completed'] },
            departureDatetime: { gte: startOfDay, lte: endOfDay },
            route: { originCity: { contains: qFrom, mode: 'insensitive' } },
          },
          include: { bus: true, route: true },
          orderBy: { departureDatetime: 'asc' },
          take: 2,
        }),
        prisma.trip.findMany({
          where: {
            status: { notIn: ['Cancelled', 'Completed'] },
            departureDatetime: { gte: startOfDay, lte: endOfDay },
            route: { destinationCity: { contains: qTo, mode: 'insensitive' } },
          },
          include: { bus: true, route: true },
          orderBy: { departureDatetime: 'asc' },
          take: 2,
        }),
      ]);

      const combinedMap = new Map<string, { trip: any; reason: string }>();
      for (const t of fromTrips) {
        combinedMap.set(t.id, { trip: t, reason: `Starting from ${t.route?.originCity || qFrom}` });
      }
      for (const t of toTrips) {
        if (!combinedMap.has(t.id)) {
          combinedMap.set(t.id, { trip: t, reason: `Arriving at ${t.route?.destinationCity || qTo}` });
        }
      }

      if (combinedMap.size > 0) {
        const similarIds = Array.from(combinedMap.keys());
        const similarBookedMap = await getBookedSeatCountMap(similarIds);
        results = Array.from(combinedMap.values()).map(({ trip, reason }) => ({
          ...mapTripToOutput(trip, similarBookedMap.get(trip.id) || 0),
          isSimilarMatch: true,
          matchReason: reason,
        }));
      }
    }

    return res.status(200).json(results);
  } catch (err) {
    console.error('[buses/search]', err);
    return sendError(res, 'Failed to search buses.', 500);
  }
});

function mapTripToOutput(t: any, actualBookedCount: number = 0) {
  const durationMs = new Date(t.arrivalDatetime).getTime() - new Date(t.departureDatetime).getTime();
  const hours = Math.floor(durationMs / 3_600_000);
  const minutes = Math.floor((durationMs % 3_600_000) / 60_000);

  const depDate = new Date(t.departureDatetime);
  const arrDate = new Date(t.arrivalDatetime);

  const formatTime = (d: Date) => formatIstTime(d);

  const { hours: hour } = getIstHoursMinutes(depDate);
  let timeSlot = 'morning';
  if (hour >= 5 && hour < 12) timeSlot = 'morning';
  if (hour >= 12 && hour < 17) timeSlot = 'afternoon';
  if (hour >= 17 && hour < 21) timeSlot = 'evening';
  if (hour >= 21 || hour < 5) timeSlot = 'night';

  const idHash = t.id.split('').reduce((acc: number, char: string) => acc + char.charCodeAt(0), 0);
  const totalSeats = t.bus?.totalSeats || 36;
  const seatsLeft = Math.max(0, totalSeats - actualBookedCount);

  const busStyle = t.bus?.busStyle || (t.bus?.type?.toLowerCase().includes('sleeper') ? 'sleeper' : 'seater');

  return {
    id: t.id,
    operator: busStyle === 'sleeper' ? 'Luxury Gold Express' : 'High-Frequency Intercity',
    rating: (4.7 + ((idHash % 3) * 0.1)).toFixed(1),
    reviews: (1200 + ((idHash % 15) * 85)).toLocaleString('en-IN'),
    busType: t.bus?.type || '',
    busPlate: t.bus?.plateNumber || '',
    badge: busStyle === 'sleeper' ? 'Verified Assigned Plate' : 'Zero Aggregator Surcharge',
    category: busStyle,
    totalSeats,
    seatsLeft,
    price: Number(t.baseFare),
    status: t.status,
    rawDepDate: t.departureDatetime,
    depTime: formatTime(depDate),
    arrTime: formatTime(arrDate),
    depLocation: t.route?.originCity || 'Origin',
    arrLocation: t.route?.destinationCity || 'Destination',
    routeVia: t.route?.waypoints?.join(', ') || 'Direct Highway',
    duration: `${hours}h ${minutes > 0 ? `${minutes}m` : '00m'}`,
    timeSlot,
    amenities: t.bus?.amenities && typeof t.bus.amenities === 'object'
      ? Object.keys(t.bus.amenities).filter((k) => (t.bus.amenities as any)[k])
      : ['wifi', 'charging', 'gps'],
  };
}

export default router;
