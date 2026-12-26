import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { isAdmin } from '../../middleware/auth';
import { sendError, sendSuccess } from '../../utils/response';
import { expireOverduePendingPayments } from '../payments';
import {
  createHdfcRefund,
  extractHdfcRefundEntry,
  getHdfcOrderStatus,
  hdfcRefundStatus,
} from '../../services/hdfcSmartGateway';
import { clearSeatGenderMarkers, toSeatStatusMap } from '../../utils/seatStatus';
import { forceReleaseSeats } from '../../utils/seatLock';

const router = Router();

// Defense-in-depth: strictly admin-only even if mounted elsewhere
router.use(isAdmin);

router.get('/', async (req: Request, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const status = req.query.status ? String(req.query.status).trim().toUpperCase() : '';
    const bookingType = req.query.bookingType ? String(req.query.bookingType).trim().toUpperCase() : '';
    const category = req.query.category ? String(req.query.category).trim() : '';
    const search = req.query.search ? String(req.query.search).trim() : '';

    const conditions: any[] = [];
    if (status && status !== 'ALL') {
      conditions.push({ status });
    }
    if (bookingType === 'BUS' || bookingType === 'PACKAGE') {
      conditions.push({ bookingType });
    }
    if (category && ['Spiritual', 'Domestic', 'International'].includes(category)) {
      conditions.push({
        bookingType: 'PACKAGE',
        packageBooking: { is: { package: { is: { category } } } },
      });
    }
    if (search) {
      conditions.push({
        OR: [
          { merchantOrderId: { contains: search, mode: 'insensitive' } },
          { providerOrderId: { contains: search, mode: 'insensitive' } },
          { providerTransactionId: { contains: search, mode: 'insensitive' } },
          { busBookingId: { contains: search, mode: 'insensitive' } },
          { packageBookingId: { contains: search, mode: 'insensitive' } },
          { busBooking: { is: { user: { name: { contains: search, mode: 'insensitive' } } } } },
          { busBooking: { is: { user: { email: { contains: search, mode: 'insensitive' } } } } },
          { busBooking: { is: { user: { phone: { contains: search, mode: 'insensitive' } } } } },
          { packageBooking: { is: { user: { name: { contains: search, mode: 'insensitive' } } } } },
          { packageBooking: { is: { user: { email: { contains: search, mode: 'insensitive' } } } } },
          { packageBooking: { is: { user: { phone: { contains: search, mode: 'insensitive' } } } } },
        ],
      });
    }

    const where = conditions.length > 0 ? { AND: conditions } : {};

    const [payments, total, grouped] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          provider: true,
          bookingType: true,
          busBookingId: true,
          packageBookingId: true,
          merchantOrderId: true,
          providerOrderId: true,
          providerTransactionId: true,
          amount: true,
          currency: true,
          status: true,
          paymentMethod: true,
          providerErrorCode: true,
          providerErrorMessage: true,
          paidAt: true,
          expiresAt: true,
          createdAt: true,
          busBooking: {
            select: {
              id: true,
              status: true,
              seatNumbers: true,
              totalAmount: true,
              user: { select: { id: true, name: true, email: true, phone: true } },
              trip: {
                select: {
                  departureDatetime: true,
                  route: { select: { originCity: true, destinationCity: true } },
                },
              },
            },
          },
          packageBooking: {
            select: {
              id: true,
              status: true,
              travelersCount: true,
              travelDate: true,
              totalAmount: true,
              user: { select: { id: true, name: true, email: true, phone: true } },
              package: { select: { id: true, title: true, category: true, durationDays: true } },
            },
          },
          refunds: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              merchantRefundId: true,
              providerRefundId: true,
              amount: true,
              status: true,
              createdAt: true,
              completedAt: true,
            },
          },
        },
      }),
      prisma.payment.count({ where }),
      prisma.payment.groupBy({
        by: ['status'],
        _count: { _all: true },
        _sum: { amount: true },
      }),
    ]);

    const summary = {
      totalCount: 0,
      successCount: 0,
      successAmount: 0,
      pendingCount: 0,
      failedCount: 0,
      refundCount: 0,
    };
    for (const row of grouped) {
      const cnt = Number(row._count?._all || 0);
      const amt = Number(row._sum?.amount || 0);
      summary.totalCount += cnt;
      if (row.status === 'SUCCESS') {
        summary.successCount += cnt;
        summary.successAmount += amt;
      } else if (row.status === 'CREATED' || row.status === 'PENDING') {
        summary.pendingCount += cnt;
      } else if (row.status === 'FAILED' || row.status === 'CANCELLED' || row.status === 'EXPIRED') {
        summary.failedCount += cnt;
      } else if (row.status === 'REFUND_PENDING' || row.status === 'REFUNDED') {
        summary.refundCount += cnt;
      }
    }

    return sendSuccess(res, {
      payments,
      summary,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    console.error('[admin/payments GET]', err);
    return sendError(res, 'Failed to fetch payments.', 500);
  }
});

