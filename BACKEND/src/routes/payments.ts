import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { authenticateJWT, AuthRequest } from '../middleware/auth';
import { sendError, isDbPoolExhaustedError } from '../utils/response';
import { forceReleaseSeats } from '../utils/seatLock';
import { clearSeatGenderMarkers, toSeatStatusMap } from '../utils/seatStatus';
import {
  createHdfcCheckoutSession,
  getHdfcOrderStatus,
  hdfcPaymentStatus,
  sanitizeGatewayPayload,
  verifyHdfcWebhook,
} from '../services/hdfcSmartGateway';
import { isEmailConfigured, sendBookingConfirmationEmail } from '../services/emailService';

const router = Router();
const PAYMENT_WINDOW_MS = (Number(process.env.PAYMENT_WINDOW_MINUTES) || 5) * 60 * 1000;
const SWEEP_GRACE_MS = 60 * 1000;
const TERMINAL_SUCCESS_STATUSES = new Set(['SUCCESS', 'REFUND_PENDING', 'REFUNDED']);

const paymentInclude = {
  busBooking: {
    include: {
      trip: { include: { route: true, bus: true } },
      user: { select: { name: true, email: true, phone: true } },
    },
  },
  packageBooking: {
    include: {
      package: true,
      user: { select: { name: true, email: true, phone: true } },
    },
  },
  refunds: true,
};

async function withPaymentDetails(payment: any) {
  if (!payment) return payment;
  if (payment.busBooking || payment.packageBooking) return payment;
  return (await prisma.payment.findUnique({ where: { id: payment.id }, include: paymentInclude })) || payment;
}

const merchantOrderId = (bookingType: 'BUS' | 'PACKAGE', bookingId: string) =>
  `VB${bookingType === 'BUS' ? 'B' : 'P'}${bookingId.replace(/[^A-Za-z0-9]/g, '').slice(-9)}${Date.now().toString().slice(-8)}`;

async function releaseExpiredBusSeats(tx: any, busBookingId: string): Promise<{ tripId: string; seatNumbers: string[] } | null> {
  const existing = await tx.busBooking.findUnique({ where: { id: busBookingId }, select: { status: true, tripId: true, seatNumbers: true } });
  if (!existing || existing.status !== 'Pending') return null;
  const booking = await tx.busBooking.update({
    where: { id: busBookingId },
    data: { status: 'Cancelled', paymentExpiresAt: null },
  });
  if (booking?.tripId && Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
    const trip = await tx.trip.findUnique({
      where: { id: booking.tripId },
      select: { seatStatuses: true },
    });
    if (trip?.seatStatuses) {
      const currentStatuses = toSeatStatusMap(trip.seatStatuses);
      if (clearSeatGenderMarkers(currentStatuses, booking.seatNumbers)) {
        await tx.trip.update({ where: { id: booking.tripId }, data: { seatStatuses: currentStatuses } });
      }
    }
    return { tripId: booking.tripId, seatNumbers: booking.seatNumbers };
  }
  return null;
}

async function cancelPendingPackageBooking(tx: any, packageBookingId: string) {
  const existing = await tx.packageBooking.findUnique({ where: { id: packageBookingId }, select: { status: true } });
  if (!existing || existing.status !== 'Pending') return;
  await tx.packageBooking.update({
    where: { id: packageBookingId },
    data: { status: 'Cancelled', paymentExpiresAt: null },
  });
}

export async function expirePayment(payment: any) {
  if (!['CREATED', 'PENDING'].includes(payment.status) || payment.expiresAt > new Date()) return payment;
  let releasedSeats: { tripId: string; seatNumbers: string[] } | null = null;
  const result = await prisma.$transaction(async (tx) => {
    const transitioned = await tx.payment.updateMany({
      where: {
        id: payment.id,
        status: { in: ['CREATED', 'PENDING'] },
        expiresAt: { lte: new Date() },
      },
      data: { status: 'EXPIRED' },
    });
    if (transitioned.count === 0) {
      return (await tx.payment.findUnique({ where: { id: payment.id } })) || payment;
    }
    if (payment.busBookingId) releasedSeats = await releaseExpiredBusSeats(tx, payment.busBookingId);
    if (payment.packageBookingId) await cancelPendingPackageBooking(tx, payment.packageBookingId);
    return (await tx.payment.findUnique({ where: { id: payment.id } })) || { ...payment, status: 'EXPIRED' };
  });
  if (releasedSeats) {
    await forceReleaseSeats((releasedSeats as any).tripId, (releasedSeats as any).seatNumbers);
  }
  return result;
}

