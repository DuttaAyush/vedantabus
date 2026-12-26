export interface OfferEvaluationResult {
  eligible: boolean;
  reason?: string;
  discountAmount: number;
  discountedSubtotal: number;
}

/**
 * Evaluates offer eligibility and computes a non-negative discount.
 * When offer.discountPercentage === 0 (admin left percentage blank),
 * offer.maxDiscountAmount is treated as a flat rupee discount.
 */
export function evaluateOfferDiscount(
  offer: {
    isActive: boolean;
    validUntil: Date | string;
    usageCount: number;
    maxUsage: number;
    applicableOn: string;
    discountPercentage: number;
    maxDiscountAmount: any;
    minBookingAmount?: any;
  } | null,
  bookingType: 'BUS' | 'PACKAGE' | null,
  subtotal: number,
  roundPercentage = true
): OfferEvaluationResult {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  if (!offer || !offer.isActive || new Date(offer.validUntil) < new Date()) {
    return { eligible: false, reason: 'Invalid or expired offer code.', discountAmount: 0, discountedSubtotal: safeSubtotal };
  }
  if (offer.usageCount >= offer.maxUsage) {
    return { eligible: false, reason: 'This offer code has reached its maximum redemption limit.', discountAmount: 0, discountedSubtotal: safeSubtotal };
  }
  if (bookingType && offer.applicableOn !== 'ALL' && offer.applicableOn !== bookingType) {
    return { eligible: false, reason: `This offer code is only valid for ${offer.applicableOn.toLowerCase()} bookings.`, discountAmount: 0, discountedSubtotal: safeSubtotal };
  }

  const minBooking = Math.max(0, Number(offer.minBookingAmount || 0));
  if (minBooking > 0 && safeSubtotal < minBooking) {
    return {
      eligible: false,
      reason: `Minimum booking amount of ₹${minBooking.toLocaleString('en-IN')} is required for this coupon.`,
      discountAmount: 0,
      discountedSubtotal: safeSubtotal,
    };
  }

  const maxCap = Math.max(0, Number(offer.maxDiscountAmount || 0));
  const pct = Number(offer.discountPercentage || 0);
  if (pct <= 0 && maxCap <= 0) {
    return { eligible: false, reason: 'Invalid offer configuration.', discountAmount: 0, discountedSubtotal: safeSubtotal };
  }

  const rawDiscount =
    pct > 0
      ? roundPercentage
        ? Math.round((safeSubtotal * pct) / 100)
        : (safeSubtotal * pct) / 100
      : maxCap;

  const cappedByMax = pct > 0 && maxCap > 0 ? Math.min(Math.max(0, rawDiscount), maxCap) : Math.max(0, rawDiscount);
  const discountAmount = Math.min(cappedByMax, safeSubtotal);
  const discountedSubtotal = Math.max(0, Math.round((safeSubtotal - discountAmount) * 100) / 100);

  return {
    eligible: true,
    discountAmount,
    discountedSubtotal,
  };
}
