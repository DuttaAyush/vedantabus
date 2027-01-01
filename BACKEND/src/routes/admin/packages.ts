import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../../prisma';
import { sendSuccess, sendError } from '../../utils/response';
import { invalidateCatalogCache } from '../../utils/catalogCache';
import { resolvePackageCoverImage } from '../../utils/imageProcessor';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function maybeMultipart(req: Request, res: Response, next: NextFunction) {
  if (req.is('multipart/form-data')) {
    upload.single('coverImage')(req, res, (err: any) => {
      if (err) {
        console.error('[admin/packages upload]', err?.message || err);
        const msg =
          err?.code === 'LIMIT_FILE_SIZE'
            ? 'Image file exceeds the 10 MB limit.'
            : 'Invalid image upload. Please upload a supported image file.';
        return sendError(res, msg, 400);
      }
      return next();
    });
  } else {
    next();
  }
}

function parseJsonField(val: any) {
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return val;
  }
}

function withResolvedImage(req: Request, pkg: any) {
  if (!pkg || typeof pkg.itinerary !== 'object' || !pkg.itinerary) return pkg;
  const img = pkg.itinerary.image;
  if (typeof img === 'string' && img.startsWith('/uploads/')) {
    const base = (process.env.BACKEND_PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    return {
      ...pkg,
      itinerary: { ...pkg.itinerary, image: `${base}${img}` },
    };
  }
  return pkg;
}

// ── GET /api/admin/packages ───────────────────────────────────────
router.get('/', async (req: Request, res: Response) => {
  try {
    const category = req.query.category ? String(req.query.category) : undefined;
    const where: any = {};
    if (category) where.category = category;

    const packages = await prisma.tourPackage.findMany({
      where,
      orderBy: { pricePerPerson: 'asc' },
      include: { _count: { select: { bookings: true } } },
    });

    return sendSuccess(res, packages.map((p) => withResolvedImage(req, p)));
  } catch (err) {
    console.error('[admin/packages GET]', err);
    return sendError(res, 'Failed to fetch packages.', 500);
  }
});

// ── POST /api/admin/packages ──────────────────────────────────────
router.post('/', maybeMultipart, async (req: Request, res: Response) => {
  try {
    const { title, category, pricePerPerson, durationDays } = req.body;
    const rawItinerary = parseJsonField(req.body.itinerary);
    const itineraryObj: Record<string, any> =
      rawItinerary && typeof rawItinerary === 'object' && !Array.isArray(rawItinerary)
        ? { ...rawItinerary }
        : {};
    const rawImageUrl = req.body.imageUrl ?? itineraryObj.image;
    const rawIsActive = req.body.isActive;
    const isActive =
      typeof rawIsActive === 'boolean'
        ? rawIsActive
        : rawIsActive === 'false'
        ? false
        : true;

    if (!title || !category || !pricePerPerson || !durationDays) {
      return sendError(res, 'title, category, pricePerPerson, and durationDays are required.', 400);
    }

    const validCategories = ['Domestic', 'International', 'Spiritual'];
    if (!validCategories.includes(category)) {
      return sendError(res, `category must be one of: ${validCategories.join(', ')}.`, 400);
    }
    if (isNaN(Number(pricePerPerson)) || Number(pricePerPerson) <= 0) {
      return sendError(res, 'pricePerPerson must be a positive number.', 400);
    }

    try {
      const processedImage = await resolvePackageCoverImage({
        fileBuffer: req.file?.buffer,
        imageUrl: typeof rawImageUrl === 'string' ? rawImageUrl : undefined,
      });
      if (processedImage) {
        itineraryObj.image = processedImage;
      }
    } catch (imgErr: any) {
      console.error('[admin/packages create coverImage]', imgErr?.message || imgErr);
      return sendError(res, 'Failed to process cover image. Please check the file or image URL.', 400);
    }

    const pkg = await prisma.tourPackage.create({
      data: {
        title: String(title).trim(),
        category,
        pricePerPerson: Number(pricePerPerson),
        durationDays:   Number(durationDays),
        itinerary:      itineraryObj,
        isActive,
      },
    });

    invalidateCatalogCache('packages:');
    invalidateCatalogCache('homepage:');
    return sendSuccess(res, withResolvedImage(req, pkg), 'Package created.', 201);
  } catch (err) {
    console.error('[admin/packages POST]', err);
    return sendError(res, 'Failed to create package.', 500);
  }
});

// ── GET /api/admin/packages/:id ───────────────────────────────────
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const pkg = await prisma.tourPackage.findUnique({
      where: { id },
      include: {
        bookings: {
          orderBy: { travelDate: 'desc' },
          take: 10,
          include: { user: { select: { name: true, email: true } } },
        },
        _count: { select: { bookings: true } },
      },
    });

    if (!pkg) return sendError(res, 'Package not found.', 404);
    return sendSuccess(res, withResolvedImage(req, pkg));
  } catch (err) {
    console.error('[admin/packages/:id GET]', err);
    return sendError(res, 'Failed to fetch package.', 500);
  }
});