async function incrementOfferUsage(tx: any, offerCode: string | null | undefined, discountAmount: any) {
  if (!offerCode || !discountAmount || Number(discountAmount) <= 0) return;
  await tx.$executeRaw`
    UPDATE "Offer"
    SET "usageCount" = "usageCount" + 1,
        "totalDiscountGiven" = "totalDiscountGiven" + ${Number(discountAmount)}
    WHERE "code" = ${offerCode} AND "usageCount" < "maxUsage"
  `;
}

async function dispatchConfirmedBookingEmail(payment: any) {
  if (!isEmailConfigured()) return;
  const hydrated = await withPaymentDetails(payment);
  if (!hydrated || hydrated.status !== 'SUCCESS') return;

  const isPackage = hydrated.bookingType === 'PACKAGE';
  const booking = isPackage ? hydrated.packageBooking : hydrated.busBooking;
  const toEmail = booking?.user?.email;
  if (!booking || !toEmail) return;

  const customerName = booking.user?.name || toEmail.split('@')[0] || 'Traveller';

  if (isPackage) {
    const pkg = booking.package;
    const addons = Array.isArray(booking.fareBreakdown?.addons) ? booking.fareBreakdown.addons : [];
    let accommodationLabel = 'Standard';
    let coachOrTransportLabel = 'AC Luxury Coach';
    for (const addon of addons) {
      const lbl = String(addon?.label || '');
      if (/5star/i.test(lbl)) accommodationLabel = '5-Star Luxury';
      else if (/4star/i.test(lbl)) accommodationLabel = '4-Star Deluxe';
      else if (/3star/i.test(lbl)) accommodationLabel = '3-Star Standard';
      if (/private-suv/i.test(lbl)) coachOrTransportLabel = 'Private Innova Crysta SUV';
      else if (/private-sedan/i.test(lbl)) coachOrTransportLabel = 'Private AC Sedan';
    }

    const passengers = Array.isArray(booking.passengerDetails) && booking.passengerDetails.length > 0
      ? booking.passengerDetails
      : [{ name: customerName, seat: `${booking.travelersCount || 1} Traveller(s)` }];

    await sendBookingConfirmationEmail({
      toEmail,
      customerName,
      bookingType: 'PACKAGE',
      bookingId: booking.id,
      status: 'Confirmed',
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
      fareBreakdown: booking.fareBreakdown || null,
      totalAmount: Number(booking.totalAmount ?? hydrated.amount ?? 0),
      currency: hydrated.currency || 'INR',
      merchantOrderId: hydrated.merchantOrderId,
      providerTransactionId: hydrated.providerTransactionId,
      paymentMethod: hydrated.paymentMethod,
      paidAt: hydrated.paidAt,
    });
    return;
  }

  const trip = booking.trip;
  const route = trip?.route;
  const depDate = trip?.departureDatetime ? new Date(trip.departureDatetime) : null;
  const arrDate = trip?.arrivalDatetime ? new Date(trip.arrivalDatetime) : null;
  const seats = Array.isArray(booking.seatNumbers) ? booking.seatNumbers : [];
  const passengers = Array.isArray(booking.passengerDetails) && booking.passengerDetails.length > 0
    ? booking.passengerDetails
    : seats.map((seat: string, idx: number) => ({
        name: idx === 0 ? customerName : `Passenger ${idx + 1}`,
        seat,
      }));

  await sendBookingConfirmationEmail({
    toEmail,
    customerName,
    bookingType: 'BUS',
    bookingId: booking.id,
    status: 'Confirmed',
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
    fareBreakdown: booking.fareBreakdown || null,
    totalAmount: Number(booking.totalAmount ?? hydrated.amount ?? 0),
    currency: hydrated.currency || 'INR',
    merchantOrderId: hydrated.merchantOrderId,
    providerTransactionId: hydrated.providerTransactionId,
    paymentMethod: hydrated.paymentMethod,
    paidAt: hydrated.paidAt,
  });
}

