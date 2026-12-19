import { test, expect } from '@playwright/test';
import {
  ADMIN_URL,
  prisma,
  uniqueTag,
  uniquePhone,
  signJwt,
  hashPassword,
} from './helpers/e2eHelpers';

const ADMIN_ROUTES = [
  { path: '/dashboard', marker: /Revenue|Bookings|Dashboard/i },
  { path: '/users', marker: /Users|Customers/i },
  { path: '/routes', marker: /Routes/i },
  { path: '/buses', marker: /Fleet|Buses/i },
  { path: '/trips', marker: /Trips/i },
  { path: '/bookings', marker: /Bookings/i },
  { path: '/package-bookings', marker: /Package Bookings/i },
  { path: '/packages', marker: /Packages/i },
  { path: '/support', marker: /Support|Leads/i },
  { path: '/offers', marker: /Offers/i },
  { path: '/analytics', marker: /Analytics|Revenue/i },
  { path: '/admins', marker: /Admin/i },
  { path: '/settings', marker: /Settings/i },
];

test.describe('Admin Portal UI & RBAC E2E', () => {
  const tag = uniqueTag('e2e_adm');
  let superAdminId: string;
  let superAdminToken: string;
  const superAdminEmail = `${tag}_super@vedbus-test.local`;
  const superAdminPassword = 'AdminE2ePass@2026';

  test.beforeAll(async () => {
    const created = await prisma.admin.create({
      data: {
        name: `E2E Super Admin ${tag}`,
        email: superAdminEmail,
        phone: uniquePhone(),
        passwordHash: await hashPassword(superAdminPassword),
        role: 'SUPER_ADMIN',
        isActive: true,
      },
    });
    superAdminId = created.id;
    superAdminToken = signJwt(created.id, 'SUPER_ADMIN');
  });

  test.afterAll(async () => {
    try {
      if (superAdminId) {
        await prisma.admin.deleteMany({ where: { id: superAdminId } });
      }
    } catch {
      // ignore cleanup error
    } finally {
      await prisma.$disconnect();
    }
  });

  test('redirects unauthenticated visitors from /dashboard to /login and rejects bad credentials', async ({
    page,
  }) => {
    await page.goto(`${ADMIN_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/login/);

    await page.getByPlaceholder('Enter your admin email').fill(superAdminEmail);
    await page.getByPlaceholder('••••••••').fill('WrongPassword999');

    const [otpReq] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/auth/admin/request-otp')),
      page.getByRole('button', { name: /Send OTP/i }).click(),
    ]);

    expect(otpReq.status()).toBe(401);
    await expect(page.locator('body')).toContainText(/Invalid admin email or password/i);
  });

  test('authenticated SUPER_ADMIN can navigate every admin module without errors', async ({ page }) => {
    await page.goto(`${ADMIN_URL}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(
      ({ token, email, id }) => {
        localStorage.setItem('admin_token', token);
        localStorage.setItem(
          'admin_user',
          JSON.stringify({ id, name: 'E2E Super Admin', email, role: 'SUPER_ADMIN' })
        );
      },
      { token: superAdminToken, email: superAdminEmail, id: superAdminId }
    );

    for (const route of ADMIN_ROUTES) {
      const pageErrors: string[] = [];
      const api500s: string[] = [];

      const onPageErr = (err: Error) => pageErrors.push(err.message);
      const onResp = (res: any) => {
        if (res.status() >= 500) {
          api500s.push(`${res.status()} ${res.url()}`);
        }
      };

      page.on('pageerror', onPageErr);
      page.on('response', onResp);

      await page.goto(`${ADMIN_URL}${route.path}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('body')).toContainText(route.marker);

      page.off('pageerror', onPageErr);
      page.off('response', onResp);

      expect(pageErrors, `Page errors on ${route.path}`).toEqual([]);
      expect(api500s, `5xx responses on ${route.path}`).toEqual([]);
    }
  });
});
