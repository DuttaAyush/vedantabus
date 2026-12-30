import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError } from '../../utils/response';
import { expireOverduePendingPayments } from '../payments';
import { reconcilePendingRefund } from './payments';
import { isEmailConfigured, sendBookingConfirmationEmail } from '../../services/emailService';

const router = Router();

// ── GET /api/admin/package-bookings ──────────────────────────────
router.get('/', async (req: Request, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const page     = Math.max(1, parseInt(String(req.query.page     || '1')));
    const limit    = Math.min(50, parseInt(String(req.query.limit    || '20')));
    const skip     = (page - 1) * limit;
    const status   = req.query.status   ? String(req.query.status)   : undefined;
    const category = req.query.category ? String(req.query.category) : undefined;

    const where: any = {};
    if (status)   where.status = status;
    if (category) where.package = { category };

    const [bookings, total] = await Promise.all([
      prisma.packageBooking.findMany({
        where,
        skip,
        take: limit,
        orderBy: { travelDate: 'desc' },
        include: {
          user:    { select: { name: true, email: true, phone: true } },
          package: { select: { title: true, category: true, durationDays: true } },
          payments: { orderBy: { createdAt: 'desc' } },
        },
      }),
      prisma.packageBooking.count({ where }),
    ]);

    return sendSuccess(res, {
      bookings,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error('[admin/package-bookings GET]', err);
    return sendError(res, 'Failed to fetch package bookings.', 500);
  }
});

// ── GET /api/admin/package-bookings/:id ──────────────────────────
router.get('/:id', async (req: Request, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const id = String(req.params.id);
    const includeConfig = {
      user:    { select: { id: true, name: true, email: true, phone: true } },
      package: true,
      payments: { include: { refunds: { orderBy: { createdAt: 'desc' as const } } }, orderBy: { createdAt: 'desc' as const } },
    };
    let booking = await prisma.packageBooking.findUnique({ where: { id }, include: includeConfig });
    if (!booking) return sendError(res, 'Package booking not found.', 404);
    const pendingRefundPayment = booking.payments.find((p) => p.status === 'REFUND_PENDING');
    if (pendingRefundPayment) {
      await reconcilePendingRefund(pendingRefundPayment.id).catch(() => null);
      booking = (await prisma.packageBooking.findUnique({ where: { id }, include: includeConfig })) || booking;
    }
    return sendSuccess(res, booking);
  } catch (err) {
    console.error('[admin/package-bookings/:id GET]', err);
    return sendError(res, 'Failed to fetch package booking.', 500);
  }
});

// ── PATCH /api/admin/package-bookings/:id/status ─────────────────
router.patch('/:id/status', async (req: Request, res: Response) => {
  try {
    const id     = String(req.params.id);
    const { status } = req.body;

    const valid = ['Pending', 'Confirmed', 'Cancelled', 'Refunded'];
    if (!status || !valid.includes(status)) {
      return sendError(res, `status must be one of: ${valid.join(', ')}.`, 400);
    }

    const booking = await prisma.packageBooking.findUnique({ where: { id } });
    if (!booking) return sendError(res, 'Package booking not found.', 404);

    const updated = await prisma.packageBooking.update({
      where: { id },
      data: {
        status,
        ...(status === 'Cancelled' || status === 'Refunded' ? { paymentExpiresAt: null } : {}),
      },
    });

    return sendSuccess(res, updated, `Package booking status updated to ${status}.`);
  } catch (err) {
    console.error('[admin/package-bookings/:id/status]', err);
    return sendError(res, 'Failed to update package booking status.', 500);
  }
});

// ── POST /api/admin/package-bookings/:id/send-itinerary ───────────
router.post('/:id/send-itinerary', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const booking = await prisma.packageBooking.findUnique({
      where: { id },
      include: {
        user: true,
        package: true,
        payments: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!booking) return sendError(res, 'Package booking not found.', 404);
    const toEmail = String(booking.user?.email || '').trim();
    if (!toEmail) return sendError(res, 'Customer does not have an email address on file.', 400);
    if (!isEmailConfigured()) {
      return sendError(res, 'Email service is not configured on the backend server.', 503);
    }

    const pkg = booking.package;
    const customerName = booking.user?.name || 'Traveller';
    const fareAddons = Array.isArray((booking.fareBreakdown as any)?.addons)
      ? (booking.fareBreakdown as any).addons
      : [];
    let accommodationLabel = '3-Star Standard';
    let coachOrTransportLabel = 'BharatBenz AC Coach';
    for (const a of fareAddons) {
      const lbl = String(a?.label || '');
      if (/5star/i.test(lbl)) accommodationLabel = '5-Star Luxury';
      else if (/4star/i.test(lbl)) accommodationLabel = '4-Star Deluxe';
      else if (/3star/i.test(lbl)) accommodationLabel = '3-Star Standard';
      if (/private-suv/i.test(lbl)) coachOrTransportLabel = 'Private Innova Crysta SUV';
      else if (/private-sedan/i.test(lbl)) coachOrTransportLabel = 'Private AC Sedan';
    }
    const passengers = Array.isArray(booking.passengerDetails) && (booking.passengerDetails as any[]).length > 0
      ? (booking.passengerDetails as any[])
      : [{ name: customerName, seat: `${booking.travelersCount || 1} Traveller(s)` }];
    const latestPay = booking.payments?.[0];

    const emailRes = await sendBookingConfirmationEmail({
      toEmail,
      customerName,
      bookingType: 'PACKAGE',
      bookingId: booking.id,
      status: booking.status,
      title: pkg?.title || 'Curated Tour Package',
      subtitle: pkg?.category ? `${pkg.category} Package` : 'Holiday Package',
      travelDateLabel: booking.travelDate
        ? new Date(booking.travelDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
        : 'Scheduled',
      durationLabel: pkg?.durationDays ? `${pkg.durationDays} Days` : undefined,
      accommodationLabel,
      coachOrTransportLabel,
      seatsOrCountLabel: `${booking.travelersCount || passengers.length} Guest(s)`,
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
      return sendError(res, 'Failed to send package itinerary email.', 502);
    }

    return sendSuccess(res, { sentTo: toEmail, provider: emailRes.provider }, `Package itinerary & confirmation sent to ${toEmail}.`);
  } catch (err) {
    console.error('[admin/package-bookings/:id/send-itinerary POST]', err);
    return sendError(res, 'Failed to send package itinerary.', 500);
  }
});

export default router;
