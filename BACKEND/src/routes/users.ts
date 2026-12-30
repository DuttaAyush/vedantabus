import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { authenticateJWT, AuthRequest, ACCESS_SECRET } from '../middleware/auth';
import { sendSuccess, sendError, sendRouteError } from '../utils/response';
import { expireOverduePendingPayments, reconcilePaymentStatus } from './payments';
import { resolvePublicImageUrl } from '../utils/imageProcessor';
import { streamBookingPdfResponse } from '../services/bookingPdf';

const router = Router();

// All user routes require authentication
router.use(authenticateJWT);

// ── GET /api/users/profile ────────────────────────────────────────
router.get('/profile', async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true },
    });

    if (!user) return sendError(res, 'User not found.', 404);

    return sendSuccess(res, user);
  } catch (err) {
    console.error('[users/profile GET]', err);
    return sendError(res, 'Failed to fetch profile.', 500);
  }
});

// ── PATCH /api/users/profile ──────────────────────────────────────
router.patch('/profile', async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, phone, password } = req.body;
    const userId = req.user!.id;

    if (!name && !email && !phone && !password) {
      return sendError(res, 'Provide at least one field to update.', 400);
    }

    // Check if email already in use by another user
    if (email && email.trim()) {
      const existingEmail = await prisma.user.findFirst({
        where: {
          email: email.trim().toLowerCase(),
          NOT: { id: userId },
        },
      });
      if (existingEmail) {
        return sendError(res, 'An account with this email already exists.', 409);
      }
    }

    // Check if phone already in use by another user
    if (phone && phone.trim()) {
      const existingPhone = await prisma.user.findFirst({
        where: {
          phone: phone.trim(),
          NOT: { id: userId },
        },
      });
      if (existingPhone) {
        return sendError(res, 'An account with this phone number already exists.', 409);
      }
    }

    let passwordHash: string | undefined = undefined;
    if (password && password.trim()) {
      if (password.length < 8) {
        return sendError(res, 'Password must be at least 8 characters.', 400);
      }
      passwordHash = await bcrypt.hash(password, 12);
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name && { name: name.trim() }),
        ...(email && { email: email.trim().toLowerCase() }),
        ...(phone && { phone: phone.trim() }),
        ...(passwordHash && { passwordHash }),
      },
      select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true },
    });

    return sendSuccess(res, updated, 'Profile updated successfully.');
  } catch (err) {
    console.error('[users/profile PATCH]', err);
    return sendError(res, 'Failed to update profile.', 500);
  }
});

// ── GET /api/users/my-bookings ────────────────────────────────────
router.get('/my-bookings', async (req: AuthRequest, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const fetchBookings = () =>
      Promise.all([
        prisma.busBooking.findMany({
          where: { userId: req.user!.id },
          include: {
            trip: {
              include: { route: true, bus: true },
            },
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { id: true, status: true, merchantOrderId: true, providerOrderId: true, providerErrorMessage: true, expiresAt: true, busBookingId: true, packageBookingId: true, providerTransactionId: true, paymentMethod: true, paidAt: true, createdAt: true },
            },
          },
          orderBy: { bookingDate: 'desc' },
        }),
        prisma.packageBooking.findMany({
          where: { userId: req.user!.id },
          include: {
            package: true,
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { id: true, status: true, merchantOrderId: true, providerOrderId: true, providerErrorMessage: true, expiresAt: true, busBookingId: true, packageBookingId: true, providerTransactionId: true, paymentMethod: true, paidAt: true, createdAt: true },
            },
          },
          orderBy: { travelDate: 'desc' },
        }),
      ]);

    let [busBookings, packageBookings] = await fetchBookings();
    const pendingPayments = [
      ...busBookings.filter((b) => b.status === 'Pending').map((b) => b.payments?.[0]),
      ...packageBookings.filter((pb) => pb.status === 'Pending').map((pb) => pb.payments?.[0]),
    ].filter((p): p is NonNullable<typeof p> => Boolean(p && ['CREATED', 'PENDING'].includes(p.status)));

    if (pendingPayments.length > 0) {
      await Promise.all(pendingPayments.map((p) => reconcilePaymentStatus(p).catch(() => p)));
      [busBookings, packageBookings] = await fetchBookings();
    }

    const resolvedPackageBookings = packageBookings.map((pb) => {
      const it: any = pb.package?.itinerary;
      if (it && typeof it === 'object' && typeof it.image === 'string') {
        return {
          ...pb,
          package: {
            ...pb.package,
            itinerary: {
              ...it,
              image: resolvePublicImageUrl(req, it.image),
            },
          },
        };
      }
      return pb;
    });

    return sendSuccess(res, { busBookings, packageBookings: resolvedPackageBookings });
  } catch (err) {
    console.error('[users/my-bookings]', err);
    return sendRouteError(res, err, 'Failed to fetch bookings.', 500);
  }
});