// ── PATCH /api/admin/packages/:id ────────────────────────────────
router.patch('/:id', maybeMultipart, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const { title, category, pricePerPerson, durationDays } = req.body;
    const rawItinerary = req.body.itinerary !== undefined ? parseJsonField(req.body.itinerary) : undefined;
    const rawIsActive = req.body.isActive;
    const isActive =
      typeof rawIsActive === 'boolean'
        ? rawIsActive
        : rawIsActive === 'true'
        ? true
        : rawIsActive === 'false'
        ? false
        : undefined;

    const pkg = await prisma.tourPackage.findUnique({ where: { id } });
    if (!pkg) return sendError(res, 'Package not found.', 404);

    const existingIt =
      pkg.itinerary && typeof pkg.itinerary === 'object' && !Array.isArray(pkg.itinerary)
        ? { ...(pkg.itinerary as Record<string, any>) }
        : {};
    const mergedItinerary =
      rawItinerary && typeof rawItinerary === 'object' && !Array.isArray(rawItinerary)
        ? { ...existingIt, ...rawItinerary }
        : { ...existingIt };

    const rawImageUrl = req.body.imageUrl ?? rawItinerary?.image;
    const hasImageInput = Boolean(req.file?.buffer) || rawImageUrl !== undefined;

    if (hasImageInput) {
      try {
        const processedImage = await resolvePackageCoverImage({
          fileBuffer: req.file?.buffer,
          imageUrl: typeof rawImageUrl === 'string' ? rawImageUrl : undefined,
        });
        if (processedImage) {
          mergedItinerary.image = processedImage;
        }
      } catch (imgErr: any) {
        console.error('[admin/packages update coverImage]', imgErr?.message || imgErr);
        return sendError(res, 'Failed to process cover image. Please check the file or image URL.', 400);
      }
    }

    const updated = await prisma.tourPackage.update({
      where: { id },
      data: {
        ...(title          && { title: String(title).trim() }),
        ...(category       && { category }),
        ...(pricePerPerson && { pricePerPerson: Number(pricePerPerson) }),
        ...(durationDays   && { durationDays:   Number(durationDays) }),
        ...((rawItinerary !== undefined || hasImageInput) && { itinerary: mergedItinerary }),
        ...(typeof isActive === 'boolean' && { isActive }),
      },
    });

    invalidateCatalogCache('packages:');
    invalidateCatalogCache('homepage:');
    return sendSuccess(res, withResolvedImage(req, updated), 'Package updated.');
  } catch (err) {
    console.error('[admin/packages/:id PATCH]', err);
    return sendError(res, 'Failed to update package.', 500);
  }
});

// ── DELETE /api/admin/packages/:id ───────────────────────────────
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const pkg = await prisma.tourPackage.findUnique({
      where: { id },
      include: { _count: { select: { bookings: true } } },
    });

    if (!pkg) return sendError(res, 'Package not found.', 404);

    if (pkg._count.bookings > 0) {
      // Soft deactivate instead of hard delete to preserve booking records
      await prisma.tourPackage.update({ where: { id }, data: { isActive: false } });
      invalidateCatalogCache('packages:');
      invalidateCatalogCache('homepage:');
      return sendSuccess(res, null, `Package deactivated (has ${pkg._count.bookings} booking(s) — cannot hard delete).`);
    }

    await prisma.tourPackage.delete({ where: { id } });
    invalidateCatalogCache('packages:');
    invalidateCatalogCache('homepage:');
    return sendSuccess(res, null, 'Package deleted.');
  } catch (err) {
    console.error('[admin/packages/:id DELETE]', err);
    return sendError(res, 'Failed to delete package.', 500);
  }
});

export default router;