async function applyGatewayOutcome(payment: any, gatewayStatus: 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING', payload: Record<string, any>) {
  let seatsToRelease: { tripId: string; seatNumbers: string[] } | null = null;
  let confirmedTransition = false;
  const result = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;
    const current = await tx.payment.findUnique({ where: { id: payment.id } });
    if (!current) return payment;

    if (TERMINAL_SUCCESS_STATUSES.has(current.status)) {
      return current;
    }
    if (current.status === 'EXPIRED' && (gatewayStatus === 'FAILED' || gatewayStatus === 'CANCELLED')) {
      return current;
    }

    const errorMessage =
      gatewayStatus === 'FAILED' || gatewayStatus === 'CANCELLED'
        ? payload.error_message ||
          payload.bank_error_message ||
          payload.resp_message ||
          payload?.txn_detail?.error_message ||
          payload.status_description ||
          current.providerErrorMessage ||
          null
        : current.providerErrorMessage;

    const update: any = {
      status: gatewayStatus,
      providerTransactionId: payload.transaction_id || payload.txn_id || current.providerTransactionId,
      paymentMethod: payload.payment_method || current.paymentMethod,
      providerErrorMessage: errorMessage,
      gatewayPayload: sanitizeGatewayPayload(payload),
    };
    if (gatewayStatus === 'SUCCESS' && !current.paidAt) {
      update.paidAt = new Date();
    }

    if (gatewayStatus === 'SUCCESS') {
      const rawAmount = payload.amount ?? payload?.content?.amount;
      const rawCurrency = payload.currency ?? payload?.content?.currency;
      const rawOrderId = payload.order_id ?? payload?.content?.order_id;
      const amountMismatch =
        rawAmount != null &&
        rawAmount !== '' &&
        (isNaN(Number(rawAmount)) || Math.abs(Number(rawAmount) - Number(current.amount)) > 0.01);
      const currencyMismatch =
        rawCurrency != null &&
        String(rawCurrency).trim() !== '' &&
        String(rawCurrency).trim().toUpperCase() !== String(current.currency || 'INR').toUpperCase();
      const expectedMerchantOrderId = current.merchantOrderId ?? payment.merchantOrderId;
      const expectedProviderOrderId = current.providerOrderId ?? payment.providerOrderId;
      const orderMismatch =
        rawOrderId != null &&
        String(rawOrderId).trim() !== '' &&
        Boolean(expectedMerchantOrderId || expectedProviderOrderId) &&
        String(rawOrderId).trim() !== expectedMerchantOrderId &&
        (!expectedProviderOrderId || String(rawOrderId).trim() !== expectedProviderOrderId);

      if (amountMismatch || currencyMismatch || orderMismatch) {
        return tx.payment.update({
          where: { id: current.id },
          data: {
            ...update,
            status: 'REFUND_PENDING',
            providerErrorMessage: 'Gateway order, amount, or currency mismatch; manual verification required.',
          },
        });
      }

      if (current.busBookingId) {
        const booking = await tx.busBooking.findUnique({
          where: { id: current.busBookingId },
          select: { id: true, tripId: true, seatNumbers: true, status: true, offerCode: true, discountAmount: true },
        });
        if (!booking || booking.status !== 'Pending' || !booking.tripId) {
          return tx.payment.update({
            where: { id: current.id },
            data: {
              ...update,
              status: 'REFUND_PENDING',
              providerErrorMessage: !booking?.tripId
                ? 'Trip no longer exists; manual refund required.'
                : 'Booking is no longer pending; manual refund required.',
            },
          });
        }
        await tx.$executeRaw`SELECT 1 FROM "Trip" WHERE id = ${booking.tripId} FOR UPDATE`;
        const conflict = await tx.busBooking.findFirst({
          where: {
            id: { not: booking.id },
            tripId: booking.tripId,
            OR: [
              { status: 'Confirmed' },
              { status: 'Pending', paymentExpiresAt: { gt: new Date() } },
            ],
            seatNumbers: { hasSome: booking.seatNumbers },
          },
          select: { id: true },
        });
        if (conflict) {
          return tx.payment.update({
            where: { id: current.id },
            data: {
              ...update,
              status: 'REFUND_PENDING',
              providerErrorMessage: 'Seats were released after expiry and booked by another passenger; manual refund required.',
            },
          });
        }
        await tx.busBooking.update({ where: { id: booking.id }, data: { status: 'Confirmed', paymentExpiresAt: null } });
        await incrementOfferUsage(tx, booking.offerCode, booking.discountAmount);
        confirmedTransition = true;
        seatsToRelease = { tripId: booking.tripId, seatNumbers: booking.seatNumbers };
      }
      if (current.packageBookingId) {
        const pkgBooking = await tx.packageBooking.findUnique({
          where: { id: current.packageBookingId },
          select: { id: true, status: true, offerCode: true, discountAmount: true },
        });
        if (!pkgBooking || pkgBooking.status !== 'Pending') {
          return tx.payment.update({
            where: { id: current.id },
            data: {
              ...update,
              status: 'REFUND_PENDING',
              providerErrorMessage: 'Package booking is no longer pending; manual refund required.',
            },
          });
        }
        await tx.packageBooking.update({ where: { id: pkgBooking.id }, data: { status: 'Confirmed', paymentExpiresAt: null } });
        await incrementOfferUsage(tx, pkgBooking.offerCode, pkgBooking.discountAmount);
        confirmedTransition = true;
      }
    } else if (gatewayStatus === 'FAILED' || gatewayStatus === 'CANCELLED') {
      if (current.busBookingId) seatsToRelease = await releaseExpiredBusSeats(tx, current.busBookingId);
      if (current.packageBookingId) await cancelPendingPackageBooking(tx, current.packageBookingId);
    }

    return tx.payment.update({ where: { id: current.id }, data: update });
  });

  if (seatsToRelease) {
    await forceReleaseSeats((seatsToRelease as any).tripId, (seatsToRelease as any).seatNumbers);
  }
  if (confirmedTransition) {
    setImmediate(() => {
      void dispatchConfirmedBookingEmail(result).catch((err) => {
        console.warn('[payments] Failed to dispatch booking confirmation email:', err?.message || err);
      });
    });
  }
  return result;
}

