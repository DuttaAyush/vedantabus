import { Router, Request, Response } from 'express';
import { prisma } from '../prisma';
import { authenticateJWT, AuthRequest } from '../middleware/auth';
import { sendSuccess, sendError } from '../utils/response';
import { evaluateOfferDiscount } from '../utils/offerPricing';
import { getCatalogCache, setCatalogCache } from '../utils/catalogCache';
import { resolvePublicImageUrl } from '../utils/imageProcessor';
import { closeOpenPaymentsForCancelledBooking, createCancellationRefundRequestTicket } from '../utils/refundNotification';

const router = Router();



const VALID_PACKAGE_CATEGORIES = ['Domestic', 'International', 'Spiritual'] as const;

async function resolveTourPackage(idOrSlug: string) {
  const raw = String(idOrSlug || '').trim();
  if (!raw) return null;
  return prisma.tourPackage.findFirst({
    where: {
      OR: [
        { id: raw },
        { itinerary: { path: ['id'], equals: raw } },
      ],
    },
  });
}

// ── GET /api/packages ─────────────────────────────────────────────
// Public — filterable by category
router.get('/', async (req: Request, res: Response) => {
  try {
    const { category } = req.query;
    const where: any = { isActive: true };
    if (category) {
      const cat = String(category).charAt(0).toUpperCase() + String(category).slice(1).toLowerCase();
      if (!VALID_PACKAGE_CATEGORIES.includes(cat as any)) {
        return res.status(200).json([]);
      }
      where.category = cat;
    }

    const cacheKey = `packages:list:${where.category || 'ALL'}`;
    const cached = getCatalogCache<any[]>(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      return res.status(200).json(cached);
    }

    const packages = await prisma.tourPackage.findMany({
      where,
      orderBy: { pricePerPerson: 'asc' },
    });

    const formatted = packages.map((p) => {
      const it: any = typeof p.itinerary === 'object' && p.itinerary ? p.itinerary : {};
      return {
        ...it,
        ...(it.image ? { image: resolvePublicImageUrl(req, it.image) } : {}),
        id: p.id,
        title: p.title,
        category: p.category,
        durationDays: p.durationDays,
        pricePerPerson: Number(p.pricePerPerson),
        price: `₹${Number(p.pricePerPerson).toLocaleString('en-IN')}`,
        isActive: p.isActive,
      };
    });

    setCatalogCache(cacheKey, formatted, 60_000);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.status(200).json(formatted);
  } catch (err) {
    console.error('[packages GET]', err);
    return sendError(res, 'Failed to fetch packages.', 500);
  }
});

// ── GET /api/packages/:id ─────────────────────────────────────────
// Public — single package detail (supports UUID or slug)
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const rawId = String(req.params.id);
    const cacheKey = `packages:detail:${rawId}`;
    const cached = getCatalogCache<any>(cacheKey);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      return res.status(200).json(cached);
    }

    const pkg = await resolveTourPackage(rawId);

    if (!pkg) return sendError(res, 'Package not found.', 404);

    const it: any = typeof pkg.itinerary === 'object' && pkg.itinerary ? pkg.itinerary : {};
    const result = {
      ...it,
      ...(it.image ? { image: resolvePublicImageUrl(req, it.image) } : {}),
      id: pkg.id,
      title: pkg.title,
      category: pkg.category,
      durationDays: pkg.durationDays,
      pricePerPerson: Number(pkg.pricePerPerson),
      price: `₹${Number(pkg.pricePerPerson).toLocaleString('en-IN')}`,
      isActive: pkg.isActive ?? true,
    };

    setCatalogCache(cacheKey, result, 60_000);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return res.status(200).json(result);
  } catch (err) {
    console.error('[packages/:id GET]', err);
    return sendError(res, 'Failed to fetch package.', 500);
  }
});

