export function toSeatStatusMap(raw: unknown): Record<string, string> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, string>) };
  }
  return {};
}

export function clearSeatGenderMarkers(
  currentStatuses: Record<string, string>,
  seatIds: string[]
): boolean {
  let changed = false;
  for (const sId of seatIds) {
    if (currentStatuses[sId] === 'ladies' || currentStatuses[sId] === 'male') {
      delete currentStatuses[sId];
      changed = true;
    }
  }
  return changed;
}

export function applySeatGenderMarkers(
  currentStatuses: Record<string, string>,
  selectedSeats: any[]
): boolean {
  let changed = false;
  for (const s of selectedSeats) {
    const sId = String(s?.id || s).trim();
    if (!sId) continue;
    const g = String(s?.gender || '').toLowerCase();
    const marker = g === 'female' || g === 'ladies' ? 'ladies' : 'male';
    if (currentStatuses[sId] !== marker) {
      currentStatuses[sId] = marker;
      changed = true;
    }
  }
  return changed;
}

/**
 * Marks overdue Pending bus bookings on a trip as Cancelled, expires their open
 * payments, and clears their gender markers from Trip.seatStatuses.
 */
export async function releaseExpiredTripHolds(
  tx: any,
  tripId: string,
  now: Date = new Date(),
  existingSeatStatuses?: Record<string, string>
): Promise<{ seatStatuses: Record<string, string>; changed: boolean }> {
  const expiredBookings = await tx.busBooking.findMany({
    where: {
      tripId,
      status: 'Pending',
      paymentExpiresAt: { lte: now },
    },
    select: { id: true, seatNumbers: true },
  });

  const seatStatuses =
    existingSeatStatuses !== undefined
      ? existingSeatStatuses
      : toSeatStatusMap(
          (
            await tx.trip.findUnique({
              where: { id: tripId },
              select: { seatStatuses: true },
            })
          )?.seatStatuses
        );

  if (expiredBookings.length === 0) {
    return { seatStatuses, changed: false };
  }

  const expiredIds = expiredBookings.map((b: any) => b.id);
  await tx.busBooking.updateMany({
    where: { id: { in: expiredIds }, status: 'Pending' },
    data: { status: 'Cancelled', paymentExpiresAt: null },
  });
  await tx.payment.updateMany({
    where: { busBookingId: { in: expiredIds }, status: { in: ['CREATED', 'PENDING'] } },
    data: { status: 'EXPIRED' },
  });

  let changed = false;
  for (const eb of expiredBookings) {
    if (clearSeatGenderMarkers(seatStatuses, eb.seatNumbers || [])) {
      changed = true;
    }
  }

  return { seatStatuses, changed };
}