export async function reconcilePaymentStatus(payment: any) {
  let current = payment;
  if (['PENDING', 'CREATED'].includes(current.status) && process.env.HDFC_API_KEY) {
    const orderRef = current.providerOrderId || current.merchantOrderId;
    if (orderRef) {
      try {
        const customerId = current.busBooking?.userId || current.packageBooking?.userId || undefined;
        const gatewayOrder = await getHdfcOrderStatus(orderRef, customerId);
        const reconciled = hdfcPaymentStatus(gatewayOrder.status || gatewayOrder.order_status);
        if (reconciled !== 'PENDING') {
          const updated = await applyGatewayOutcome(current, reconciled, gatewayOrder);
          return await withPaymentDetails(updated);
        }
      } catch {
        // Fall through to expiry check if HDFC lookup fails
      }
    }
  }
  current = await expirePayment(current);
  return await withPaymentDetails(current);
}

let lastSweepAtMs = 0;
let inFlightSweepPromise: Promise<void> | null = null;
const SWEEP_COOLDOWN_MS = 15_000;

async function runExpireOverduePendingPayments() {
  const sweepCutoff = new Date(Date.now() - SWEEP_GRACE_MS);
  const overduePayments = await prisma.payment.findMany({
    where: {
      status: { in: ['CREATED', 'PENDING'] },
      expiresAt: { lte: sweepCutoff },
    },
    orderBy: { expiresAt: 'asc' },
    take: 50,
  });

  // Process overdue gateway checks in bounded batches to eliminate serial N+1 latency
  for (let i = 0; i < overduePayments.length; i += 5) {
    const batch = overduePayments.slice(i, i + 5);
    await Promise.allSettled(
      batch.map(async (payment) => {
        if (payment.status === 'PENDING' && payment.providerOrderId && process.env.HDFC_API_KEY) {
          try {
            const gatewayOrder = await getHdfcOrderStatus(payment.providerOrderId);
            const reconciled = hdfcPaymentStatus(gatewayOrder.status || gatewayOrder.order_status);
            if (reconciled !== 'PENDING') {
              await applyGatewayOutcome(payment, reconciled, gatewayOrder);
              return;
            }
          } catch {
            // Fall through to expirePayment if gateway status lookup fails
          }
        }
        await expirePayment(payment).catch(() => null);
      })
    );
  }

  const overdueBusBookings = await prisma.busBooking.findMany({
    where: { status: 'Pending', paymentExpiresAt: { lte: sweepCutoff } },
    select: { id: true, tripId: true, seatNumbers: true },
    orderBy: { paymentExpiresAt: 'asc' },
    take: 50,
  });

  if (overdueBusBookings.length > 0) {
    // Group overdue bookings by tripId so each affected Trip row is updated once instead of N+1 transactions
    const byTrip = new Map<string, { bookingIds: string[]; seatNumbers: string[] }>();
    for (const b of overdueBusBookings) {
      if (!b.tripId) continue;
      const entry = byTrip.get(b.tripId) || { bookingIds: [], seatNumbers: [] };
      entry.bookingIds.push(b.id);
      if (Array.isArray(b.seatNumbers)) entry.seatNumbers.push(...b.seatNumbers);
      byTrip.set(b.tripId, entry);
    }

    for (const [tripId, group] of byTrip.entries()) {
      const released = await prisma
        .$transaction(async (tx) => {
          const updated = await tx.busBooking.updateMany({
            where: { id: { in: group.bookingIds }, status: 'Pending' },
            data: { status: 'Cancelled', paymentExpiresAt: null },
          });
          if (updated.count === 0) return false;
          if (group.seatNumbers.length > 0) {
            const trip = await tx.trip.findUnique({ where: { id: tripId }, select: { seatStatuses: true } });
            if (trip?.seatStatuses) {
              const currentStatuses = toSeatStatusMap(trip.seatStatuses);
              if (clearSeatGenderMarkers(currentStatuses, group.seatNumbers)) {
                await tx.trip.update({ where: { id: tripId }, data: { seatStatuses: currentStatuses } });
              }
            }
          }
          return true;
        })
        .catch(() => false);
      if (released && group.seatNumbers.length > 0) {
        await forceReleaseSeats(tripId, Array.from(new Set(group.seatNumbers))).catch(() => null);
      }
    }
  }

  await prisma.packageBooking.updateMany({
    where: { status: 'Pending', paymentExpiresAt: { lte: sweepCutoff } },
    data: { status: 'Cancelled', paymentExpiresAt: null },
  }).catch(() => null);
}