// ── GET /api/users/my-payments ────────────────────────────────────
router.get('/my-payments', async (req: AuthRequest, res: Response) => {
  try {
    await expireOverduePendingPayments();
    const userId = req.user!.id;
    const fetchPayments = () =>
      prisma.payment.findMany({
        where: {
          OR: [
            { busBooking: { is: { userId } } },
            { packageBooking: { is: { userId } } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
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
          updatedAt: true,
          busBooking: {
            select: {
              id: true,
              status: true,
              seatNumbers: true,
              passengerDetails: true,
              fareBreakdown: true,
              totalAmount: true,
              bookingDate: true,
              trip: {
                select: {
                  departureDatetime: true,
                  arrivalDatetime: true,
                  route: { select: { originCity: true, destinationCity: true } },
                  bus: { select: { type: true, plateNumber: true, busStyle: true } },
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
              passengerDetails: true,
              fareBreakdown: true,
              totalAmount: true,
              package: {
                select: { id: true, title: true, category: true, durationDays: true, itinerary: true },
              },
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
              reason: true,
              createdAt: true,
              completedAt: true,
            },
          },
        },
      });

    let payments = await fetchPayments();
    const openPayments = payments.filter((p) => ['CREATED', 'PENDING'].includes(p.status));
    if (openPayments.length > 0) {
      await Promise.all(openPayments.map((p) => reconcilePaymentStatus(p).catch(() => p)));
      payments = await fetchPayments();
    }

    return sendSuccess(res, { payments });
  } catch (err) {
    console.error('[users/my-payments]', err);
    return sendRouteError(res, err, 'Failed to fetch payments.', 500);
  }
});

// ── GET /api/users/passengers ─────────────────────────────────────
router.get('/passengers', async (req: AuthRequest, res: Response) => {
  try {
    const passengers = await prisma.savedPassenger.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'asc' },
    });
    return sendSuccess(res, passengers);
  } catch (err) {
    console.error('[users/passengers GET]', err);
    return sendError(res, 'Failed to fetch saved passengers.', 500);
  }
});

// ── POST /api/users/passengers ────────────────────────────────────
router.post('/passengers', async (req: AuthRequest, res: Response) => {
  try {
    const { name, age, gender, relation, idType, idNumber } = req.body;
    const cleanName = String(name || '').trim();
    const parsedAge = parseInt(String(age || ''), 10);
    const cleanGender = String(gender || 'Male').trim();

    if (!cleanName || Number.isNaN(parsedAge) || parsedAge < 1 || parsedAge > 120) {
      return sendError(res, 'Valid passenger name and age are required.', 400);
    }

    const created = await prisma.savedPassenger.create({
      data: {
        userId: req.user!.id,
        name: cleanName,
        age: parsedAge,
        gender: cleanGender,
        relation: relation ? String(relation).trim() : 'Co-Traveller',
        idType: idType ? String(idType).trim() : 'Aadhaar',
        idNumber: idNumber ? String(idNumber).trim() : null,
      },
    });
    return sendSuccess(res, created, 'Passenger saved.', 201);
  } catch (err) {
    console.error('[users/passengers POST]', err);
    return sendError(res, 'Failed to save passenger.', 500);
  }
});

// ── PUT /api/users/passengers/:id ─────────────────────────────────
router.put('/passengers/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.savedPassenger.findFirst({
      where: { id, userId: req.user!.id },
    });
    if (!existing) {
      return sendError(res, 'Saved passenger not found.', 404);
    }

    const { name, age, gender, relation, idType, idNumber } = req.body;
    const cleanName = String(name || existing.name).trim();
    const parsedAge = age !== undefined ? parseInt(String(age), 10) : existing.age;
    if (!cleanName || Number.isNaN(parsedAge) || parsedAge < 1 || parsedAge > 120) {
      return sendError(res, 'Valid passenger name and age are required.', 400);
    }

    const updated = await prisma.savedPassenger.update({
      where: { id },
      data: {
        name: cleanName,
        age: parsedAge,
        gender: gender ? String(gender).trim() : existing.gender,
        relation: relation !== undefined ? String(relation).trim() : existing.relation,
        idType: idType !== undefined ? String(idType).trim() : existing.idType,
        idNumber: idNumber !== undefined ? (idNumber ? String(idNumber).trim() : null) : existing.idNumber,
      },
    });
    return sendSuccess(res, updated, 'Passenger updated.');
  } catch (err) {
    console.error('[users/passengers PUT]', err);
    return sendError(res, 'Failed to update passenger.', 500);
  }
});

