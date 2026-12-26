import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { sendSuccess, sendError } from '../utils/response';
import { getCatalogCache, setCatalogCache } from '../utils/catalogCache';
import { evaluateOfferDiscount } from '../utils/offerPricing';

const router = Router();

// ── GET /api/offers ───────────────────────────────────────────────
// Public — all currently active, valid, and unexhausted offers
router.get('/', async (req: Request, res: Response) => {
  try {
    const bookingType = req.query.type ? String(req.query.type).toUpperCase() : null;
    const cacheKey = `offers:list:${bookingType || 'ALL'}`;
    const cached = getCatalogCache<any[]>(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
      return sendSuccess(res, cached);
    }

    const offers = await prisma.offer.findMany({
      where: {
        isActive: true,
        isHidden: false,
        validUntil: { gte: new Date() },
        ...(bookingType === 'BUS' || bookingType === 'PACKAGE'
          ? { applicableOn: { in: ['ALL', bookingType] } }
          : {}),
      },
      orderBy: { validUntil: 'asc' },
    });
    const available = offers
      .filter((o) => o.usageCount < o.maxUsage)
      .map((o) => ({
        id: o.id,
        code: o.code,
        description: (o as any).description || null,
        discountPercentage: o.discountPercentage,
        maxDiscountAmount: Number(o.maxDiscountAmount),
        minBookingAmount: Number((o as any).minBookingAmount || 0),
        validUntil: o.validUntil,
        applicableOn: o.applicableOn,
        maxUsage: o.maxUsage,
        usageCount: o.usageCount,
      }));
    setCatalogCache(cacheKey, available, 30_000);
    res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    return sendSuccess(res, available);
  } catch (err) {
    console.error('[offers GET]', err);
    return sendError(res, 'Failed to fetch offers.', 500);
  }
});

// ── POST /api/offers/validate ─────────────────────────────────────
// Public — validate a promo code at checkout
router.post('/validate', async (req: Request, res: Response) => {
  try {
    const { code, bookingType, subtotal, bookingAmount } = req.body;

    if (!code || typeof code !== 'string') {
      return sendError(res, 'Offer code is required.', 400);
    }

    const offer = await prisma.offer.findUnique({
      where: { code: code.trim().toUpperCase() },
    });

    const normalizedType = bookingType ? String(bookingType).toUpperCase() : null;
    const typedBooking = normalizedType === 'BUS' || normalizedType === 'PACKAGE' ? normalizedType : null;
    const checkSubtotal = subtotal !== undefined ? Number(subtotal) : bookingAmount !== undefined ? Number(bookingAmount) : undefined;

    if (normalizedType && typedBooking === null) {
      return sendError(res, `This offer code is only valid for ${normalizedType.toLowerCase()} bookings.`, 400);
    }

    const evalResult = evaluateOfferDiscount(
      offer,
      typedBooking,
      checkSubtotal !== undefined && !isNaN(checkSubtotal) ? checkSubtotal : Number.MAX_SAFE_INTEGER
    );
    if (!evalResult.eligible || !offer) {
      return sendError(res, evalResult.reason || 'Invalid or expired offer code.', 400);
    }

    return sendSuccess(res, {
      code:               offer.code,
      description:        (offer as any).description || null,
      discountPercentage: offer.discountPercentage,
      maxDiscountAmount:  Number(offer.maxDiscountAmount),
      minBookingAmount:   Number((offer as any).minBookingAmount || 0),
      validUntil:         offer.validUntil,
      applicableOn:       offer.applicableOn,
      ...(checkSubtotal !== undefined && !isNaN(checkSubtotal) ? { discountAmount: evalResult.discountAmount } : {}),
    }, 'Offer code is valid.');
  } catch (err) {
    console.error('[offers/validate]', err);
    return sendError(res, 'Failed to validate offer code.', 500);
  }
});

export default router;