export async function expireOverduePendingPayments() {
  if (process.env.NODE_ENV === 'test') {
    await runExpireOverduePendingPayments();
    return;
  }
  if (inFlightSweepPromise) {
    await inFlightSweepPromise;
    return;
  }
  if (Date.now() - lastSweepAtMs < SWEEP_COOLDOWN_MS) {
    return;
  }
  inFlightSweepPromise = runExpireOverduePendingPayments()
    .then(() => {
      lastSweepAtMs = Date.now();
    })
    .catch((err) => {
      if (isDbPoolExhaustedError(err)) {
        console.warn('[expiry-sweep] Deferred due to DB connection pool saturation.');
        return;
      }
      throw err;
    })
    .finally(() => {
      inFlightSweepPromise = null;
    });
  await inFlightSweepPromise;
}

router.post('/sessions', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const bookingType = req.body.bookingType === 'PACKAGE' ? 'PACKAGE' : req.body.bookingType === 'BUS' ? 'BUS' : null;
    const bookingId = String(req.body.bookingId || '');
    const idempotencyKey = String(req.body.idempotencyKey || req.headers['idempotency-key'] || '');
    if (!bookingType || !bookingId || !idempotencyKey) return sendError(res, 'bookingType, bookingId, and idempotencyKey are required.', 400);

    const sessionSetup = await prisma.$transaction(async (tx) => {
      if (bookingType === 'BUS') {
        await tx.$executeRaw`SELECT 1 FROM "BusBooking" WHERE id = ${bookingId} FOR UPDATE`;
      } else {
        await tx.$executeRaw`SELECT 1 FROM "PackageBooking" WHERE id = ${bookingId} FOR UPDATE`;
      }

      const booking = bookingType === 'BUS'
        ? await tx.busBooking.findUnique({ where: { id: bookingId }, include: { user: true } })
        : await tx.packageBooking.findUnique({ where: { id: bookingId }, include: { user: true } });
      if (!booking || booking.userId !== req.user!.id) {
        return { error: { status: 404, message: 'Booking not found.' } };
      }
      if (booking.status !== 'Pending' || (booking.paymentExpiresAt && booking.paymentExpiresAt <= new Date())) {
        return { error: { status: 409, message: 'This booking is no longer available for payment.' } };
      }

      const existing = await tx.payment.findUnique({ where: { idempotencyKey } });
      if (existing) {
        if ((existing.busBookingId || existing.packageBookingId) !== bookingId) {
          return { error: { status: 409, message: 'Idempotency key was already used for another booking.' } };
        }
        return { existing };
      }

      const activePayment = await tx.payment.findFirst({
        where: bookingType === 'BUS'
          ? { busBookingId: bookingId, status: { in: ['CREATED', 'PENDING'] }, expiresAt: { gt: new Date() } }
          : { packageBookingId: bookingId, status: { in: ['CREATED', 'PENDING'] }, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (activePayment) {
        const existingCheckout = (activePayment.gatewayPayload as any)?.checkout;
        if (activePayment.status === 'PENDING' && existingCheckout?.checkoutUrl) {
          return { reuse: activePayment, checkout: existingCheckout };
        }
        return { error: { status: 409, message: 'Payment session is already being initialized. Please wait a moment.' } };
      }

      const expiresAt = new Date(Math.min(booking.paymentExpiresAt?.getTime() || Date.now() + PAYMENT_WINDOW_MS, Date.now() + PAYMENT_WINDOW_MS));
      const payment = await tx.payment.create({
        data: {
          bookingType,
          ...(bookingType === 'BUS' ? { busBookingId: bookingId } : { packageBookingId: bookingId }),
          merchantOrderId: merchantOrderId(bookingType, bookingId),
          idempotencyKey,
          amount: booking.totalAmount,
          expiresAt,
        },
      });
      return { booking, payment };
    });

    if ('error' in sessionSetup && sessionSetup.error) {
      return sendError(res, sessionSetup.error.message, sessionSetup.error.status);
    }
    if ('existing' in sessionSetup && sessionSetup.existing) {
      const current = await expirePayment(sessionSetup.existing);
      if (current.status === 'EXPIRED') return sendError(res, 'Payment session expired. Please start a new booking.', 409);
      if (current.status === 'FAILED') return sendError(res, 'Previous payment attempt failed. Please retry payment.', 409);
      if (current.status === 'CANCELLED') return sendError(res, 'Payment attempt was cancelled. Please retry payment.', 409);
      if (TERMINAL_SUCCESS_STATUSES.has(current.status)) {
        return sendError(res, 'Payment has already been processed for this booking.', 409);
      }
      return res.status(200).json({ success: true, payment: current, checkout: (current.gatewayPayload as any)?.checkout || null });
    }
    if ('reuse' in sessionSetup && sessionSetup.reuse) {
      return res.status(200).json({ success: true, payment: sessionSetup.reuse, checkout: sessionSetup.checkout });
    }

    const { booking, payment } = sessionSetup as { booking: any; payment: any };

    try {
      const checkout = await createHdfcCheckoutSession({
        merchantOrderId: payment.merchantOrderId,
        returnPaymentId: payment.id,
        amount: Number(booking.totalAmount),
        customerId: booking.userId,
        customerEmail: booking.user.email,
        customerPhone: booking.user.phone,
        description: `${bookingType === 'BUS' ? 'Bus ticket' : 'Tour package'} booking ${bookingId}`,
      });
      const updated = await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'PENDING',
          providerOrderId: checkout.providerOrderId,
          checkoutSessionId: checkout.sessionId,
          gatewayPayload: { checkout: { checkoutUrl: checkout.checkoutUrl, sessionId: checkout.sessionId }, response: checkout.payload },
        },
      });
      return res.status(201).json({ success: true, payment: updated, checkout: { checkoutUrl: checkout.checkoutUrl, sessionId: checkout.sessionId, orderId: checkout.providerOrderId } });
    } catch (err: any) {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: 'FAILED', providerErrorCode: err.code || null, providerErrorMessage: err.message },
      });
      return sendError(res, 'Unable to start the HDFC payment session. Please try again.', 502);
    }
  } catch (err) {
    console.error('[payments/sessions]', err);
    return sendError(res, 'Failed to create payment session.', 500);
  }
});