// ── POST /api/packages/book ───────────────────────────────────────
// Book a holiday package
router.post('/book', authenticateJWT, async (req: AuthRequest, res: Response) => {
  try {
    const {
      packageId,
      travelersCount,
      travelDate,
      hotelTier,
      transportMode,
      selectedAddonIds,
      includeTravelInsurance,
      includeAirportTransfer,
      includeTaxes,
      offerCode,
      couponCode,
      travelers,
    } = req.body;
    const userId = req.user!.id;

    if (!packageId || !travelersCount) {
      return sendError(res, 'packageId and travelersCount are required.', 400);
    }

    const count = Number(travelersCount);
    if (!Number.isInteger(count) || count < 1) {
      return sendError(res, 'travelersCount must be a positive integer.', 400);
    }

    const parsedDate = travelDate ? new Date(travelDate) : new Date();
    if (travelDate && isNaN(parsedDate.getTime())) {
      return sendError(res, 'Valid travelDate is required.', 400);
    }

    const bookingId = `PB-${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;

    let booking: any = null;
    try {
      // Resolve valid package foreign key by exact UUID or itinerary.id slug
      const validPackage = await resolveTourPackage(String(packageId));

      if (!validPackage) {
        return sendError(res, 'Package not found.', 404);
      }

      // Resolve valid user foreign key
      const validUser = await prisma.user.findUnique({ where: { id: userId } });
      if (!validUser) {
        return sendError(res, 'User account not found.', 404);
      }

      const validPackageId = validPackage.id;
      const validUserId = validUser.id;

      const pkgItin: any =
        validPackage.itinerary && typeof validPackage.itinerary === 'object' ? validPackage.itinerary : {};
      const customCfg: any =
        pkgItin.customizationConfig && typeof pkgItin.customizationConfig === 'object'
          ? pkgItin.customizationConfig
          : {};
      const enableHotelUpgrades = customCfg.enableHotelUpgrades !== false;
      const hotel4StarRate = Number(customCfg.hotel4StarRate ?? 4500) || 0;
      const hotel5StarRate = Number(customCfg.hotel5StarRate ?? 9500) || 0;
      const enableTransportUpgrades = customCfg.enableTransportUpgrades !== false;
      const sedanRate = Number(customCfg.sedanRate ?? 5000) || 0;
      const suvRate = Number(customCfg.suvRate ?? 8000) || 0;

      const hotelUpgradeCost = !enableHotelUpgrades
        ? 0
        : hotelTier === '5star'
          ? hotel5StarRate
          : hotelTier === '4star'
            ? hotel4StarRate
            : 0;
      const transportTotal = !enableTransportUpgrades
        ? 0
        : transportMode === 'private-suv'
          ? suvRate
          : transportMode === 'private-sedan'
            ? sedanRate
            : 0;

      const catalogAddons: Array<{ id?: string; price?: number }> = Array.isArray(pkgItin.addons)
        ? pkgItin.addons
        : [];
      const requestedIds = Array.isArray(selectedAddonIds) ? selectedAddonIds.map(String) : [];
      const addonsTotalPerPerson = catalogAddons
        .filter((a) => a.id && requestedIds.includes(String(a.id)))
        .reduce((sum, a) => sum + (Number(a.price) || 0), 0);

      const perPerson = Number(validPackage.pricePerPerson) + hotelUpgradeCost + addonsTotalPerPerson;
      const insuranceTotal = includeTravelInsurance ? 299 * count : 0;
      const transferTotal = includeAirportTransfer ? 999 : 0;
      let subtotal = perPerson * count + transportTotal + insuranceTotal + transferTotal;

      let appliedOfferCode: string | null = null;
      let appliedDiscountAmount = 0;
      const promoCode = offerCode || couponCode;
      if (promoCode && typeof promoCode === 'string' && promoCode.trim()) {
        const offer = await prisma.offer.findUnique({
          where: { code: promoCode.trim().toUpperCase() },
        });
        const evalResult = evaluateOfferDiscount(offer, 'PACKAGE', subtotal, true);
        if (evalResult.eligible && offer) {
          appliedOfferCode = offer.code;
          appliedDiscountAmount = evalResult.discountAmount;
          subtotal = evalResult.discountedSubtotal;
        }
      }

      const taxes = includeTaxes ? Math.round(subtotal * 0.05) : 0;
      const serverAmount = subtotal + taxes;

      const passengerDetails = Array.isArray(travelers)
        ? travelers.map((t: any, idx: number) => ({
            name: String(t?.name || `Traveller ${idx + 1}`).trim(),
            age: t?.age ? String(t.age).trim() : '',
            gender: String(t?.gender || 'male').toLowerCase() === 'female' ? 'Female' : 'Male',
            seat: String(t?.idType || 'Included'),
          }))
        : [];

      const pkgAddons: Array<{ label: string; amount: number }> = [];
      if (hotelUpgradeCost > 0) pkgAddons.push({ label: `Hotel Upgrade (${hotelTier}) × ${count}`, amount: hotelUpgradeCost * count });
      if (transportTotal > 0) pkgAddons.push({ label: `Private Transport (${transportMode})`, amount: transportTotal });
      if (addonsTotalPerPerson > 0) pkgAddons.push({ label: `Package Add-ons (${count} × ₹${addonsTotalPerPerson})`, amount: addonsTotalPerPerson * count });
      if (insuranceTotal > 0) pkgAddons.push({ label: `Travel Insurance (${count} × ₹299)`, amount: insuranceTotal });
      if (transferTotal > 0) pkgAddons.push({ label: 'Airport / Station Cab Transfer', amount: transferTotal });

      const fareBreakdown = {
        baseFare: Number(validPackage.pricePerPerson) * count,
        addons: pkgAddons,
        subtotalBeforeDiscount: perPerson * count + transportTotal + insuranceTotal + transferTotal,
        discountCode: appliedOfferCode,
        discountAmount: appliedDiscountAmount,
        taxableAmount: subtotal,
        taxes,
        totalAmount: serverAmount,
      };

      booking = await prisma.packageBooking.create({
        data: {
          id: bookingId,
          userId: validUserId,
          packageId: validPackageId,
          travelersCount: count,
          travelDate: isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
          totalAmount: serverAmount,
          status: 'Pending',
          paymentExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
          ...(appliedOfferCode ? { offerCode: appliedOfferCode, discountAmount: appliedDiscountAmount } : {}),
          passengerDetails,
          fareBreakdown,
        },
      });
    } catch (err: any) {
      console.error('[packages/book] DB insert failed:', err.message);
      return sendError(res, 'Failed to create booking. Please try again.', 500);
    }

    return res.status(201).json({
      success: true,
      message: 'Package booking pending payment.',
      booking,
      data: { booking }
    });
  } catch (err) {
    console.error('[packages/book POST]', err);
    return sendError(res, 'Failed to book package.', 500);
  }
});

// ── Customer Package Booking Cancellation ─────────────────────────
async function cancelPackageBookingHandler(req: AuthRequest, res: Response) {
  try {
    const id = String(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
    const booking = await prisma.packageBooking.findUnique({ where: { id } });
    if (!booking) return sendError(res, 'Package booking not found.', 404);
    if (booking.userId !== req.user!.id && req.user!.role === 'USER') {
      return sendError(res, 'Access denied.', 403);
    }
    if (booking.status === 'Refunded') {
      return sendError(res, 'Refunded bookings cannot be cancelled.', 409);
    }
    if (booking.status === 'Cancelled') {
      return sendSuccess(res, { booking, refundRequested: false }, 'Package booking is already cancelled.');
    }

    let refundRequested = false;
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "PackageBooking" WHERE id = ${id} FOR UPDATE`;
      const fresh = await tx.packageBooking.findUnique({ where: { id } });
      if (!fresh || fresh.status === 'Cancelled' || fresh.status === 'Refunded') {
        return fresh || booking;
      }

      const cancelled = await tx.packageBooking.update({
        where: { id },
        data: { status: 'Cancelled', paymentExpiresAt: null },
      });

      if (fresh.status === 'Pending') {
        await closeOpenPaymentsForCancelledBooking(tx, { bookingType: 'PACKAGE', bookingId: id });
      } else if (fresh.status === 'Confirmed') {
        await createCancellationRefundRequestTicket(tx, {
          bookingType: 'PACKAGE',
          bookingId: id,
          userId: fresh.userId,
          amount: Number(fresh.totalAmount || 0),
          reason,
        });
        refundRequested = true;
      }

      return cancelled;
    });

    return sendSuccess(
      res,
      { booking: updated, refundRequested },
      refundRequested
        ? 'Package booking cancelled. Your manual refund request has been sent to our support/admin team.'
        : 'Package booking cancelled successfully.'
    );
  } catch (err) {
    console.error('[packages/cancel]', err);
    return sendError(res, 'Failed to cancel package booking.', 500);
  }
}

router.post('/cancel/:id', authenticateJWT, cancelPackageBookingHandler);
router.delete('/bookings/:id', authenticateJWT, cancelPackageBookingHandler);

export default router;
