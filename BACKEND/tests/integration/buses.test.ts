import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { disconnectPrisma, uniqueId } from '../helpers/testUtils';

describe('Integration: Buses API (/api/buses)', () => {
  const tag = uniqueId('bus');
  const procOrigin = `TestCityA_${tag}`;
  const procDest = `TestCityB_${tag}`;

  afterAll(async () => {
    // Clean up any route/trips auto-provisioned during /search tests
    try {
      const createdRoutes = await prisma.route.findMany({
        where: { originCity: procOrigin, destinationCity: procDest },
        select: { id: true },
      });
      const routeIds = createdRoutes.map((r) => r.id);
      if (routeIds.length > 0) {
        await prisma.trip.deleteMany({ where: { routeId: { in: routeIds } } });
        await prisma.route.deleteMany({ where: { id: { in: routeIds } } });
      }
    } catch {
      // ignore cleanup error
    }
    await disconnectPrisma();
  });

  it('GET /api/buses returns active fleet buses with plates, seats, and amenities', async () => {
    const res = await request(app).get('/api/buses');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toEqual(
      expect.objectContaining({
        plateNumber: expect.any(String),
        totalSeats: expect.any(Number),
        amenities: expect.anything(),
      })
    );
  });

  it('GET /api/buses/gallery returns structured gallery response', async () => {
    const res = await request(app).get('/api/buses/gallery');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(typeof res.body.count).toBe('number');
    expect(Array.isArray(res.body.items)).toBe(true);
  });

  it('GET /api/buses/search returns trips for seeded route and supports category & timeSlots filters', async () => {
    const res = await request(app)
      .get('/api/buses/search')
      .query({ from: 'Mumbai', to: 'Pune', category: 'seater' });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    for (const trip of res.body) {
      expect(trip.category).toBe('seater');
      expect(trip).toHaveProperty('id');
      expect(trip).toHaveProperty('price');
      expect(trip).toHaveProperty('depTime');
      expect(trip).toHaveProperty('arrTime');
      expect(trip).toHaveProperty('seatsLeft');
      expect(trip).toHaveProperty('timeSlot');
    }

    // Clean up if Mumbai->Pune for today was auto-provisioned beyond existing trips?
    // Seeded Mumbai-Pune/Pune-Mumbai routes already exist, and procedural test uses isolated city pair below.
  });

  it('GET /api/buses/routes alias works and auto-provisions procedural route on new city pair', async () => {
    const res = await request(app)
      .get('/api/buses/routes')
      .query({ from: procOrigin, to: procDest, date: '2026-12-28' });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBe(4);
    expect(res.body[0].depLocation).toBe(procOrigin);
    expect(res.body[0].arrLocation).toBe(procDest);

    const morningRes = await request(app)
      .get('/api/buses/search')
      .query({ from: procOrigin, to: procDest, date: '2026-12-28', timeSlots: 'morning' });
    expect(morningRes.status).toBe(200);
    for (const trip of morningRes.body) {
      expect(trip.timeSlot).toBe('morning');
    }
  });
});
