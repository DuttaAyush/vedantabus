import { test, expect } from '@playwright/test';
import { FRONTEND_URL } from './helpers/e2eHelpers';

const PUBLIC_PAGES = [
  { path: '/', expectedText: /Nagpur|Pune|VedantaBus/i },
  { path: '/search?from=Nagpur&to=Pune', expectedText: /Nagpur|Pune|Bus/i },
  { path: '/packages', expectedText: /Package|Spiritual|Domestic/i },
  { path: '/spiritual', expectedText: /Spiritual|Yatra|Darshan/i },
  { path: '/domestic', expectedText: /Domestic|India/i },
  { path: '/international', expectedText: /International|Dubai|Bali/i },
  { path: '/about', expectedText: /VedantaBus|About/i },
  { path: '/contact', expectedText: /Contact Our Travel Concierge/i },
  { path: '/gallery', expectedText: /Gallery|Fleet|Coach/i },
  { path: '/customize-package?id=chardham', expectedText: /Char Dham|Customize/i },
  { path: '/track-bus?id=YB-994821', expectedText: /Track|YB-994821|Progress/i },
  { path: '/track-bus/YB-994821', expectedText: /Track|YB-994821|Progress/i },
  { path: '/privacy-policy', expectedText: /Privacy/i },
  { path: '/terms', expectedText: /Terms/i },
  { path: '/refund-policy', expectedText: /Refund|Cancellation/i },
];

test.describe('Frontend Public Pages Smoke Suite', () => {
  for (const route of PUBLIC_PAGES) {
    test(`renders ${route.path} with no uncaught page errors or 5xx responses`, async ({ page }) => {
      const pageErrors: string[] = [];
      const serverErrors: string[] = [];

      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('response', (res) => {
        if (res.status() >= 500 && !res.url().includes('favicon')) {
          serverErrors.push(`${res.status()} ${res.url()}`);
        }
      });

      const response = await page.goto(`${FRONTEND_URL}${route.path}`, { waitUntil: 'domcontentloaded' });
      expect(response?.status()).toBeLessThan(400);

      await expect(page.locator('body')).toContainText(route.expectedText);
      expect(pageErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    });
  }
});
