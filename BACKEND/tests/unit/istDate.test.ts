import {
  formatIstTime,
  getIstDayBounds,
  getIstHoursMinutes,
  setIstTime,
} from '../../src/utils/istDate';

describe('Unit: IST Date Helpers (src/utils/istDate.ts)', () => {
  it('computes exact UTC bounds for an IST calendar day including 00:30 IST (19:00 UTC prev day)', () => {
    // 2026-12-21 00:30 IST == 2026-12-20T19:00:00.000Z
    const earlyMorningIst = new Date('2026-12-20T19:00:00.000Z');
    const { startOfDay, endOfDay } = getIstDayBounds(earlyMorningIst);

    // 2026-12-21 00:00:00.000 IST == 2026-12-20T18:30:00.000Z
    expect(startOfDay.toISOString()).toBe('2026-12-20T18:30:00.000Z');
    // 2026-12-21 23:59:59.999 IST == 2026-12-21T18:29:59.999Z
    expect(endOfDay.toISOString()).toBe('2026-12-21T18:29:59.999Z');

    const hm = getIstHoursMinutes(earlyMorningIst);
    expect(hm).toEqual({ hours: 0, minutes: 30 });
    expect(formatIstTime(earlyMorningIst)).toBe('00:30');
  });

  it('sets IST hours/minutes onto the IST calendar day accurately', () => {
    const day = new Date('2026-12-21T00:00:00.000Z'); // 05:30 IST on 2026-12-21
    const dep = setIstTime(day, 20, 30);
    // 20:30 IST on 2026-12-21 == 15:00 UTC on 2026-12-21
    expect(dep.toISOString()).toBe('2026-12-21T15:00:00.000Z');
  });
});
