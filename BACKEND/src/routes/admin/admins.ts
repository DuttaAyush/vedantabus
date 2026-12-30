import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../prisma';
import { authenticateJWT, isSuperAdmin, AuthRequest, invalidateAdminAuthCache } from '../../middleware/auth';
import { sendSuccess, sendError } from '../../utils/response';

const router = Router();

// All routes here require a valid JWT + SUPER_ADMIN role
router.use(authenticateJWT, isSuperAdmin);

// ── GET /api/admin/admins ─────────────────────────────────────────
// List all ADMIN and SUPER_ADMIN users
router.get('/', async (_req: AuthRequest, res: Response) => {
  try {
    const admins = await prisma.admin.findMany({
      select: {
        id:        true,
        name:      true,
        email:     true,
        phone:     true,
        role:      true,
        isActive:  true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    return sendSuccess(res, admins);
  } catch (err: any) {
    console.error('[admin/admins GET]', err);
    return sendError(res, 'Failed to fetch admin list.', 500);
  }
});

// ── POST /api/admin/admins ────────────────────────────────────────
// Create a new ADMIN account
router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    const { name, email, phone, password, role = 'ADMIN' } = req.body;

    if (!name || !email || !phone || !password) {
      return sendError(res, 'name, email, phone, and password are all required.', 400);
    }
    if (String(role).toUpperCase() === 'SUPER_ADMIN') {
      return sendError(res, 'Super admin cannot be created from UI.', 403);
    }
    if (password.length < 8) {
      return sendError(res, 'Password must be at least 8 characters.', 400);
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPhone = String(phone).trim();

    const existing = await prisma.admin.findFirst({
      where: {
        OR: [
          { email: { equals: cleanEmail, mode: 'insensitive' } },
          { phone: cleanPhone },
        ],
      },
    });
    if (existing) {
      return sendError(res, 'An account with this email or phone already exists.', 409);
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const admin = await prisma.admin.create({
      data: { name: String(name).trim(), email: cleanEmail, phone: cleanPhone, passwordHash, role: 'ADMIN', isActive: true },
      select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, createdAt: true },
    });

    return sendSuccess(res, admin, 'Admin account created successfully.', 201);
  } catch (err: any) {
    console.error('[admin/admins POST]', err);
    return sendError(res, 'Failed to create admin.', 500);
  }
});

// ── PATCH /api/admin/admins/:id ───────────────────────────────────
// Edit name, email, phone, and/or reset password for an ADMIN
router.patch('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);
    const { name, email, phone, password, role } = req.body;

    const target = await prisma.admin.findUnique({ where: { id } });
    if (!target) {
      return sendError(res, 'Admin not found.', 404);
    }

    if (target.role === 'SUPER_ADMIN' && req.user?.id !== target.id) {
      return sendError(res, 'Super Admin accounts cannot be edited through this panel.', 403);
    }
    if (role && String(role).toUpperCase() === 'SUPER_ADMIN' && target.role !== 'SUPER_ADMIN') {
      return sendError(res, 'Super admin cannot be created from UI.', 403);
    }

    const updateData: any = {};
    if (name)     updateData.name  = String(name).trim();
    if (email)    updateData.email = String(email).trim().toLowerCase();
    if (phone)    updateData.phone = String(phone).trim();
    if (role)     updateData.role  = role;
    if (password) {
      if (password.length < 8) return sendError(res, 'Password must be at least 8 characters.', 400);
      updateData.passwordHash = await bcrypt.hash(password, 12);
    }

    const updated = await prisma.admin.update({
      where: { id },
      data: updateData,
      select: { id: true, name: true, email: true, phone: true, role: true, isActive: true },
    });
    invalidateAdminAuthCache(id);

    return sendSuccess(res, updated, 'Admin updated successfully.');
  } catch (err) {
    console.error('[admin/admins PATCH]', err);
    return sendError(res, 'Failed to update admin.', 500);
  }
});

// ── PATCH /api/admin/admins/:id/toggle ───────────────────────────
// Toggle isActive (enable / disable the admin account)
router.patch('/:id/toggle', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);

    const target = await prisma.admin.findUnique({ where: { id } });
    if (!target) {
      return sendError(res, 'Admin not found.', 404);
    }

    if (target.role === 'SUPER_ADMIN') {
      return sendError(res, 'Cannot disable a Super Admin account.', 403);
    }

    const updated = await prisma.admin.update({
      where: { id },
      data: { isActive: !target.isActive },
      select: { id: true, name: true, isActive: true },
    });
    invalidateAdminAuthCache(id);

    const msg = updated.isActive ? 'Admin account enabled.' : 'Admin account disabled.';
    return sendSuccess(res, updated, msg);
  } catch (err) {
    console.error('[admin/admins/:id/toggle]', err);
    return sendError(res, 'Failed to toggle admin status.', 500);
  }
});

// ── DELETE /api/admin/admins/:id ──────────────────────────────────
// Permanently delete an ADMIN account
router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = String(req.params.id);

    const target = await prisma.admin.findUnique({ where: { id } });
    if (!target) {
      return sendError(res, 'Admin not found.', 404);
    }

    if (target.role === 'SUPER_ADMIN') {
      return sendError(res, 'Super Admin accounts cannot be deleted.', 403);
    }

    await prisma.admin.delete({ where: { id } });
    invalidateAdminAuthCache(id);
    return sendSuccess(res, { id }, 'Admin deleted successfully.');
  } catch (err) {
    console.error('[admin/admins DELETE]', err);
    return sendError(res, 'Failed to delete admin.', 500);
  }
});

export default router;
