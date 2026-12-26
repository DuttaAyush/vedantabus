import { Router, Request, Response } from 'express';
import { prisma } from '../../prisma';
import { sendSuccess, sendError } from '../../utils/response';
import { invalidateCatalogCache } from '../../utils/catalogCache';

const router = Router();

// ── GET /api/admin/offers ─────────────────────────────────────────
// All offers (including expired/inactive/used-up — admin sees everything)
router.get('/', async (_req: Request, res: Response) => {
  try {
    const offers = await prisma.offer.findMany({
      orderBy: { validUntil: 'desc' },
    });
    const now = new Date();
    const formatted = offers.map((o) => {
      const isDateExpired = new Date(o.validUntil) < now;
      const isExhausted = o.usageCount >= o.maxUsage;
      const derivedStatus = !o.isActive ? 'Inactive' : isDateExpired ? 'Expired' : isExhausted ? 'Used Up' : 'Active';
      return {
        ...o,
        maxDiscountAmount: Number(o.maxDiscountAmount),
        minBookingAmount: Number((o as any).minBookingAmount || 0),
        totalDiscountGiven: Number(o.totalDiscountGiven),
        derivedStatus,
      };
    });
    const totalRedemptions = formatted.reduce((sum, o) => sum + o.usageCount, 0);
    const totalDiscountGiven = formatted.reduce((sum, o) => sum + o.totalDiscountGiven, 0);
    const topOffer = [...formatted].sort((a, b) => b.usageCount - a.usageCount)[0] || null;

    return sendSuccess(res, {
      offers: formatted,
      stats: {
        activeCount: formatted.filter((o) => o.derivedStatus === 'Active').length,
        totalRedemptions,
        totalDiscountGiven,
        topPerformingCode: topOffer && topOffer.usageCount > 0 ? topOffer.code : (formatted[0]?.code || '—'),
        topPerformingCount: topOffer ? topOffer.usageCount : 0,
      },
    });
  } catch (err) {
    console.error('[admin/offers GET]', err);
    return sendError(res, 'Failed to fetch offers.', 500);
  }
});

// ── POST /api/admin/offers ────────────────────────────────────────
router.post('/', async (req: Request, res: Response) => {
  try {
    const {
      code,
      description,
      discountPercentage,
      maxDiscountAmount,
      minBookingAmount,
      validUntil,
      applicableOn,
      maxUsage,
      isHidden,
    } = req.body;

    if (!code || !validUntil) {
      return sendError(res, 'code and validUntil are required.', 400);
    }

    const rawPct = discountPercentage === undefined || discountPercentage === null || String(discountPercentage).trim() === ''
      ? 0
      : Number(discountPercentage);
    if (!Number.isFinite(rawPct) || rawPct < 0 || rawPct > 100) {
      return sendError(res, 'discountPercentage must be between 0 and 100.', 400);
    }

    const maxAmt = maxDiscountAmount === undefined || maxDiscountAmount === null || String(maxDiscountAmount).trim() === ''
      ? 0
      : Number(maxDiscountAmount);
    if (!Number.isFinite(maxAmt) || maxAmt < 0) {
      return sendError(res, 'maxDiscountAmount must be 0 or greater.', 400);
    }

    if (Math.round(rawPct) <= 0 && maxAmt <= 0) {
      return sendError(res, 'Please enter at least a discount percentage or a maximum discount amount.', 400);
    }

    const minBookingAmt =
      minBookingAmount === undefined || minBookingAmount === null || String(minBookingAmount).trim() === ''
        ? 0
        : Number(minBookingAmount);
    if (!Number.isFinite(minBookingAmt) || minBookingAmt < 0) {
      return sendError(res, 'minBookingAmount must be 0 or greater.', 400);
    }

    const expiry = new Date(validUntil);
    if (isNaN(expiry.getTime()) || expiry <= new Date()) {
      return sendError(res, 'validUntil must be a valid future date.', 400);
    }

    const existing = await prisma.offer.findUnique({ where: { code: code.trim().toUpperCase() } });
    if (existing) return sendError(res, 'An offer with this code already exists.', 409);

    const normalizedScope = ['ALL', 'BUS', 'PACKAGE'].includes(String(applicableOn || '').toUpperCase())
      ? String(applicableOn).toUpperCase()
      : 'ALL';
    const cleanDescription = description !== undefined && description !== null && String(description).trim()
      ? String(description).trim()
      : null;

    const offer = await prisma.offer.create({
      data: {
        code:               code.trim().toUpperCase(),
        description:        cleanDescription,
        discountPercentage: Math.round(rawPct),
        maxDiscountAmount:  maxAmt,
        minBookingAmount:   minBookingAmt,
        validUntil:         expiry,
        isActive:           true,
        isHidden:           Boolean(isHidden),
        applicableOn:       normalizedScope,
        maxUsage:           Math.max(1, Number(maxUsage) || 500),
      },
    });

    invalidateCatalogCache('offers:');
    invalidateCatalogCache('homepage:');
    return sendSuccess(res, offer, 'Offer created.', 201);
  } catch (err) {
    console.error('[admin/offers POST]', err);
    return sendError(res, 'Failed to create offer.', 500);
  }
});

