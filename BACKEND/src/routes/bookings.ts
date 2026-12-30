import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { authenticateJWT, AuthRequest, ACCESS_SECRET } from '../middleware/auth';
import { streamBookingPdfResponse } from '../services/bookingPdf';
import { sendSuccess, sendError } from '../utils/response';
import { tryHoldSeats, releaseSeats, forceReleaseSeats, getHeldSeats, verifySeatLocks, SEAT_HOLD_DURATION_SECONDS } from '../utils/seatLock';
import { getIstDayBounds, getIstHoursMinutes, setIstTime, parseFlexibleDate } from '../utils/istDate';
import { applySeatGenderMarkers, clearSeatGenderMarkers, releaseExpiredTripHolds, toSeatStatusMap } from '../utils/seatStatus';
import { evaluateOfferDiscount } from '../utils/offerPricing';
import { closeOpenPaymentsForCancelledBooking, createCancellationRefundRequestTicket } from '../utils/refundNotification';

const router = Router();

// ── GET /api/bookings/shared/:id/pdf ──────────────────────────────
// Public endpoint: verifies a signed ticket_share JWT and streams the booking PDF without login
router.get('/shared/:id/pdf', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const token = String(req.query.token || '');
    if (!token) {
      return sendError(res, 'Share token is required.', 401);
    }

    let decoded: any;
    try {
      decoded = jwt.verify(token, ACCESS_SECRET);
    } catch {
      return sendError(res, 'Invalid or expired share link.', 403);
    }

    if (decoded?.scope !== 'ticket_share' || decoded?.bid !== id) {
      return sendError(res, 'Invalid share token for this booking.', 403);
    }

    await streamBookingPdfResponse({
      id,
      typeHint: String(decoded.type || ''),
      userId: null,
      res,
    });
  } catch (err) {
    console.error('[bookings/shared/:id/pdf]', err);
    return sendError(res, 'Failed to download shared booking PDF.', 500);
  }
});