router.all('/hdfc-return', (req: Request, res: Response) => {
  const baseReturnUrl =
    process.env.HDFC_FRONTEND_RETURN_URL ||
    `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '')}/payment/return`;
  const params = new URLSearchParams();
  const paymentId = req.query.payment_id || req.body?.payment_id;
  const orderId = req.query.order_id || req.query.orderId || req.body?.order_id || req.body?.orderId;
  if (paymentId) params.set('payment_id', String(paymentId));
  if (orderId) params.set('order_id', String(orderId));
  const sep = baseReturnUrl.includes('?') ? '&' : '?';
  const target = params.toString() ? `${baseReturnUrl}${sep}${params.toString()}` : baseReturnUrl;
  return res.redirect(303, target);
});

router.get('/by-order/:orderId', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = String(req.params.orderId || '').trim();
    if (!orderId) return sendError(res, 'Order ID is required.', 400);
    let payment: any = await prisma.payment.findFirst({
      where: { OR: [{ merchantOrderId: orderId }, { providerOrderId: orderId }] },
      include: paymentInclude,
    });
    if (!payment) return sendError(res, 'Payment not found.', 404);
    const ownerId = payment.busBooking?.userId || payment.packageBooking?.userId;
    if (ownerId !== req.user!.id && !['ADMIN', 'SUPER_ADMIN'].includes(req.user!.role)) return sendError(res, 'Access denied.', 403);
    payment = await reconcilePaymentStatus(payment);
    return res.json({ success: true, payment });
  } catch (err) {
    console.error('[payments/by-order/:orderId]', err);
    return sendError(res, 'Failed to get payment status.', 500);
  }
});