// ── PATCH /api/admin/offers/:id ───────────────────────────────────
router.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const {
      code,
      description,
      discountPercentage,
      maxDiscountAmount,
      minBookingAmount,
      validUntil,
      applicableOn,
      maxUsage,
      isActive,
      isHidden,
    } = req.body;

    const offer = await prisma.offer.findUnique({ where: { id } });
    if (!offer) return sendError(res, 'Offer not found.', 404);

    let normalizedCode: string | undefined;
    if (code !== undefined) {
      normalizedCode = String(code).trim().toUpperCase();
      if (!normalizedCode) {
        return sendError(res, 'Offer code cannot be empty.', 400);
      }
      if (normalizedCode !== offer.code) {
        const duplicate = await prisma.offer.findUnique({ where: { code: normalizedCode } });
        if (duplicate) {
          return sendError(res, 'An offer with this code already exists.', 409);
        }
      }
    }

    let nextDiscountPct: number | undefined;
    if (discountPercentage !== undefined) {
      const pct = discountPercentage === null || String(discountPercentage).trim() === '' ? 0 : Number(discountPercentage);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        return sendError(res, 'discountPercentage must be between 0 and 100.', 400);
      }
      nextDiscountPct = Math.round(pct);
    }

    let nextMaxAmt: number | undefined;
    if (maxDiscountAmount !== undefined) {
      const maxAmt = maxDiscountAmount === null || String(maxDiscountAmount).trim() === '' ? 0 : Number(maxDiscountAmount);
      if (!Number.isFinite(maxAmt) || maxAmt < 0) {
        return sendError(res, 'maxDiscountAmount must be 0 or greater.', 400);
      }
      nextMaxAmt = maxAmt;
    }

    const effectivePct = nextDiscountPct !== undefined ? nextDiscountPct : offer.discountPercentage;
    const effectiveMax = nextMaxAmt !== undefined ? nextMaxAmt : Number(offer.maxDiscountAmount || 0);
    if (effectivePct <= 0 && effectiveMax <= 0) {
      return sendError(res, 'Please enter at least a discount percentage or a maximum discount amount.', 400);
    }

    let nextMinBooking: number | undefined;
    if (minBookingAmount !== undefined) {
      const minAmt = minBookingAmount === null || String(minBookingAmount).trim() === '' ? 0 : Number(minBookingAmount);
      if (!Number.isFinite(minAmt) || minAmt < 0) {
        return sendError(res, 'minBookingAmount must be 0 or greater.', 400);
      }
      nextMinBooking = minAmt;
    }

    let parsedValidUntil: Date | undefined;
    if (validUntil !== undefined) {
      parsedValidUntil = new Date(validUntil);
      if (isNaN(parsedValidUntil.getTime())) {
        return sendError(res, 'validUntil must be a valid date.', 400);
      }
    }

    let normalizedScope: string | undefined;
    if (applicableOn !== undefined) {
      const upper = String(applicableOn).trim().toUpperCase();
      if (!['ALL', 'BUS', 'PACKAGE'].includes(upper)) {
        return sendError(res, 'applicableOn must be ALL, BUS, or PACKAGE.', 400);
      }
      normalizedScope = upper;
    }

    if (maxUsage !== undefined) {
      const limit = Number(maxUsage);
      if (!Number.isInteger(limit) || limit < 1) {
        return sendError(res, 'maxUsage must be a positive integer.', 400);
      }
    }

    const cleanDescription =
      description === undefined
        ? undefined
        : description !== null && String(description).trim()
        ? String(description).trim()
        : null;

    const updated = await prisma.offer.update({
      where: { id },
      data: {
        ...(normalizedCode !== undefined && { code: normalizedCode }),
        ...(cleanDescription !== undefined && { description: cleanDescription }),
        ...(nextDiscountPct !== undefined && { discountPercentage: nextDiscountPct }),
        ...(nextMaxAmt !== undefined && { maxDiscountAmount: nextMaxAmt }),
        ...(nextMinBooking !== undefined && { minBookingAmount: nextMinBooking }),
        ...(parsedValidUntil !== undefined && { validUntil: parsedValidUntil }),
        ...(normalizedScope !== undefined && { applicableOn: normalizedScope }),
        ...(maxUsage !== undefined && { maxUsage: Number(maxUsage) }),
        ...(typeof isActive === 'boolean' && { isActive }),
        ...(typeof isHidden === 'boolean' && { isHidden }),
      },
    });

    invalidateCatalogCache('offers:');
    invalidateCatalogCache('homepage:');
    return sendSuccess(res, updated, 'Offer updated.');
  } catch (err) {
    console.error('[admin/offers/:id PATCH]', err);
    return sendError(res, 'Failed to update offer.', 500);
  }
});

// ── DELETE /api/admin/offers/:id ──────────────────────────────────
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const offer = await prisma.offer.findUnique({ where: { id } });
    if (!offer) return sendError(res, 'Offer not found.', 404);

    await prisma.offer.delete({ where: { id } });
    invalidateCatalogCache('offers:');
    invalidateCatalogCache('homepage:');
    return sendSuccess(res, null, 'Offer deleted.');
  } catch (err) {
    console.error('[admin/offers/:id DELETE]', err);
    return sendError(res, 'Failed to delete offer.', 500);
  }
});

export default router;
