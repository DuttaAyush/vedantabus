import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { sendSuccess, sendError } from '../utils/response';

const router = Router();

// ── GET /api/offers ───────────────────────────────────────────────
// Public — all currently active, valid, and unexhausted offers
router.get('/', async (req: Request, res: Response) => {
  try {
    const bookingType = req.query.type ? String(req.query.type).toUpperCase() : null;
    const offers = await prisma.offer.findMany({
      where: {
        isActive: true,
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
        discountPercentage: o.discountPercentage,
        maxDiscountAmount: Number(o.maxDiscountAmount),
        validUntil: o.validUntil,
        applicableOn: o.applicableOn,
        maxUsage: o.maxUsage,
        usageCount: o.usageCount,
      }));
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
    const { code, bookingType } = req.body;

    if (!code || typeof code !== 'string') {
      return sendError(res, 'Offer code is required.', 400);
    }

    const offer = await prisma.offer.findUnique({
      where: { code: code.trim().toUpperCase() },
    });

    if (!offer || !offer.isActive || new Date(offer.validUntil) < new Date()) {
      return sendError(res, 'Invalid or expired offer code.', 400);
    }
    if (offer.usageCount >= offer.maxUsage) {
      return sendError(res, 'This offer code has reached its maximum redemption limit.', 400);
    }
    const normalizedType = bookingType ? String(bookingType).toUpperCase() : null;
    if (normalizedType && offer.applicableOn !== 'ALL' && offer.applicableOn !== normalizedType) {
      return sendError(res, `This offer code is only valid for ${offer.applicableOn.toLowerCase()} bookings.`, 400);
    }

    return sendSuccess(res, {
      code:               offer.code,
      discountPercentage: offer.discountPercentage,
      maxDiscountAmount:  Number(offer.maxDiscountAmount),
      validUntil:         offer.validUntil,
      applicableOn:       offer.applicableOn,
    }, 'Offer code is valid.');
  } catch (err) {
    console.error('[offers/validate]', err);
    return sendError(res, 'Failed to validate offer code.', 500);
  }
});

export default router;
