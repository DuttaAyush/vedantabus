import {
  tryHoldSeats,
  releaseSeats,
  getHeldSeats,
  verifySeatLocks,
  getSeatLockEngineStatus,
  SEAT_HOLD_DURATION_SECONDS,
} from '../../src/utils/seatLock';

describe('Unit: SeatLock Engine (src/utils/seatLock.ts)', () => {
  const tripId = `unit-trip-${Date.now()}`;
  const holderA = 'holder-session-A';
  const holderB = 'holder-session-B';

  afterEach(async () => {
    await releaseSeats(tripId, ['L1', 'L2', 'L3', 'U1', 'U2'], holderA);
    await releaseSeats(tripId, ['L1', 'L2', 'L3', 'U1', 'U2'], holderB);
  });

  it('reports in-memory mode when REDIS_URL is not configured', () => {
    const status = getSeatLockEngineStatus();
    expect(status.mode).toBe('in-memory');
    expect(status.redisConnected).toBe(false);
    expect(typeof status.inMemoryLocksCount).toBe('number');
    expect(SEAT_HOLD_DURATION_SECONDS).toBe(300);
  });

  it('holds seats atomically and lists them via getHeldSeats', async () => {
    const res = await tryHoldSeats(tripId, ['L1', 'L2'], holderA, 30);
    expect(res).toEqual({
      success: true,
      conflictingSeats: [],
      ttlSeconds: 30,
    });

    const held = await getHeldSeats(tripId);
    expect(held).toEqual(expect.arrayContaining(['L1', 'L2']));
  });

  it('allows the same lockHolderId to re-hold / extend its own seats', async () => {
    const first = await tryHoldSeats(tripId, ['L1', 'L2'], holderA, 30);
    expect(first.success).toBe(true);

    const second = await tryHoldSeats(tripId, ['L1', 'L2'], holderA, 60);
    expect(second.success).toBe(true);
    expect(second.conflictingSeats).toEqual([]);
  });

  it('rejects all-or-nothing when any requested seat is held by another session', async () => {
    await tryHoldSeats(tripId, ['L1'], holderA, 30);

    // holderB requests L1 (conflicting) and L3 (free) -> L3 must NOT be locked
    const res = await tryHoldSeats(tripId, ['L1', 'L3'], holderB, 30);
    expect(res.success).toBe(false);
    expect(res.conflictingSeats).toEqual(['L1']);

    const held = await getHeldSeats(tripId);
    expect(held).toContain('L1');
    expect(held).not.toContain('L3');
  });

  it('prevents a rival session from releasing another session’s seats', async () => {
    await tryHoldSeats(tripId, ['L1', 'L2'], holderA, 30);

    await releaseSeats(tripId, ['L1', 'L2'], holderB);
    expect(await getHeldSeats(tripId)).toEqual(expect.arrayContaining(['L1', 'L2']));

    await releaseSeats(tripId, ['L1', 'L2'], holderA);
    expect(await getHeldSeats(tripId)).toEqual([]);
  });

  it('verifies lock ownership accurately with verifySeatLocks', async () => {
    await tryHoldSeats(tripId, ['U1'], holderA, 30);

    const ownerCheck = await verifySeatLocks(tripId, ['U1', 'U2'], holderA);
    expect(ownerCheck).toEqual({ valid: true, unauthorizedSeats: [] });

    const rivalCheck = await verifySeatLocks(tripId, ['U1', 'U2'], holderB);
    expect(rivalCheck).toEqual({ valid: false, unauthorizedSeats: ['U1'] });
  });

  it('expires locks automatically after TTL elapses', async () => {
    jest.useFakeTimers();
    try {
      await tryHoldSeats(tripId, ['L3'], holderA, 2);
      expect(await getHeldSeats(tripId)).toContain('L3');

      jest.advanceTimersByTime(2500);

      expect(await getHeldSeats(tripId)).not.toContain('L3');
      const rivalHold = await tryHoldSeats(tripId, ['L3'], holderB, 5);
      expect(rivalHold.success).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
