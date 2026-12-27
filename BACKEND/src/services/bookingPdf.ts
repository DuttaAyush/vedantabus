import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface BookingPassengerItem {
  name?: string;
  age?: string | number;
  gender?: string;
  seat?: string;
}

export interface BookingFareAddon {
  label: string;
  amount: number;
}

export interface BookingFareBreakdown {
  baseFare?: number;
  addons?: BookingFareAddon[];
  discountCode?: string | null;
  discountAmount?: number;
  taxes?: number;
  totalAmount?: number;
}

export interface BookingConfirmationEmailPayload {
  toEmail: string;
  customerName: string;
  bookingType: 'BUS' | 'PACKAGE';
  bookingId: string;
  status: string;
  title: string;
  subtitle?: string;
  travelDateLabel: string;
  departureLabel?: string;
  arrivalLabel?: string;
  durationLabel?: string;
  coachOrTransportLabel?: string;
  busPlate?: string;
  accommodationLabel?: string;
  seatsOrCountLabel?: string;
  passengers: BookingPassengerItem[];
  fareBreakdown?: BookingFareBreakdown | null;
  totalAmount: number;
  currency?: string;
  merchantOrderId: string;
  providerTransactionId?: string | null;
  paymentMethod?: string | null;
  paidAt?: Date | string | null;
}

function formatInr(amount: number): string {
  return `INR ${Number(amount || 0).toLocaleString('en-IN')}`;
}

function asciiSafe(text: string): string {
  return String(text || '')
    .replace(/→|➔/g, '->')
    .replace(/₹/g, 'INR ')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ');
}

/**
 * Generates a compact, print-ready Booking Pass / Tour Voucher PDF buffer.
 */
