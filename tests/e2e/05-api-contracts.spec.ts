import { test, expect } from '@playwright/test';
import { BACKEND_URL } from './helpers/e2eHelpers';

test.describe('Cross-Service Backend API Contracts', () => {
  test('GET /health reports connected PostgreSQL and healthy service', async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/health`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('VedantaBus-api');
    expect(body.database).toBe('connected');
  });

  test('GET /api/homepage/data matches Frontend landing page contract', async ({ request }) => {
    const res = await request.get(`${BACKEND_URL}/api/homepage/data`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data.offers)).toBe(true);
    expect(Array.isArray(body.data.popularRoutes)).toBe(true);
    expect(Array.isArray(body.data.featuredPackages)).toBe(true);
  });

  test('GET /api/buses, /api/packages, and /api/offers return expected shapes', async ({ request }) => {
    const [busesRes, pkgsRes, offersRes] = await Promise.all([
      request.get(`${BACKEND_URL}/api/buses`),
      request.get(`${BACKEND_URL}/api/packages`),
      request.get(`${BACKEND_URL}/api/offers`),
    ]);

    expect(busesRes.status()).toBe(200);
    const buses = await busesRes.json();
    expect(Array.isArray(buses)).toBe(true);
    expect(buses.length).toBeGreaterThan(0);

    expect(pkgsRes.status()).toBe(200);
    const pkgs = await pkgsRes.json();
    expect(Array.isArray(pkgs)).toBe(true);

    expect(offersRes.status()).toBe(200);
    const offers = await offersRes.json();
    expect(offers.success).toBe(true);
    expect(Array.isArray(offers.data)).toBe(true);
  });
});
