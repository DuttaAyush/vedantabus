import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError } from '../../utils/response';
import { expireOverduePendingPayments } from '../payments';
import { reconcilePendingRefund } from './payments';
import { clearSeatGenderMarkers, toSeatStatusMap } from '../../utils/seatStatus';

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
    return sendError(res, 'Failed to fetch bookings.', 500);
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
    return sendError(res, 'Failed to fetch booking.', 500);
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

export default router;
