import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError, sendRouteError } from '../../utils/response';
import { expireOverduePendingPayments } from '../payments';
import { reconcilePendingRefund } from './payments';
import { clearSeatGenderMarkers, toSeatStatusMap } from '../../utils/seatStatus';
import { isEmailConfigured, sendBookingConfirmationEmail } from '../../services/emailService';

const router = Router();

// ── GET /api/admin/bookings ───────────────────────────────────────
// All bus bookings, paginated + filterable
router.get('/', async (req: Request, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const page   = Math.max(1, parseInt(String(req.query.page  || '1')));
    const limit  = Math.min(50, parseInt(String(req.query.limit || '20')));
    const skip   = (page - 1) * limit;
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;

    const where: any = {};
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { user: { name:  { contains: search, mode: 'insensitive' } } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [bookings, total] = await Promise.all([
      prisma.busBooking.findMany({
        where,
        skip,
        take: limit,
        orderBy: { bookingDate: 'desc' },
        include: {
          user: { select: { name: true, email: true, phone: true } },
          trip: { include: { route: true, bus: true } },
          payments: { orderBy: { createdAt: 'desc' } },
        },
      }),
      prisma.busBooking.count({ where }),
    ]);

    return sendSuccess(res, {
      bookings,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error('[admin/bookings GET]', err);
    return sendRouteError(res, err, 'Failed to fetch bookings.', 500);
  }
});

// ── GET /api/admin/bookings/:id ───────────────────────────────────
router.get('/:id', async (req: Request, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const id = String(req.params.id);
    const includeConfig = {
      user: { select: { id: true, name: true, email: true, phone: true } },
      trip: { include: { route: true, bus: true } },
      payments: { include: { refunds: { orderBy: { createdAt: 'desc' as const } } }, orderBy: { createdAt: 'desc' as const } },
    };
    let booking = await prisma.busBooking.findUnique({ where: { id }, include: includeConfig });
    if (!booking) return sendError(res, 'Booking not found.', 404);
    const pendingRefundPayment = booking.payments.find((p) => p.status === 'REFUND_PENDING');
    if (pendingRefundPayment) {
      await reconcilePendingRefund(pendingRefundPayment.id).catch(() => null);
      booking = (await prisma.busBooking.findUnique({ where: { id }, include: includeConfig })) || booking;
    }
    return sendSuccess(res, booking);
  } catch (err) {
    console.error('[admin/bookings/:id GET]', err);
    return sendRouteError(res, err, 'Failed to fetch booking.', 500);
  }
});

// ── PATCH /api/admin/bookings/:id/status ─────────────────────────
// Confirm / Cancel / Refund a booking
router.patch('/:id/status', async (req: Request, res: Response) => {
  try {
    const id     = String(req.params.id);
    const { status } = req.body;

    const valid = ['Pending', 'Confirmed', 'Cancelled', 'Refunded'];
    if (!status || !valid.includes(status)) {
      return sendError(res, `status must be one of: ${valid.join(', ')}.`, 400);
    }

    const booking = await prisma.busBooking.findUnique({ where: { id } });
    if (!booking) return sendError(res, 'Booking not found.', 404);

    const isReleasing = status === 'Cancelled' || status === 'Refunded';
    const updated = await prisma.$transaction(async (tx) => {
      if (isReleasing && booking.tripId) {
        await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE id = ${booking.tripId} FOR UPDATE`;
      }

      const nextBooking = await tx.busBooking.update({
        where: { id },
        data: {
          status,
          ...(isReleasing ? { paymentExpiresAt: null } : {}),
        },
      });

      if (isReleasing && booking.tripId && Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
        const trip = await tx.trip.findUnique({
          where: { id: booking.tripId },
          select: { seatStatuses: true },
        });
        if (trip?.seatStatuses) {
          const currentStatuses = toSeatStatusMap(trip.seatStatuses);
          if (clearSeatGenderMarkers(currentStatuses, booking.seatNumbers)) {
            await tx.trip.update({
              where: { id: booking.tripId },
              data: { seatStatuses: currentStatuses },
            });
          }
        }
      }

      return nextBooking;
    });

    return sendSuccess(res, updated, `Booking status updated to ${status}.`);
  } catch (err) {
    console.error('[admin/bookings/:id/status]', err);
    return sendError(res, 'Failed to update booking status.', 500);
  }
});

// ── POST /api/admin/bookings/:id/resend-ticket ────────────────────
router.post('/:id/resend-ticket', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const booking = await prisma.busBooking.findUnique({
      where: { id },
      include: {
        user: true,
        trip: { include: { route: true, bus: true } },
        payments: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!booking) return sendError(res, 'Booking not found.', 404);
    const toEmail = String(booking.user?.email || '').trim();
    if (!toEmail) return sendError(res, 'Customer does not have an email address on file.', 400);
    if (!isEmailConfigured()) {
      return sendError(res, 'Email service is not configured on the backend server.', 503);
    }

    const trip = booking.trip;
    const route = trip?.route;
    const depDate = trip?.departureDatetime ? new Date(trip.departureDatetime) : null;
    const arrDate = trip?.arrivalDatetime ? new Date(trip.arrivalDatetime) : null;
    const seats = Array.isArray(booking.seatNumbers) ? booking.seatNumbers : [];
    const customerName = booking.user?.name || 'Traveller';
    const passengers = Array.isArray(booking.passengerDetails) && (booking.passengerDetails as any[]).length > 0
      ? (booking.passengerDetails as any[])
      : seats.map((seat: string, idx: number) => ({
          name: idx === 0 ? customerName : `Passenger ${idx + 1}`,
          seat,
        }));
    const latestPay = booking.payments?.[0];

    const emailRes = await sendBookingConfirmationEmail({
      toEmail,
      customerName,
      bookingType: 'BUS',
      bookingId: booking.id,
      status: booking.status,
      title: route ? `${route.originCity} -> ${route.destinationCity}` : 'Bus Ticket Booking',
      subtitle: trip?.bus?.type || 'AC Sleeper Coach',
      travelDateLabel: depDate
        ? depDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
        : 'Scheduled',
      departureLabel: depDate
        ? `${depDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })} at ${depDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })} IST`
        : undefined,
      arrivalLabel: arrDate
        ? `${arrDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' })} at ${arrDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })} IST`
        : undefined,
      coachOrTransportLabel: trip?.bus?.type || 'Volvo AC Sleeper',
      busPlate: trip?.bus?.plateNumber || undefined,
      seatsOrCountLabel: seats.join(', ') || 'Assigned',
      passengers,
      fareBreakdown: (booking.fareBreakdown as any) || null,
      totalAmount: Number(booking.totalAmount || 0),
      currency: latestPay?.currency || 'INR',
      merchantOrderId: latestPay?.merchantOrderId,
      providerTransactionId: latestPay?.providerTransactionId,
      paymentMethod: latestPay?.paymentMethod,
      paidAt: latestPay?.paidAt,
    });

    if (!emailRes.success) {
      return sendError(res, 'Failed to send e-ticket email.', 502);
    }

    return sendSuccess(res, { sentTo: toEmail, provider: emailRes.provider }, `E-ticket email sent to ${toEmail}.`);
  } catch (err) {
    console.error('[admin/bookings/:id/resend-ticket POST]', err);
    return sendError(res, 'Failed to resend ticket email.', 500);
  }
});

export default router;
