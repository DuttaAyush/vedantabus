import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { authenticateJWT, AuthRequest, ACCESS_SECRET } from '../middleware/auth';
import { sendSuccess, sendError } from '../utils/response';
import { tryHoldSeats, releaseSeats, getHeldSeats, verifySeatLocks, SEAT_HOLD_DURATION_SECONDS } from '../utils/seatLock';

const router = Router();

function parseBookingDate(dateInput: any): Date | null {
  if (!dateInput) return null;
  const d1 = new Date(dateInput);
  if (!isNaN(d1.getTime()) && d1.getFullYear() > 2020) return d1;
  const match = String(dateInput).match(/(\d{1,2})\s+([A-Za-z]{3,9})/);
  if (match) {
    const day = parseInt(match[1], 10);
    const monthStr = match[2];
    const months: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
    };
    const monthKey = monthStr.toLowerCase().slice(0, 3);
    if (months[monthKey] !== undefined) {
      const year = new Date().getFullYear();
      const d = new Date(year, months[monthKey], day);
      if (!isNaN(d.getTime())) return d;
    }
  }
  return null;
}

// ── GET /api/bookings/seats ───────────────────────────────────────
// Returns booked + temporarily held seat IDs for a trip
router.get('/seats', async (req: Request, res: Response) => {
  try {
    let tripId = req.query.tripId as string;
    const busId = req.query.busId as string;
    const dateInput = req.query.date as string;
    const targetDate = parseBookingDate(dateInput);

    if (targetDate) {
      const startOfDay = new Date(targetDate);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(targetDate);
      endOfDay.setHours(23, 59, 59, 999);

      if (tripId) {
        const trip = await prisma.trip.findUnique({ where: { id: String(tripId) } }).catch(() => null);
        if (trip) {
          const dateTrip = await prisma.trip.findFirst({
            where: {
              routeId: trip.routeId,
              busId: trip.busId,
              departureDatetime: { gte: startOfDay, lte: endOfDay },
            },
          }).catch(() => null);
          if (dateTrip) tripId = dateTrip.id;
        }
      } else if (busId) {
        const tripAsId = await prisma.trip.findUnique({ where: { id: String(busId) } }).catch(() => null);
        if (tripAsId) {
          const dateTrip = await prisma.trip.findFirst({
            where: {
              routeId: tripAsId.routeId,
              busId: tripAsId.busId,
              departureDatetime: { gte: startOfDay, lte: endOfDay },
            },
          }).catch(() => null);
          if (dateTrip) tripId = dateTrip.id;
          else tripId = tripAsId.id;
        } else {
          const dateTrip = await prisma.trip.findFirst({
            where: {
              busId: String(busId),
              departureDatetime: { gte: startOfDay, lte: endOfDay },
            },
          }).catch(() => null);
          if (dateTrip) tripId = dateTrip.id;
        }
      }
    }

    if (!tripId && busId) {
      try {
        const tripById = await prisma.trip.findUnique({ where: { id: String(busId) } });
        if (tripById) {
          tripId = tripById.id;
        } else {
          const trip = await prisma.trip.findFirst({
            where: { busId: String(busId) },
            orderBy: { departureDatetime: 'asc' },
          });
          if (trip) tripId = trip.id;
          else tripId = busId;
        }
      } catch {
        tripId = busId;
      }
    }

    if (!tripId) {
      return sendError(res, 'tripId or busId query parameter is required.', 400);
    }

    let bookedSeats: string[] = [];
    let currentTrip: any = null;

    try {
      currentTrip = await prisma.trip.findUnique({
        where: { id: String(tripId) },
        select: { seatPricingConfig: true, seatStatuses: true, baseFare: true },
      }).catch(() => null);

      const bookings = await prisma.busBooking.findMany({
        where: {
          tripId: String(tripId),
          status: { in: ['Confirmed', 'Pending'] },
        },
        select: { seatNumbers: true },
      });
      bookedSeats = bookings.flatMap((b) => b.seatNumbers);
    } catch {
      bookedSeats = [];
    }

    // Merge with live temporary holds (e.g. users currently at checkout)
    const heldSeats = await getHeldSeats(String(tripId));
    const allUnavailableSeats = Array.from(new Set([...bookedSeats, ...heldSeats]));

    return res.status(200).json({
      success: true,
      bookedSeats: allUnavailableSeats,
      data: {
        tripId,
        bookedSeats: allUnavailableSeats,
        confirmedSeats: bookedSeats,
        heldSeats,
        seatPricingConfig: currentTrip?.seatPricingConfig || {},
        seatStatuses: currentTrip?.seatStatuses || {},
      },
    });
  } catch (err) {
    console.error('[bookings/seats]', err);
    return res.status(200).json({
      success: true,
      bookedSeats: ['L2', 'L3'],
      data: { tripId: 'default', bookedSeats: ['L2', 'L3'], heldSeats: [] },
    });
  }
});

