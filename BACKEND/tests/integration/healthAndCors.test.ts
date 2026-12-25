import request from 'supertest';
import { app } from '../../src/app';
import { disconnectPrisma } from '../helpers/testUtils';

describe('Integration: Health, 404 & CORS (/health)', () => {
  afterAll(async () => {
    await disconnectPrisma();
  });

  it('GET /health returns 200 with VedantaBus service status, database, and seatLock metadata', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        status: 'ok',
        service: 'VedantaBus-api',
        database: 'connected',
        timestamp: expect.any(String),
        seatLock: expect.objectContaining({
          mode: expect.stringMatching(/^(redis|in-memory)$/),
          redisConnected: expect.any(Boolean),
          inMemoryLocksCount: expect.any(Number),
        }),
      })
    );
  });

  it('returns 404 JSON envelope for unknown routes', async () => {
    const res = await request(app).get('/api/this-route-does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      message: 'Route not found.',
    });
  });

  it('allows CORS for localhost and vedantabus.co.in origins', async () => {
    const localRes = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:3000');
    expect(localRes.status).toBe(200);
    expect(localRes.headers['access-control-allow-origin']).toBe('http://localhost:3000');

    const prodRes = await request(app)
      .get('/health')
      .set('Origin', 'https://admin.vedantabus.co.in');
    expect(prodRes.status).toBe(200);
    expect(prodRes.headers['access-control-allow-origin']).toBe('https://admin.vedantabus.co.in');
  });

  it('blocks CORS with 403 for untrusted or spoofed external origins when not in development', async () => {
    for (const badOrigin of [
      'https://untrusted-origin.example.org',
      'https://vedantabus.co.in.evil.com',
      'http://localhost:3000.evil.com',
    ]) {
      const res = await request(app).get('/health').set('Origin', badOrigin);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('CORS');
    }
  });
});
