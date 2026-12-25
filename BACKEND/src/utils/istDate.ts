const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the UTC Date bounds [startOfDay, endOfDay] corresponding to the
 * IST (Asia/Kolkata, UTC+05:30) calendar day of `date`.
 */
export function getIstDayBounds(date: Date): { startOfDay: Date; endOfDay: Date } {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  const y = istShifted.getUTCFullYear();
  const m = istShifted.getUTCMonth();
  const d = istShifted.getUTCDate();

  const startMs = Date.UTC(y, m, d, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endMs = Date.UTC(y, m, d, 23, 59, 59, 999) - IST_OFFSET_MS;
  return {
    startOfDay: new Date(startMs),
    endOfDay: new Date(endMs),
  };
}

/**
 * Returns { hours, minutes } in IST (Asia/Kolkata) for a given Date.
 */
export function getIstHoursMinutes(date: Date): { hours: number; minutes: number } {
  const istShifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    hours: istShifted.getUTCHours(),
    minutes: istShifted.getUTCMinutes(),
  };
}

/**
 * Builds a UTC Date representing `hours:minutes` IST on the IST calendar day of `targetDate`.
 */
export function setIstTime(targetDate: Date, hours: number, minutes: number): Date {
  const istShifted = new Date(targetDate.getTime() + IST_OFFSET_MS);
  const y = istShifted.getUTCFullYear();
  const m = istShifted.getUTCMonth();
  const d = istShifted.getUTCDate();

  return new Date(Date.UTC(y, m, d, hours, minutes, 0, 0) - IST_OFFSET_MS);
}

/**
 * Formats a Date as HH:MM (24h) in IST.
 */
export function formatIstTime(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
}

const SHORT_MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/**
 * Parses ISO dates or human-readable strings like "24 Oct" into a Date, or returns null.
 */
export function parseFlexibleDate(dateInput: any): Date | null {
  if (!dateInput) return null;
  const d1 = new Date(dateInput);
  if (!isNaN(d1.getTime()) && d1.getFullYear() > 2020) return d1;
  const match = String(dateInput).match(/(\d{1,2})\s+([A-Za-z]{3,9})/);
  if (match) {
    const day = parseInt(match[1], 10);
    const monthKey = match[2].toLowerCase().slice(0, 3);
    if (SHORT_MONTHS[monthKey] !== undefined) {
      const d = new Date(new Date().getFullYear(), SHORT_MONTHS[monthKey], day);
      if (!isNaN(d.getTime())) return d;
    }
  }
  return null;
}
