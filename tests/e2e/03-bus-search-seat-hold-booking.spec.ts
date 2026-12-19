import { test, expect } from '@playwright/test';
import {
  FRONTEND_URL,
  BACKEND_URL,
  prisma,
  uniqueTag,
  uniquePhone,
  signJwt,
  hashPassword,
} from './helpers/e2eHelpers';

test.describe('Bus Search -> Seat Selection -> Seat Hold -> Checkout -> Cancellation E2E', () => {
  const tag = uniqueTag('e2e_flow');
  const originCity = `E2EFrom_${tag}`;
  const destCity = `E2ETo_${tag}`;

  let userId: string;
  let userToken: string;
  let userObj: { id: string; name: string; email: string; phone: string; role: string };
  let busId: string;
  let routeId: string;
  let tripId: string;
  let bookingId: string | null = null;

  const targetDate = new Date(Date.now() + 5 * 24 * 3600 * 1000);
  const dateStr = targetDate.toISOString().split('T')[0];

  test.beforeAll(async () => {
    const [u, bus, route] = await Promise.all([
      prisma.user.create({
        data: {
          name: `E2E Booking User ${tag}`,
          email: `${tag}@vedbus-test.local`,
          phone: uniquePhone(),
          passwordHash: await hashPassword('Pass@2026'),
          role: 'USER',
        },
      }),
      prisma.bus.create({
        data: {
          plateNumber: `MH-55-E2-${Math.floor(1000 + Math.random() * 9000)}`,
          type: 'Volvo B11R Multi-Axle AC Sleeper (2+1)',
          totalSeats: 36,
          amenities: { wifi: true, charging: true, blanket: true, gps: true },
          busStyle: 'sleeper',
          status: 'Active',
        },
      }),
      prisma.route.create({
        data: {
          originCity,
          destinationCity: destCity,
          waypoints: ['Expressway Stop'],
          distanceKm: 310,
        },
      }),
    ]);

    userId = u.id;
    userToken = signJwt(u.id, 'USER');
    userObj = { id: u.id, name: u.name, email: u.email, phone: u.phone, role: 'USER' };
    busId = bus.id;
    routeId = route.id;

    const dep = new Date(targetDate);
    dep.setHours(21, 0, 0, 0);
    const arr = new Date(dep.getTime() + 6 * 3600 * 1000);

    const trip = await prisma.trip.create({
      data: {
        busId,
        routeId,
        departureDatetime: dep,
        arrivalDatetime: arr,
        baseFare: 850,
        status: 'Scheduled',
      },
    });
    tripId = trip.id;
  });

  test.afterAll(async () => {
    try {
      await prisma.busBooking.deleteMany({ where: { tripId } });
      await prisma.trip.deleteMany({ where: { routeId } });
      await prisma.route.deleteMany({ where: { id: routeId } });
      await prisma.bus.deleteMany({ where: { id: busId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    } catch {
      // ignore cleanup error
    } finally {
      await prisma.$disconnect();
    }
  });

  test('authenticated user searches route, selects seat L1, acquires hold, confirms booking, and cancels', async ({
    page,
    request,
  }) => {
    // Seed auth session in browser before visiting protected seat-selection & checkout pages
    await page.goto(`${FRONTEND_URL}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(
      ({ token, user }) => {
        localStorage.setItem('auth_token', token);
        localStorage.setItem('auth_user', JSON.stringify(user));
        window.dispatchEvent(new Event('auth-change'));
      },
      { token: userToken, user: userObj }
    );

    // 1. Search page loads our created trip
    await page.goto(
      `${FRONTEND_URL}/search?from=${encodeURIComponent(originCity)}&to=${encodeURIComponent(destCity)}&date=${dateStr}&passengers=1`,
      { waitUntil: 'domcontentloaded' }
    );
    await expect(page.locator('body')).toContainText(/Volvo B11R|850/);

    // 2. Navigate to select-seats for this trip
    const selectUrl =
      `${FRONTEND_URL}/select-seats?busId=${encodeURIComponent(tripId)}` +
      `&from=${encodeURIComponent(originCity)}&to=${encodeURIComponent(destCity)}` +
      `&date=${encodeURIComponent(dateStr)}&passengers=1&price=850`;
    await page.goto(selectUrl, { waitUntil: 'domcontentloaded' });

    await expect(page.getByText('Login Required')).not.toBeVisible();

    // Select first available ₹850 berth (L1)
    const seatButton = page.getByRole('button', { name: /₹850/ }).first();
    await expect(seatButton).toBeVisible();
    await seatButton.click();

    // Proceed to book -> triggers POST /api/bookings/hold and navigates to /checkout
    const proceedBtn = page.getByRole('button', { name: /PROCEED TO BOOK/i }).first();
    await expect(proceedBtn).toBeVisible();

    const [holdRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/bookings/hold') && res.request().method() === 'POST'),
      proceedBtn.click(),
    ]);
    expect(holdRes.status()).toBe(200);

    await page.waitForURL(/\/checkout/);
    await expect(page.locator('body')).toContainText(/Checkout/i);

    // Confirm booking from /checkout -> triggers POST /api/bookings
    const payBtn = page.getByRole('button', { name: /CONFIRM TICKET|PAY NOW/i }).first();
    await expect(payBtn).toBeVisible();

    const [bookRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          (res.url().endsWith('/api/bookings') || res.url().endsWith('/api/bookings/create')) &&
          res.request().method() === 'POST'
      ),
      payBtn.click(),
    ]);
    expect(bookRes.status()).toBe(201);
    const bookJson = await bookRes.json();
    bookingId = bookJson.booking?.id || bookJson.data?.booking?.id;
    expect(bookingId).toMatch(/^YB-/);

    // 3. Verify booking is persisted and cancel via API
    const cancelRes = await request.delete(`${BACKEND_URL}/api/bookings/${bookingId}`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(cancelRes.status()).toBe(200);
    const cancelJson = await cancelRes.json();
    expect(cancelJson.data.booking.status).toBe('Cancelled');
  });
});