router.get('/:id', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    let payment: any = await prisma.payment.findUnique({
      where: { id: String(req.params.id) },
      include: paymentInclude,
    });
    if (!payment) return sendError(res, 'Payment not found.', 404);
    const ownerId = payment.busBooking?.userId || payment.packageBooking?.userId;
    if (ownerId !== req.user!.id && !['ADMIN', 'SUPER_ADMIN'].includes(req.user!.role)) return sendError(res, 'Access denied.', 403);
    payment = await reconcilePaymentStatus(payment);
    return res.json({ success: true, payment });
  } catch (err) {
    console.error('[payments/:id]', err);
    return sendError(res, 'Failed to get payment status.', 500);
  }
});

router.post('/:id/cancel', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const payment: any = await prisma.payment.findUnique({
      where: { id: String(req.params.id) },
      include: paymentInclude,
    });
    if (!payment) return sendError(res, 'Payment not found.', 404);
    const ownerId = payment.busBooking?.userId || payment.packageBooking?.userId;
    if (ownerId !== req.user!.id && !['ADMIN', 'SUPER_ADMIN'].includes(req.user!.role)) {
      return sendError(res, 'Access denied.', 403);
    }

    // Reconcile with HDFC first so a payment that just succeeded is never cancelled
    const reconciled = await reconcilePaymentStatus(payment);
    if (!['CREATED', 'PENDING'].includes(reconciled.status)) {
      return res.json({ success: true, payment: reconciled });
    }

    const cancelReason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : 'Payment cancelled or not completed on HDFC gateway.';

    let seatsToRelease: { tripId: string; seatNumbers: string[] } | null = null;
    const cancelled = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;
      const current = await tx.payment.findUnique({ where: { id: payment.id } });
      if (!current || !['CREATED', 'PENDING'].includes(current.status)) {
        return current;
      }

      if (current.busBookingId) {
        seatsToRelease = await releaseExpiredBusSeats(tx, current.busBookingId);
      }
      if (current.packageBookingId) {
        await cancelPendingPackageBooking(tx, current.packageBookingId);
      }

      await tx.paymentEvent.create({
        data: {
          paymentId: current.id,
          eventType: 'client_return_cancelled',
          verified: false,
          payload: { reason: cancelReason },
        },
      });

      return tx.payment.update({
        where: { id: current.id },
        data: {
          status: 'CANCELLED',
          providerErrorMessage: cancelReason,
        },
      });
    });

    if (seatsToRelease) {
      await forceReleaseSeats((seatsToRelease as any).tripId, (seatsToRelease as any).seatNumbers);
    }

    const hydrated = await withPaymentDetails(cancelled);
    return res.json({ success: true, payment: hydrated });
  } catch (err) {
    console.error('[payments/:id/cancel]', err);
    return sendError(res, 'Failed to cancel unverified payment.', 500);
  }
});