// ── GET /api/bookings/seats ───────────────────────────────────────
// Returns booked + temporarily held seat IDs for a trip
router.get('/seats', async (req: Request, res: Response) => {
  try {
    let tripId = req.query.tripId as string;
    const busId = req.query.busId as string;
    const dateInput = req.query.date as string;
    const targetDate = parseFlexibleDate(dateInput);

    if (targetDate) {
      const { startOfDay, endOfDay } = getIstDayBounds(targetDate);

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
    }

    if (!tripId) {
      return sendError(res, 'tripId or busId query parameter is required.', 400);
    }

    // Lazily release any expired Pending bookings on this trip via shared helper
    await prisma.$transaction(async (tx) => {
      const { seatStatuses, changed } = await releaseExpiredTripHolds(tx, String(tripId));
      if (changed) {
        await tx.trip.update({
          where: { id: String(tripId) },
          data: { seatStatuses },
        });
      }
    });

    const currentTrip = await prisma.trip.findUnique({
      where: { id: String(tripId) },
      select: { seatPricingConfig: true, seatStatuses: true, baseFare: true },
    });

    const bookings = await prisma.busBooking.findMany({
      where: {
        tripId: String(tripId),
        OR: [
          { status: 'Confirmed' },
          { status: 'Pending', paymentExpiresAt: { gt: new Date() } },
        ],
      },
      select: { seatNumbers: true },
    });
    const bookedSeats = bookings.flatMap((b) => b.seatNumbers);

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
        baseFare: currentTrip?.baseFare ? Number(currentTrip.baseFare) : null,
        seatPricingConfig: currentTrip?.seatPricingConfig || {},
        seatStatuses: currentTrip?.seatStatuses || {},
      },
    });
  } catch (err) {
    console.error('[bookings/seats]', err);
    return sendError(res, 'Failed to fetch seat availability.', 500);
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
    await prisma.$transaction(async (tx) => {
      const released = await releaseExpiredTripHolds(tx, String(targetTripId));
      if (released.changed) {
        await tx.trip.update({
          where: { id: String(targetTripId) },
          data: { seatStatuses: released.seatStatuses },
        });
      }
    });
    const confirmedConflict = await prisma.busBooking.findFirst({
      where: {
        tripId: String(targetTripId),
        OR: [
          { status: 'Confirmed' },
          { status: 'Pending', paymentExpiresAt: { gt: new Date() } },
        ],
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
router.post(['/', '/create'], authenticateJWT, async (req: AuthRequest, res: Response) => {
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

    const userId = req.user!.id;

    const customer = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!customer) {
      return sendError(res, 'Customer account not found. Please sign in with your customer account.', 401);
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

    const originalTripId = validTrip.id;

    // Align trip to the user's requested travel date
    const targetTravelDate = parseFlexibleDate(date);
    if (targetTravelDate) {
      try {
        const { hours: depHours, minutes: depMinutes } = getIstHoursMinutes(validTrip.departureDatetime);
        const targetDep = setIstTime(targetTravelDate, depHours, depMinutes);

        const durationMs = validTrip.arrivalDatetime.getTime() - validTrip.departureDatetime.getTime();
        const targetArr = new Date(targetDep.getTime() + (durationMs > 0 ? durationMs : 8 * 3600 * 1000));

        const { startOfDay, endOfDay } = getIstDayBounds(targetDep);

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
                ...(validTrip.seatPricingConfig !== null && validTrip.seatPricingConfig !== undefined
                  ? { seatPricingConfig: validTrip.seatPricingConfig as any }
                  : {}),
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

    tripId = validTrip.id;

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
    const defaultFare = Number(validTrip.baseFare);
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

    let appliedOfferCode: string | null = null;
    let appliedDiscountAmount = 0;
    const promoCode = offerCode || couponCode;
    if (promoCode && typeof promoCode === 'string' && promoCode.trim()) {
      const offer = await prisma.offer.findUnique({
        where: { code: promoCode.trim().toUpperCase() },
      });
      const evalResult = evaluateOfferDiscount(offer, 'BUS', subtotal, hasCheckoutBreakdown);
      if (evalResult.eligible && offer) {
        appliedOfferCode = offer.code;
        appliedDiscountAmount = evalResult.discountAmount;
        subtotal = evalResult.discountedSubtotal;
      }
    }

    const taxes = includeTaxes ? Math.round(subtotal * 0.05) : 0;
    const serverAmount = subtotal + taxes;

    const passengerDetails = Array.isArray(selectedSeats)
      ? selectedSeats.map((s: any, idx: number) => ({
          seat: String(s?.id || s || '').trim(),
          name: String(s?.passengerName || s?.name || `Passenger ${idx + 1}`).trim(),
          age: s?.age ? String(s.age).trim() : '',
          gender: String(s?.gender || 'male').toLowerCase() === 'female' ? 'Female' : 'Male',
        }))
      : [];

    const fareAddons: Array<{ label: string; amount: number }> = [];
    if (hasCheckoutBreakdown) {
      if (includeInsurance) fareAddons.push({ label: `Travel Insurance (${seatIds.length} × ₹15)`, amount: 15 * seatIds.length });
      if (includeSatvikMeal) fareAddons.push({ label: `Pure Satvik Dinner Box (${seatIds.length} × ₹149)`, amount: 149 * seatIds.length });
      if (includeCabPickup) fareAddons.push({ label: 'Doorstep Cab Pickup (Nagpur)', amount: 199 });
    }
    const fareBreakdown = {
      baseFare: seatSubtotal,
      addons: fareAddons,
      subtotalBeforeDiscount: seatSubtotal + addonTotal,
      discountCode: appliedOfferCode,
      discountAmount: appliedDiscountAmount,
      taxableAmount: subtotal,
      taxes,
      totalAmount: serverAmount,
    };

    // 1. Verify seat lock authorization (always check so omitting lockHolderId cannot bypass an active hold)
    const lockTripId = originalTripId !== String(tripId) ? originalTripId : String(tripId);
    const lockCheck = await verifySeatLocks(
      lockTripId,
      seatIds,
      lockHolderId ? String(lockHolderId) : '__anonymous__'
    );
    if (!lockCheck.valid) {
      return res.status(409).json({
        success: false,
        message: `Seat(s) ${lockCheck.unauthorizedSeats.join(', ')} are currently held by another customer. Please choose different seats.`,
      });
    }

    const bookingId = `YB-${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;

    // 2. Atomically lock Trip row, expire stale holds, verify no booked conflict, create booking, and update Trip.seatStatuses
    const createdBooking = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE id = ${String(tripId)} FOR UPDATE`;

      const now = new Date();
      const tripRow = await tx.trip.findUnique({
        where: { id: String(tripId) },
        select: { seatStatuses: true },
      });
      const nextSeatStatuses = toSeatStatusMap(tripRow?.seatStatuses);
      const expiredResult = await releaseExpiredTripHolds(tx, String(tripId), now, nextSeatStatuses);
      let statusesChanged = expiredResult.changed;

      const conflicting = await tx.busBooking.findFirst({
        where: {
          tripId: String(tripId),
          OR: [
            { status: 'Confirmed' },
            { status: 'Pending', paymentExpiresAt: { gt: now } },
          ],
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
          status: 'Pending',
          paymentExpiresAt: new Date(Date.now() + SEAT_HOLD_DURATION_SECONDS * 1000),
          ...(appliedOfferCode ? { offerCode: appliedOfferCode, discountAmount: appliedDiscountAmount } : {}),
          passengerDetails,
          fareBreakdown,
        },
      });

      if (Array.isArray(selectedSeats) && tripRow) {
        if (applySeatGenderMarkers(nextSeatStatuses, selectedSeats)) {
          statusesChanged = true;
        }
      }

      if (statusesChanged && tripRow) {
        await tx.trip.update({
          where: { id: String(tripId) },
          data: { seatStatuses: nextSeatStatuses },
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

    // 3. Release the short-lived Redis hold. The pending booking now protects the
    // seats until its payment expiry or verified gateway success.
    if (lockHolderId) {
      await releaseSeats(String(tripId), seatIds, String(lockHolderId));
      if (originalTripId !== String(tripId)) {
        await releaseSeats(originalTripId, seatIds, String(lockHolderId));
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Booking pending payment.',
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
// Cancel a bus booking (notifies admin for manual refund review if already paid; never auto-refunds)
router.delete('/:id', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
    const booking = await prisma.busBooking.findUnique({ where: { id } });

    if (!booking) {
      return sendError(res, 'Booking not found.', 404);
    }

    if (req.user!.id !== booking.userId && req.user!.role === 'USER') {
      return sendError(res, 'You can only cancel your own bookings.', 403);
    }

    if (booking.status === 'Refunded') {
      return sendError(res, 'Refunded bookings cannot be cancelled.', 409);
    }
    if (booking.status === 'Cancelled') {
      return sendSuccess(res, { booking, refundRequested: false }, 'Booking is already cancelled.');
    }

    let refundRequested = false;
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "BusBooking" WHERE id = ${id} FOR UPDATE`;
      const fresh = await tx.busBooking.findUnique({ where: { id } });
      if (!fresh || fresh.status === 'Cancelled' || fresh.status === 'Refunded') {
        return fresh || booking;
      }

      if (fresh.tripId) {
        await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE id = ${fresh.tripId} FOR UPDATE`;
      }

      const cancelled = await tx.busBooking.update({
        where: { id },
        data: { status: 'Cancelled', paymentExpiresAt: null },
      });

      if (fresh.status === 'Pending') {
        await closeOpenPaymentsForCancelledBooking(tx, { bookingType: 'BUS', bookingId: id });
      } else if (fresh.status === 'Confirmed') {
        await createCancellationRefundRequestTicket(tx, {
          bookingType: 'BUS',
          bookingId: id,
          userId: fresh.userId,
          amount: Number(fresh.totalAmount || 0),
          reason,
        });
        refundRequested = true;
      }

      // Clear gender markers ('ladies' | 'male') on cancelled seats so they return to available
      if (fresh.tripId && Array.isArray(fresh.seatNumbers) && fresh.seatNumbers.length > 0) {
        const trip = await tx.trip.findUnique({
          where: { id: fresh.tripId },
          select: { seatStatuses: true },
        });
        if (trip?.seatStatuses) {
          const currentStatuses = toSeatStatusMap(trip.seatStatuses);
          if (clearSeatGenderMarkers(currentStatuses, fresh.seatNumbers)) {
            await tx.trip.update({
              where: { id: fresh.tripId },
              data: { seatStatuses: currentStatuses },
            });
          }
        }
      }

      return cancelled;
    });

    if (booking.tripId && Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
      await forceReleaseSeats(booking.tripId, booking.seatNumbers).catch(() => null);
    }

    return sendSuccess(
      res,
      { booking: updated, refundRequested },
      refundRequested
        ? 'Booking cancelled. Your manual refund request has been sent to our support/admin team.'
        : 'Booking cancelled successfully.'
    );
  } catch (err) {
    console.error('[bookings/:id DELETE]', err);
    return sendError(res, 'Failed to cancel booking.', 500);
  }
});


export default router;