async function markBusBookingRefunded(tx: any, busBookingId: string): Promise<{ tripId: string; seatNumbers: string[] } | null> {
  const booking = await tx.busBooking.update({
    where: { id: busBookingId },
    data: { status: 'Refunded', paymentExpiresAt: null },
    select: { tripId: true, seatNumbers: true },
  });
  if (booking?.tripId && Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
    await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE id = ${booking.tripId} FOR UPDATE`;
    const trip = await tx.trip.findUnique({ where: { id: booking.tripId }, select: { seatStatuses: true } });
    const statuses = toSeatStatusMap(trip?.seatStatuses);
    if (clearSeatGenderMarkers(statuses, booking.seatNumbers)) {
      await tx.trip.update({ where: { id: booking.tripId }, data: { seatStatuses: statuses } });
    }
    return { tripId: booking.tripId, seatNumbers: booking.seatNumbers };
  }
  return null;
}

export async function reconcilePendingRefund(paymentId: string) {
  let payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { busBooking: true, packageBooking: true, refunds: { orderBy: { createdAt: 'desc' } } },
  });
  if (!payment) return null;

  if (payment.status === 'REFUND_PENDING' && process.env.HDFC_API_KEY) {
    const pendingRefund = payment.refunds.find((r) => r.status === 'PENDING');
    if (pendingRefund) {
      try {
        const customerId = payment.busBooking?.userId || payment.packageBooking?.userId || undefined;
        const order = await getHdfcOrderStatus(payment.providerOrderId || payment.merchantOrderId, customerId);
        const extracted = extractHdfcRefundEntry(order, pendingRefund.merchantRefundId, pendingRefund.providerRefundId);
        const syncedStatus = extracted.entry
          ? extracted.status
          : order.refunded
          ? 'SUCCESS'
          : 'PENDING';
        if (syncedStatus !== 'PENDING') {
          let seatsToRelease: { tripId: string; seatNumbers: string[] } | null = null;
          await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${payment!.id} FOR UPDATE`;
            const fresh = await tx.payment.findUnique({
              where: { id: payment!.id },
              include: { busBooking: { select: { status: true } }, packageBooking: { select: { status: true } } },
            });
            if (!fresh || fresh.status !== 'REFUND_PENDING') return;
            await tx.paymentRefund.update({
              where: { id: pendingRefund.id },
              data: {
                status: syncedStatus,
                ...(extracted.providerRefundId ? { providerRefundId: extracted.providerRefundId } : {}),
                completedAt: syncedStatus === 'SUCCESS' ? new Date() : null,
                gatewayPayload: extracted.entry || order,
              },
            });
            const bookingIsCancelled =
              fresh.busBooking?.status === 'Cancelled' || fresh.packageBooking?.status === 'Cancelled';
            await tx.payment.update({
              where: { id: payment!.id },
              data: {
                status:
                  syncedStatus === 'SUCCESS'
                    ? 'REFUNDED'
                    : bookingIsCancelled
                    ? 'REFUND_PENDING'
                    : 'SUCCESS',
              },
            });
            if (syncedStatus === 'SUCCESS') {
              if (fresh.busBookingId) seatsToRelease = await markBusBookingRefunded(tx, fresh.busBookingId);
              if (fresh.packageBookingId) {
                await tx.packageBooking.update({
                  where: { id: fresh.packageBookingId },
                  data: { status: 'Refunded', paymentExpiresAt: null },
                });
              }
            }
          });
          if (seatsToRelease) {
            await forceReleaseSeats((seatsToRelease as any).tripId, (seatsToRelease as any).seatNumbers);
          }
          payment = await prisma.payment.findUnique({
            where: { id: payment.id },
            include: { busBooking: true, packageBooking: true, refunds: { orderBy: { createdAt: 'desc' } } },
          });
        }
      } catch {
        // Keep current DB state if HDFC status check fails
      }
    }
  }
  return payment;
}

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const payment = await reconcilePendingRefund(String(req.params.id));
    if (!payment) return sendError(res, 'Payment not found.', 404);
    return sendSuccess(res, payment);
  } catch (err) {
    console.error('[admin/payments/:id]', err);
    return sendError(res, 'Failed to retrieve payment.', 500);
  }
});

