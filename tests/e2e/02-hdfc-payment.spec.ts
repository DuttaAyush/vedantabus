import { test, expect } from '@playwright/test';
import { FRONTEND_URL } from './helpers/e2eHelpers';

const RETURN_CASES = [
  { status: 'SUCCESS', heading: 'Payment confirmed' },
  { status: 'PENDING', heading: 'Payment is being verified' },
  { status: 'FAILED', heading: 'Payment failed' },
  { status: 'CANCELLED', heading: 'Payment cancelled' },
  { status: 'EXPIRED', heading: 'Payment session expired' },
];

test.describe('HDFC SmartGateway Return UI (/payment/return)', () => {
  for (const tc of RETURN_CASES) {
    test(`renders verified ${tc.status} state from backend`, async ({ page }) => {
      await page.route('**/api/payments/pay_test_1', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            payment: {
              id: 'pay_test_1',
              merchantOrderId: 'VBBTEST1',
              bookingType: 'BUS',
              status: tc.status,
            },
          }),
        });
      });

      await page.goto(`${FRONTEND_URL}/payment/return?payment_id=pay_test_1&status=SUCCESS`);
      await expect(page.getByRole('heading', { name: tc.heading })).toBeVisible();
    });
  }
});