// ── DELETE /api/users/passengers/:id ──────────────────────────────
router.delete('/passengers/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.savedPassenger.findFirst({
      where: { id, userId: req.user!.id },
    });
    if (!existing) {
      return sendError(res, 'Saved passenger not found.', 404);
    }

    await prisma.savedPassenger.delete({ where: { id } });
    return sendSuccess(res, { id }, 'Passenger deleted.');
  } catch (err) {
    console.error('[users/passengers DELETE]', err);
    return sendError(res, 'Failed to delete passenger.', 500);
  }
});

// ── GET /api/users/bookings/:id/pdf ───────────────────────────────
// Streams a downloadable PDF Boarding Pass / Tour Voucher for the authenticated user's booking
router.get('/bookings/:id/pdf', async (req: AuthRequest, res: Response) => {
  try {
    await streamBookingPdfResponse({
      id: String(req.params.id),
      typeHint: String(req.query.type || ''),
      userId: req.user!.id,
      res,
    });
  } catch (err) {
    console.error('[users/bookings/:id/pdf]', err);
    return sendError(res, 'Failed to generate booking PDF.', 500);
  }
});

// ── GET /api/users/bookings/:id/share-token ───────────────────────
// Generates a stateless signed token so a shared link can download this booking's PDF without login
router.get('/bookings/:id/share-token', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const typeHint = String(req.query.type || '').toLowerCase();

    let resolvedType: 'bus' | 'package' | null = null;
    if (typeHint !== 'package') {
      const busBooking = await prisma.busBooking.findFirst({
        where: { id, userId: req.user!.id },
        select: { id: true },
      });
      if (busBooking) resolvedType = 'bus';
    }
    if (!resolvedType) {
      const pkgBooking = await prisma.packageBooking.findFirst({
        where: { id, userId: req.user!.id },
        select: { id: true },
      });
      if (pkgBooking) resolvedType = 'package';
    }

    if (!resolvedType) {
      return sendError(res, 'Booking not found.', 404);
    }

    const token = jwt.sign(
      { bid: id, type: resolvedType, scope: 'ticket_share' },
      ACCESS_SECRET,
      { expiresIn: '30d' }
    );

    return sendSuccess(res, {
      token,
      type: resolvedType,
      sharePath: `/ticket?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`,
    });
  } catch (err) {
    console.error('[users/bookings/:id/share-token]', err);
    return sendError(res, 'Failed to generate share link.', 500);
  }
});

export default router;