// Admin-only full refund endpoint (full amount taken strictly from verified DB Payment record).
router.post('/:id/refunds', async (req: Request, res: Response) => {
  try {
    const paymentId = String(req.params.id);
    const reason = String(req.body?.reason || 'Admin initiated full refund').trim().slice(0, 300);

    const lockResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({
        where: { id: paymentId },
        include: {
          busBooking: { select: { userId: true } },
          packageBooking: { select: { userId: true } },
          refunds: true,
        },
      });
      if (!payment) return { error: { status: 404, message: 'Payment not found.' } };
      if (!['SUCCESS', 'REFUND_PENDING'].includes(payment.status)) {
        return { error: { status: 409, message: 'Only successful or refund-pending payments can be refunded.' } };
      }
      if (payment.refunds.some((refund) => ['CREATED', 'PENDING', 'SUCCESS'].includes(refund.status))) {
        return { error: { status: 409, message: 'A refund already exists for this payment.' } };
      }
      if (Number(payment.amount) <= 0) {
        return { error: { status: 409, message: 'Invalid payment amount for refund.' } };
      }
      // HDFC requires unique_request_id to be <= 20 alphanumeric characters
      const idSuffix = payment.id.replace(/[^A-Za-z0-9]/g, '').slice(-9);
      const merchantRefundId = `VBR${idSuffix}${Date.now().toString().slice(-8)}`.slice(0, 20);
      const refund = await tx.paymentRefund.create({
        data: { paymentId: payment.id, merchantRefundId, amount: payment.amount, reason },
      });
      return { payment, refund, merchantRefundId };
    });

    if ('error' in lockResult && lockResult.error) {
      return sendError(res, lockResult.error.message, lockResult.error.status);
    }

    const { payment, refund, merchantRefundId } = lockResult as { payment: any; refund: any; merchantRefundId: string };
    const customerId = payment.busBooking?.userId || payment.packageBooking?.userId || undefined;
    try {
      const gateway = await createHdfcRefund(
        payment.providerOrderId || payment.merchantOrderId,
        Number(payment.amount),
        merchantRefundId,
        customerId
      );
      const extracted = extractHdfcRefundEntry(gateway, merchantRefundId);
      const status = extracted.status;
      if (status === 'FAILED') {
        const failed = await prisma.paymentRefund.update({
          where: { id: refund.id },
          data: {
            status: 'FAILED',
            providerRefundId: extracted.providerRefundId,
            providerErrorCode: extracted.errorCode,
            providerErrorMessage: extracted.errorMessage || 'HDFC rejected the refund request.',
            gatewayPayload: gateway,
          },
        });
        return res.status(502).json({ success: false, message: 'HDFC rejected the refund request.', data: { refund: failed } });
      }
      let seatsToRelease: { tripId: string; seatNumbers: string[] } | null = null;
      const completed = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;
        const updated = await tx.paymentRefund.update({
          where: { id: refund.id },
          data: {
            status,
            providerRefundId: extracted.providerRefundId,
            gatewayPayload: gateway,
            completedAt: status === 'SUCCESS' ? new Date() : null,
          },
        });
        await tx.payment.update({ where: { id: payment.id }, data: { status: status === 'SUCCESS' ? 'REFUNDED' : 'REFUND_PENDING' } });
        if (status === 'SUCCESS') {
          if (payment.busBookingId) seatsToRelease = await markBusBookingRefunded(tx, payment.busBookingId);
          if (payment.packageBookingId) {
            await tx.packageBooking.update({
              where: { id: payment.packageBookingId },
              data: { status: 'Refunded', paymentExpiresAt: null },
            });
          }
        }
        return updated;
      });
      if (seatsToRelease) {
        await forceReleaseSeats((seatsToRelease as any).tripId, (seatsToRelease as any).seatNumbers);
      }
      return sendSuccess(res, { refund: completed }, status === 'SUCCESS' ? 'Refund completed.' : 'Refund is pending at HDFC.');
    } catch (err: any) {
      const failed = await prisma.paymentRefund.update({
        where: { id: refund.id },
        data: { status: 'FAILED', providerErrorCode: err.code || null, providerErrorMessage: err.message },
      });
      return res.status(502).json({ success: false, message: 'HDFC refund request failed.', data: { refund: failed } });
    }
  } catch (err) {
    console.error('[admin/payments/refunds]', err);
    return sendError(res, 'Failed to start refund.', 500);
  }
});

export default router;