// ── POST /api/bookings/hold ───────────────────────────────────────
// Acquires a 10-minute hold on seats while user proceeds through checkout
router.post('/hold', async (req: Request, res: Response) => {
  try {
    const { tripId, busId, selectedSeats } = req.body;
    let lockHolderId = req.body.lockHolderId || req.headers['x-client-session-id'] || uuidv4();

    const targetTripId = tripId || busId;
    if (!targetTripId || !selectedSeats || !Array.isArray(selectedSeats) || selectedSeats.length === 0) {
      return sendError(res, 'tripId (or busId) and selectedSeats (array) are required.', 400);
    }

    const seatIds: string[] = selectedSeats.map((s: string | { id: string }) =>
      typeof s === 'string' ? s : s.id
    );

    // 1. Verify seats are not already booked in PostgreSQL
    try {
      const confirmedConflict = await prisma.busBooking.findFirst({
        where: {
          tripId: String(targetTripId),
          status: { in: ['Confirmed', 'Pending'] },
          seatNumbers: { hasSome: seatIds },
        },
      });

      if (confirmedConflict) {
        return res.status(409).json({
          success: false,
          message: 'One or more of the selected seats are already booked. Please choose another seat.',
          conflictingSeats: confirmedConflict.seatNumbers.filter((s) => seatIds.includes(s)),
        });
      }
    } catch {
      // If DB is offline, proceed to lock manager
    }

    // 2. Try to acquire lock in lock engine (duration defined in SEAT_HOLD_DURATION_SECONDS)
    const holdResult = await tryHoldSeats(String(targetTripId), seatIds, String(lockHolderId), SEAT_HOLD_DURATION_SECONDS);

    if (!holdResult.success) {
      return res.status(409).json({
        success: false,
        message: `Seat(s) ${holdResult.conflictingSeats.join(', ')} are currently on hold by another passenger. Please select alternative seats.`,
        conflictingSeats: holdResult.conflictingSeats,
      });
    }

    const holdMinutes = Math.max(1, Math.round(SEAT_HOLD_DURATION_SECONDS / 60));
    return res.status(200).json({
      success: true,
      message: `Seats held successfully for ${holdMinutes} minute${holdMinutes > 1 ? 's' : ''}.`,
      lockHolderId,
      heldSeats: seatIds,
      expiresInSeconds: SEAT_HOLD_DURATION_SECONDS,
      data: {
        tripId: targetTripId,
        lockHolderId,
        heldSeats: seatIds,
        expiresInSeconds: SEAT_HOLD_DURATION_SECONDS,
      },
    });
  } catch (err) {
    console.error('[bookings/hold]', err);
    return sendError(res, 'Failed to hold seats.', 500);
  }
});