export async function generateBookingPdfBuffer(details: BookingConfirmationEmailPayload): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`VedantaBus ${details.bookingType === 'PACKAGE' ? 'Tour Voucher' : 'Boarding Pass'} #${details.bookingId}`);
  pdfDoc.setAuthor('VedantaBus');

  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const dark = rgb(0.06, 0.09, 0.16);
  const muted = rgb(0.35, 0.42, 0.51);
  const scarlet = rgb(0.73, 0.11, 0.11);
  const emerald = rgb(0.02, 0.47, 0.34);
  const border = rgb(0.84, 0.87, 0.91);

  let y = 795;
  const left = 44;
  const right = 551;

  const drawText = (text: string, opts: { x?: number; size?: number; bold?: boolean; color?: any; gap?: number } = {}) => {
    const size = opts.size ?? 10;
    page.drawText(asciiSafe(text), {
      x: opts.x ?? left,
      y,
      size,
      font: opts.bold ? fontBold : fontRegular,
      color: opts.color ?? dark,
    });
    y -= opts.gap ?? size + 6;
  };

  const drawRule = (gap = 14) => {
    page.drawLine({ start: { x: left, y: y + 4 }, end: { x: right, y: y + 4 }, thickness: 0.75, color: border });
    y -= gap;
  };

  // Header
  drawText(`VedantaBus  |  Official ${details.bookingType === 'PACKAGE' ? 'Tour Package Voucher' : 'E-Ticket & Boarding Pass'}`, {
    size: 14,
    bold: true,
    gap: 20,
  });
  drawText(details.title, { size: 12, bold: true, color: scarlet, gap: 16 });
  if (details.subtitle) {
    drawText(details.subtitle, { size: 9.5, color: muted, gap: 15 });
  }
  drawText(`Booking ID: #${details.bookingId}   |   Status: ${details.status.toUpperCase()}   |   Order: ${details.merchantOrderId}`, {
    size: 9.5,
    bold: true,
    gap: 14,
  });
  drawRule(16);

  // Journey / Booking Summary
  drawText('JOURNEY & BOOKING SUMMARY', { size: 10, bold: true, color: muted, gap: 15 });
  const summaryLines: Array<[string, string]> = [['Travel Date', details.travelDateLabel]];
  if (details.departureLabel) summaryLines.push(['Departure', details.departureLabel]);
  if (details.arrivalLabel) summaryLines.push(['Arrival', details.arrivalLabel]);
  if (details.durationLabel) summaryLines.push(['Duration', details.durationLabel]);
  if (details.accommodationLabel) summaryLines.push(['Accommodation', details.accommodationLabel]);
  if (details.coachOrTransportLabel) summaryLines.push(['Coach / Transport', details.coachOrTransportLabel]);
  if (details.busPlate) summaryLines.push(['Bus Plate', details.busPlate]);
  if (details.seatsOrCountLabel) {
    summaryLines.push([details.bookingType === 'PACKAGE' ? 'Travellers' : 'Seats', details.seatsOrCountLabel]);
  }
  for (const [label, value] of summaryLines) {
    drawText(`${label}: ${value}`, { size: 9.5, gap: 14 });
  }
  drawRule(16);

  // Passenger / Traveller Details
  drawText(details.bookingType === 'PACKAGE' ? 'TRAVELLER DETAILS' : 'PASSENGER DETAILS', {
    size: 10,
    bold: true,
    color: muted,
    gap: 15,
  });
  const paxList = details.passengers.length > 0 ? details.passengers : [{ name: details.customerName }];
  paxList.forEach((p, idx) => {
    if (y < 140) return;
    const ageGender = [p.age ? `${p.age} Yrs` : '', p.gender || ''].filter(Boolean).join(' / ') || '-';
    const allocation = p.seat || (details.bookingType === 'PACKAGE' ? 'Included' : `Seat ${idx + 1}`);
    drawText(`${idx + 1}. ${p.name || `Traveller ${idx + 1}`} (${ageGender}) - ${allocation}`, { size: 9.5, gap: 14 });
  });
  drawRule(16);

  // Fare Breakdown
  drawText('FARE BREAKDOWN', { size: 10, bold: true, color: muted, gap: 15 });
  const fb = details.fareBreakdown;
  const total = Number(fb?.totalAmount ?? details.totalAmount ?? 0);
  const hasStructured = Boolean(fb && typeof fb.baseFare === 'number');
  const taxes = hasStructured ? Number(fb!.taxes || 0) : Math.round(total - total / 1.05);
  const baseFare = hasStructured ? Number(fb!.baseFare) : Math.max(0, total - taxes);
  const addons = Array.isArray(fb?.addons) ? fb!.addons : [];
  const discountAmount = Number(fb?.discountAmount || 0);

  drawText(`Base Ticket / Package Fare: ${formatInr(baseFare)}`, { size: 9.5, gap: 14 });
  for (const addon of addons) {
    drawText(`${addon.label}: +${formatInr(Number(addon.amount || 0))}`, { size: 9.5, gap: 14 });
  }
  if (discountAmount > 0) {
    drawText(`Coupon Discount${fb?.discountCode ? ` (${fb.discountCode})` : ''}: -${formatInr(discountAmount)}`, {
      size: 9.5,
      color: emerald,
      gap: 14,
    });
  }
  drawText(`GST & Taxes (5%): ${formatInr(taxes)}`, { size: 9.5, gap: 14 });
  drawText('Convenience / Aggregator Fee: INR 0 (FREE)', { size: 9.5, color: emerald, gap: 16 });
  drawText(`Total Amount: ${formatInr(total)}`, { size: 11.5, bold: true, color: scarlet, gap: 18 });
  drawRule(14);

  // Payment & Support Footer
  drawText(`HDFC Txn: ${details.providerTransactionId || details.merchantOrderId}   |   Method: ${details.paymentMethod || 'HDFC SmartGateway'}`, {
    size: 8.5,
    color: muted,
    gap: 13,
  });
  if (details.paidAt) {
    drawText(`Confirmed On: ${new Date(details.paidAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`, {
      size: 8.5,
      color: muted,
      gap: 13,
    });
  }
  drawText('24x7 Support: +91-8208024895   |   Please carry a valid government photo ID during travel.', {
    size: 8.5,
    color: muted,
    gap: 12,
  });

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return Buffer.from(bytes);
}
