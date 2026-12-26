interface CancelPaymentOptions {
  bookingType: 'BUS' | 'PACKAGE';
  bookingId: string;
}

interface RefundNotificationOptions extends CancelPaymentOptions {
  userId: string;
  amount: number;
  reason?: string;
}

/**
 * Closes any open CREATED/PENDING HDFC payment attempts when a user cancels an unpaid booking.
 */
export async function closeOpenPaymentsForCancelledBooking(tx: any, opts: CancelPaymentOptions) {
  await tx.payment.updateMany({
    where: {
      ...(opts.bookingType === 'BUS' ? { busBookingId: opts.bookingId } : { packageBookingId: opts.bookingId }),
      status: { in: ['CREATED', 'PENDING'] },
    },
    data: {
      status: 'CANCELLED',
      providerErrorMessage: 'Booking cancelled by customer before payment completion.',
    },
  });
}

/**
 * Notifies admins via a SupportTicket when a user cancels an already-paid booking.
 * Never triggers an automatic HDFC refund; only admins may initiate refunds.
 */
export async function createCancellationRefundRequestTicket(tx: any, opts: RefundNotificationOptions) {
  const subject = `Manual Refund Request — ${opts.bookingType === 'BUS' ? 'Bus' : 'Package'} Booking #${opts.bookingId}`;

  const existing = await tx.supportTicket.findFirst({
    where: {
      userId: opts.userId,
      subject,
      status: { in: ['Open', 'In_Progress'] },
    },
    select: { id: true },
  });
  if (existing) return existing;

  const latestPaid = await tx.payment.findFirst({
    where: {
      ...(opts.bookingType === 'BUS' ? { busBookingId: opts.bookingId } : { packageBookingId: opts.bookingId }),
      status: { in: ['SUCCESS', 'REFUND_PENDING'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, merchantOrderId: true, providerTransactionId: true, amount: true },
  });

  const cleanReason = String(opts.reason || 'Customer requested cancellation').trim().slice(0, 300);
  const amountInr = Number(latestPaid?.amount ?? opts.amount ?? 0).toLocaleString('en-IN');
  const lines = [
    `Booking #${opts.bookingId} (${opts.bookingType}) was cancelled by the customer and requires admin refund review.`,
    `Paid Amount: ₹${amountInr}`,
    ...(latestPaid
      ? [
          `Order Ref: ${latestPaid.merchantOrderId}`,
          ...(latestPaid.providerTransactionId ? [`HDFC Txn: ${latestPaid.providerTransactionId}`] : []),
          `Payment ID: ${latestPaid.id}`,
        ]
      : []),
    `Customer Reason: ${cleanReason}`,
    `Action Required: Review booking in Admin Panel and use "Issue Full Refund" if eligible.`,
  ];

  return tx.supportTicket.create({
    data: {
      userId: opts.userId,
      subject,
      message: lines.join('\n'),
      status: 'Open',
    },
  });
}
