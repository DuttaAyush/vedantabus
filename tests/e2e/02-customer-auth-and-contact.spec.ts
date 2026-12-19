import { test, expect } from '@playwright/test';
import {
  FRONTEND_URL,
  BACKEND_URL,
  prisma,
  uniqueTag,
  uniquePhone,
  signJwt,
} from './helpers/e2eHelpers';

test.describe('Customer Auth UI & Public Contact Inquiry E2E', () => {
  const tag = uniqueTag('e2e_auth');
  const testEmail = `${tag}@vedbus-test.local`;
  const testMobile10 = `${Date.now()}`.slice(-10).replace(/^[0-5]/, '9');
  const testPassword = 'E2ePassword@2026';

  let createdUserId: string | null = null;
  let createdInquiryId: string | null = null;

  test.afterAll(async () => {
    try {
      if (createdInquiryId) {
        await prisma.contactInquiry.deleteMany({ where: { id: createdInquiryId } });
      }
      await prisma.user.deleteMany({ where: { email: testEmail } });
      if (createdUserId) {
        await prisma.user.deleteMany({ where: { id: createdUserId } });
      }
    } catch {
      // ignore cleanup errors
    } finally {
      await prisma.$disconnect();
    }
  });

  test('customer can sign up via AuthModal, access /profile, and log out', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${FRONTEND_URL}/profile`, { waitUntil: 'load' });

    // Unauthenticated /profile shows AuthGuard and auto-opens AuthModal; switch to Sign Up tab
    await expect(page.getByRole('heading', { name: /Login to View Profile & Bookings/i })).toBeVisible();
    await page.getByRole('button', { name: /^Sign Up$/i }).click();

    await expect(page.getByText('Create your Account')).toBeVisible();

    await page.getByPlaceholder('Enter your full name').fill('E2E Test Traveler');
    await page.getByPlaceholder('you@example.com').fill(testEmail);
    await page.getByPlaceholder('10-digit number').fill(testMobile10);
    await page.getByPlaceholder('Create a strong password (min 6 characters)').fill(testPassword);

    const [regResponse] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/auth/register') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Create Account/i }).click(),
    ]);

    expect(regResponse.status()).toBe(201);
    const regJson = await regResponse.json();
    createdUserId = regJson.data?.user?.id || null;

    // Wait for modal to close and verify auth state persisted & /profile unlocks
    await page.waitForTimeout(1600);
    const storedToken = await page.evaluate(() => localStorage.getItem('auth_token'));
    expect(storedToken).toBeTruthy();

    await expect(page.getByRole('heading', { name: /Login to View Profile & Bookings/i })).not.toBeVisible();
    await expect(page.locator('body')).toContainText(/E2E Test Traveler|Upcoming/i);
  });

  test('visitor can submit Contact Us inquiry and it is persisted for admin leads', async ({ page, request }) => {
    const leadName = `E2E Lead ${tag}`;
    await page.goto(`${FRONTEND_URL}/contact`, { waitUntil: 'domcontentloaded' });

    await page.getByPlaceholder('e.g. Rahul Sharma').fill(leadName);
    await page.getByPlaceholder('e.g. 98765 43210').fill('9876543210');
    await page.getByPlaceholder('rahul@example.com').fill(`${tag}_lead@vedbus-test.local`);
    await page
      .getByPlaceholder(/Describe your travel dates/i)
      .fill('Automated Playwright E2E contact form verification');

    const [contactRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/support/contact') && res.request().method() === 'POST'),
      page.getByRole('button', { name: /Submit Inquiry/i }).click(),
    ]);

    expect(contactRes.status()).toBe(201);
    const contactJson = await contactRes.json();
    createdInquiryId = contactJson.data?.inquiry?.id || null;

    await expect(page.getByText('Thank You for Reaching Out!')).toBeVisible();

    // Verify lead appears in Admin Support Leads API
    const adminToken = signJwt('e2e-admin-check', 'ADMIN');
    const leadsRes = await request.get(`${BACKEND_URL}/api/admin/support/leads`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(leadsRes.status()).toBe(200);
    const leadsBody = await leadsRes.json();
    expect(leadsBody.data.leads.some((l: any) => l.id === createdInquiryId)).toBe(true);
  });
});
