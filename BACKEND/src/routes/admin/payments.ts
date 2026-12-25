import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendError, sendSuccess } from '../../utils/response';
import { createHdfcRefund, getHdfcOrderStatus, hdfcRefundStatus } from '../../services/hdfcSmartGateway';
import { clearSeatGenderMarkers, toSeatStatusMap } from '../../utils/seatStatus';
import { forceReleaseSeats } from '../../utils/seatLock';

const router = Router();

async function markBusBookingRefunded(tx: any, busBookingId: string): Promise<{ tripId: string; seatNumbers: string[] } | null> {
  const booking = await tx.busBooking.update({
    where: { id: busBookingId },
    data: { status: 'Refunded' },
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
        const order = await getHdfcOrderStatus(payment.providerOrderId || payment.merchantOrderId);
        const matched = Array.isArray(order.refunds)
          ? order.refunds.find((r: any) => r.unique_request_id === pendingRefund.merchantRefundId || r.id === pendingRefund.providerRefundId)
          : null;
        const syncedStatus = hdfcRefundStatus(matched?.status || (order.refunded ? 'SUCCESS' : 'PENDING'));
        if (syncedStatus !== 'PENDING') {
          let seatsToRelease: { tripId: string; seatNumbers: string[] } | null = null;
          await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${payment!.id} FOR UPDATE`;
            const fresh = await tx.payment.findUnique({ where: { id: payment!.id }, select: { status: true, busBookingId: true, packageBookingId: true } });
            if (!fresh || fresh.status !== 'REFUND_PENDING') return;
            await tx.paymentRefund.update({
              where: { id: pendingRefund.id },
              data: {
                status: syncedStatus,
                completedAt: syncedStatus === 'SUCCESS' ? new Date() : null,
                gatewayPayload: matched || order,
              },
            });
            await tx.payment.update({
              where: { id: payment!.id },
              data: { status: syncedStatus === 'SUCCESS' ? 'REFUNDED' : 'SUCCESS' },
            });
            if (syncedStatus === 'SUCCESS') {
              if (fresh.busBookingId) seatsToRelease = await markBusBookingRefunded(tx, fresh.busBookingId);
              if (fresh.packageBookingId) await tx.packageBooking.update({ where: { id: fresh.packageBookingId }, data: { status: 'Refunded' } });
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

// v1 intentionally supports full refunds only; a completed refund is the
// authority for changing the booking to Refunded.
router.post('/:id/refunds', async (req: Request, res: Response) => {
  try {
    const paymentId = String(req.params.id);
    const reason = String(req.body.reason || 'Admin initiated full refund');

    const lockResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { refunds: true } });
      if (!payment) return { error: { status: 404, message: 'Payment not found.' } };
      if (payment.status !== 'SUCCESS') return { error: { status: 409, message: 'Only successful payments can be refunded.' } };
      if (payment.refunds.some((refund) => ['CREATED', 'PENDING', 'SUCCESS'].includes(refund.status))) {
        return { error: { status: 409, message: 'A refund already exists for this payment.' } };
      }
      const merchantRefundId = `VBR${payment.id.replace(/-/g, '').slice(-16)}${Date.now().toString().slice(-6)}`;
      const refund = await tx.paymentRefund.create({
        data: { paymentId: payment.id, merchantRefundId, amount: payment.amount, reason },
      });
      return { payment, refund, merchantRefundId };
    });

    if ('error' in lockResult && lockResult.error) {
      return sendError(res, lockResult.error.message, lockResult.error.status);
    }

    const { payment, refund, merchantRefundId } = lockResult as { payment: any; refund: any; merchantRefundId: string };
    try {
      const gateway = await createHdfcRefund(payment.providerOrderId || payment.merchantOrderId, Number(payment.amount), merchantRefundId);
      const status = hdfcRefundStatus(gateway.status || gateway.refund_status);
      if (status === 'FAILED') {
        const failed = await prisma.paymentRefund.update({
          where: { id: refund.id },
          data: {
            status: 'FAILED',
            providerRefundId: gateway.refund_id || gateway.id || null,
            providerErrorCode: gateway.error_code || null,
            providerErrorMessage: gateway.error_message || gateway.message || 'HDFC rejected the refund request.',
            gatewayPayload: gateway,
          },
        });
        return res.status(502).json({ success: false, message: 'HDFC rejected the refund request.', data: { refund: failed } });
      }
      let seatsToRelease: { tripId: string; seatNumbers: string[] } | null = null;
      const completed = await prisma.$transaction(async (tx) => {
        const updated = await tx.paymentRefund.update({ where: { id: refund.id }, data: { status, providerRefundId: gateway.refund_id || gateway.id || null, gatewayPayload: gateway, completedAt: status === 'SUCCESS' ? new Date() : null } });
        await tx.payment.update({ where: { id: payment.id }, data: { status: status === 'SUCCESS' ? 'REFUNDED' : 'REFUND_PENDING' } });
        if (status === 'SUCCESS') {
          if (payment.busBookingId) seatsToRelease = await markBusBookingRefunded(tx, payment.busBookingId);
          if (payment.packageBookingId) await tx.packageBooking.update({ where: { id: payment.packageBookingId }, data: { status: 'Refunded' } });
        }
        return updated;
      });
      if (seatsToRelease) {
        await forceReleaseSeats((seatsToRelease as any).tripId, (seatsToRelease as any).seatNumbers);
      }
      return sendSuccess(res, { refund: completed }, status === 'SUCCESS' ? 'Refund completed.' : 'Refund is pending at HDFC.');
    } catch (err: any) {
      const failed = await prisma.paymentRefund.update({ where: { id: refund.id }, data: { status: 'FAILED', providerErrorCode: err.code || null, providerErrorMessage: err.message } });
      return res.status(502).json({ success: false, message: 'HDFC refund request failed.', data: { refund: failed } });
    }
  } catch (err) {
    console.error('[admin/payments/refunds]', err);
    return sendError(res, 'Failed to start refund.', 500);
  }
});

export default router;