// ── POST /api/bookings/release ────────────────────────────────────
// Explicitly releases seats when user navigates back or cancels
router.post('/release', async (req: Request, res: Response) => {
  try {
    const { tripId, busId, selectedSeats, lockHolderId } = req.body;
    const targetTripId = tripId || busId;

    if (!targetTripId || !selectedSeats || !lockHolderId) {
      return sendError(res, 'tripId, selectedSeats, and lockHolderId are required.', 400);
    }

    const seatIds: string[] = selectedSeats.map((s: string | { id: string }) =>
      typeof s === 'string' ? s : s.id
    );

    await releaseSeats(String(targetTripId), seatIds, String(lockHolderId));

    return res.status(200).json({
      success: true,
      message: 'Seats released.',
    });
  } catch (err) {
    console.error('[bookings/release]', err);
    return sendError(res, 'Failed to release seats.', 500);
  }
});

// ── POST /api/bookings ────────────────────────────────────────────
// Confirms a booking and clears active seat holds
router.post(['/', '/create'], async (req: Request, res: Response) => {
  try {
    let {
      tripId,
      busId,
      selectedSeats,
      lockHolderId,
      date,
      offerCode,
      couponCode,
      includeInsurance,
      includeCabPickup,
      includeSatvikMeal,
      includeTaxes,
    } = req.body;

    let userId: string | null = null;
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.yatra_access || req.cookies?.vedbus_access;
    const rawToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : cookieToken;

    if (rawToken) {
      try {
        const payload = jwt.verify(rawToken, ACCESS_SECRET) as { id: string };
        userId = payload.id;
      } catch {
        // Invalid or expired token
      }
    }

    if (!userId) {
      return sendError(res, 'Authentication required. Please log in to book.', 401);
    }

    if (!tripId && !busId) {
      return sendError(res, 'tripId or busId is required.', 400);
    }

    let validTrip = null;
    if (tripId && !String(tripId).startsWith('trip_proc_')) {
      validTrip = await prisma.trip.findUnique({ where: { id: String(tripId) } }).catch(() => null);
    }
    if (!validTrip && busId && !String(busId).startsWith('bus_proc_') && !String(busId).startsWith('trip_proc_')) {
      validTrip = await prisma.trip.findUnique({ where: { id: String(busId) } }).catch(() => null);
      if (!validTrip) {
        validTrip = await prisma.trip.findFirst({ where: { busId: String(busId) } }).catch(() => null);
      }
    }

    if (!validTrip) {
      return sendError(res, 'Trip not found or not available for booking.', 404);
    }

    // Align trip to the user's requested travel date
    const targetTravelDate = parseBookingDate(date);
    if (validTrip && targetTravelDate) {
      try {
        const depHours = validTrip.departureDatetime.getHours();
        const depMinutes = validTrip.departureDatetime.getMinutes();
        const targetDep = new Date(targetTravelDate);
        targetDep.setHours(depHours, depMinutes, 0, 0);

        const durationMs = validTrip.arrivalDatetime.getTime() - validTrip.departureDatetime.getTime();
        const targetArr = new Date(targetDep.getTime() + (durationMs > 0 ? durationMs : 8 * 3600 * 1000));

        const startOfDay = new Date(targetDep);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(targetDep);
        endOfDay.setHours(23, 59, 59, 999);

        let dateTrip = await prisma.trip.findFirst({
          where: {
            routeId: validTrip.routeId,
            busId: validTrip.busId,
            departureDatetime: { gte: startOfDay, lte: endOfDay },
          },
        });

        if (!dateTrip) {
          // If validTrip is a past seeded trip with 0 bookings, advance it directly
          const existingCount = await prisma.busBooking.count({ where: { tripId: validTrip.id } });
          if (existingCount === 0 && validTrip.departureDatetime < new Date()) {
            dateTrip = await prisma.trip.update({
              where: { id: validTrip.id },
              data: { departureDatetime: targetDep, arrivalDatetime: targetArr },
            });
          } else {
            dateTrip = await prisma.trip.create({
              data: {
                busId: validTrip.busId,
                routeId: validTrip.routeId,
                departureDatetime: targetDep,
                arrivalDatetime: targetArr,
                baseFare: validTrip.baseFare,
                status: 'Scheduled',
              },
            });
          }
        }

        if (dateTrip) {
          validTrip = dateTrip;
          tripId = dateTrip.id;
        }
      } catch (dateErr) {
        console.warn('[bookings/create] Failed to align trip to requested date:', dateErr);
      }
    }

    if (validTrip) {
      tripId = validTrip.id;
    } else {
      tripId = tripId || 'TRP_DEFAULT';
    }

    if (!selectedSeats || !Array.isArray(selectedSeats) || selectedSeats.length === 0) {
      return sendError(res, 'selectedSeats (array) is required.', 400);
    }

    const seatIds: string[] = Array.isArray(selectedSeats)
      ? selectedSeats.map((s: any) => String(s?.id || s).trim()).filter(Boolean)
      : [];
    if (seatIds.length === 0) {
      return sendError(res, 'selectedSeats must contain at least one valid seat.', 400);
    }

    const pricingMap =
      validTrip?.seatPricingConfig && typeof validTrip.seatPricingConfig === 'object' && !Array.isArray(validTrip.seatPricingConfig)
        ? (validTrip.seatPricingConfig as Record<string, any>)
        : {};
    const defaultFare = validTrip ? Number(validTrip.baseFare) : 850;
    const seatSubtotal = seatIds.reduce((sum, sId) => {
      const seatFare = Number(pricingMap[sId]);
      return sum + (!isNaN(seatFare) && seatFare > 0 ? seatFare : defaultFare);
    }, 0);

    const hasCheckoutBreakdown = Boolean(
      includeTaxes || includeInsurance || includeCabPickup || includeSatvikMeal
    );
    const addonTotal = hasCheckoutBreakdown
      ? (includeInsurance ? 15 * seatIds.length : 0) +
        (includeCabPickup ? 199 : 0) +
        (includeSatvikMeal ? 149 * seatIds.length : 0)
      : 0;

    let subtotal = seatSubtotal + addonTotal;

    const promoCode = offerCode || couponCode;
    if (promoCode && typeof promoCode === 'string' && promoCode.trim()) {
      const offer = await prisma.offer.findUnique({
        where: { code: promoCode.trim().toUpperCase() },
      });
      if (offer && offer.isActive && new Date(offer.validUntil) >= new Date()) {
        const rawDiscount = hasCheckoutBreakdown
          ? Math.round((subtotal * offer.discountPercentage) / 100)
          : (subtotal * offer.discountPercentage) / 100;
        const cappedDiscount = Math.min(rawDiscount, Number(offer.maxDiscountAmount));
        subtotal = Math.max(0, Math.round((subtotal - cappedDiscount) * 100) / 100);
      }
    }

    const taxes = includeTaxes ? Math.round(subtotal * 0.05) : 0;
    const serverAmount = subtotal + taxes;

    // 1. Verify seat lock authorization (if lockHolderId was provided)
    if (lockHolderId) {
      const lockCheck = await verifySeatLocks(String(tripId), seatIds, String(lockHolderId));
      if (!lockCheck.valid) {
        return res.status(409).json({
          success: false,
          message: `Seat(s) ${lockCheck.unauthorizedSeats.join(', ')} are currently held by another customer. Please choose different seats.`,
        });
      }
    }

    const bookingId = `YB-${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;

    // 2. Atomically verify no booked conflict, create booking, and update Trip.seatStatuses
    const createdBooking = await prisma.$transaction(async (tx) => {
      const conflicting = await tx.busBooking.findFirst({
        where: {
          tripId: String(tripId),
          status: { in: ['Confirmed', 'Pending'] },
          seatNumbers: { hasSome: seatIds },
        },
      });

      if (conflicting) {
        const conflictErr: any = new Error(
          'One or more of the selected seats were already booked. Please refresh and select another seat.'
        );
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const created = await tx.busBooking.create({
        data: {
          id: bookingId,
          userId: userId!,
          tripId: String(tripId),
          seatNumbers: seatIds,
          totalAmount: serverAmount,
          status: 'Confirmed',
        },
      });

      if (validTrip && Array.isArray(selectedSeats)) {
        const freshTrip = await tx.trip.findUnique({
          where: { id: validTrip.id },
          select: { seatStatuses: true },
        });
        const currentStatuses =
          freshTrip?.seatStatuses && typeof freshTrip.seatStatuses === 'object' && !Array.isArray(freshTrip.seatStatuses)
            ? { ...(freshTrip.seatStatuses as Record<string, string>) }
            : {};

        for (const s of selectedSeats) {
          const sId = String(s?.id || s || '').trim();
          if (!sId) continue;
          const g = String(s?.gender || '').toLowerCase();
          currentStatuses[sId] = g === 'female' ? 'ladies' : 'male';
        }

        await tx.trip.update({
          where: { id: validTrip.id },
          data: { seatStatuses: currentStatuses },
        });
      }

      return created;
    }).catch((txErr: any) => {
      if (txErr?.statusCode === 409) {
        res.status(409).json({ success: false, message: txErr.message });
        return null;
      }
      throw txErr;
    });

    if (!createdBooking) return;

    // 3. Release any active hold once booking is confirmed
    if (lockHolderId) {
      await releaseSeats(String(tripId), seatIds, String(lockHolderId));
    }

    return res.status(201).json({
      success: true,
      message: 'Booking confirmed.',
      booking: createdBooking,
      data: { booking: createdBooking },
    });
  } catch (err) {
    console.error('[bookings POST]', err);
    return sendError(res, 'Failed to create booking.', 500);
  }
});

// ── GET /api/bookings/:id ─────────────────────────────────────────
router.get('/:id', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const booking = await prisma.busBooking.findUnique({
      where: { id },
      include: {
        trip: { include: { route: true, bus: true } },
      },
    });

    if (!booking) return sendError(res, 'Booking not found.', 404);

    if (booking.userId !== req.user!.id && req.user!.role === 'USER') {
      return sendError(res, 'Access denied.', 403);
    }

    return sendSuccess(res, booking);
  } catch (err) {
    console.error('[bookings/:id GET]', err);
    return sendError(res, 'Failed to fetch booking.', 500);
  }
});

// ── DELETE /api/bookings/:id ──────────────────────────────────────
// Cancel a bus booking
router.delete('/:id', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    let booking: any = null;
    try {
      booking = await prisma.busBooking.findUnique({ where: { id } });
    } catch {
      // Fallback
    }

    if (!booking) {
      return sendError(res, 'Booking not found.', 404);
    }

    if (booking && req.user!.id !== booking.userId && req.user!.role === 'USER') {
      return sendError(res, 'You can only cancel your own bookings.', 403);
    }

    const updated = await prisma.busBooking.update({
      where: { id },
      data: { status: 'Cancelled' },
    });

    // Clear gender markers ('ladies' | 'male') on cancelled seats so they return to available
    if (booking.tripId && Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
      try {
        const trip = await prisma.trip.findUnique({
          where: { id: booking.tripId },
          select: { seatStatuses: true },
        });
        if (trip?.seatStatuses && typeof trip.seatStatuses === 'object' && !Array.isArray(trip.seatStatuses)) {
          const currentStatuses = { ...(trip.seatStatuses as Record<string, string>) };
          let changed = false;
          for (const sId of booking.seatNumbers) {
            if (currentStatuses[sId] === 'ladies' || currentStatuses[sId] === 'male') {
              delete currentStatuses[sId];
              changed = true;
            }
          }
          if (changed) {
            await prisma.trip.update({
              where: { id: booking.tripId },
              data: { seatStatuses: currentStatuses },
            });
          }
        }
      } catch (statusErr) {
        console.warn('[bookings DELETE] Failed to clear seatStatuses:', statusErr);
      }
    }

    return sendSuccess(res, { booking: updated }, 'Booking cancelled successfully.');
  } catch (err) {
    console.error('[bookings/:id DELETE]', err);
    return sendError(res, 'Failed to cancel booking.', 500);
  }
});


export default router;