export async function processHdfcWebhook(rawBody: Buffer, headers: Request['headers']) {
  const signature = String(
    headers['x-hdfc-signature'] || headers['x-juspay-signature'] || headers['x-signature'] || headers['signature'] || ''
  );
  if (!verifyHdfcWebhook(rawBody, signature)) return { accepted: false, status: 401, message: 'Invalid webhook signature.' };
  let payload: Record<string, any>;
  const rawText = rawBody.toString('utf8') || '';
  const contentType = String(headers['content-type'] || '').toLowerCase();
  try {
    if (contentType.includes('application/x-www-form-urlencoded')) {
      payload = Object.fromEntries(new URLSearchParams(rawText).entries());
    } else {
      payload = JSON.parse(rawText || '{}');
    }
  } catch {
    return { accepted: false, status: 400, message: 'Malformed webhook payload.' };
  }
  const orderId = String(
    payload.order_id ||
      payload.orderId ||
      payload?.content?.order_id ||
      payload?.content?.order?.order_id ||
      ''
  );
  if (!orderId) return { accepted: false, status: 400, message: 'Missing order identifier.' };
  const payment = await prisma.payment.findFirst({ where: { OR: [{ merchantOrderId: orderId }, { providerOrderId: orderId }] } });
  if (!payment) return { accepted: false, status: 404, message: 'Unknown payment order.' };

  const eventId = String(payload.event_id || payload.id || crypto.createHash('sha256').update(rawBody).digest('hex'));
  try {
    await prisma.paymentEvent.create({ data: { paymentId: payment.id, providerEventId: eventId, eventType: String(payload.event_name || payload.event_type || payload.status || 'payment_event'), verified: true, payload: sanitizeGatewayPayload(payload) } });
  } catch (err: any) {
    if (err.code === 'P2002') return { accepted: true, status: 200, message: 'Duplicate webhook ignored.' };
    throw err;
  }

  const status = hdfcPaymentStatus(
    payload.status ||
      payload.order_status ||
      payload?.content?.status ||
      payload?.content?.order?.status ||
      payload.event_name
  );
  await applyGatewayOutcome(payment, status, payload);
  return { accepted: true, status: 200, message: 'Webhook processed.' };
}

export default router;
