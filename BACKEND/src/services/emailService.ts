import https from 'https';
import http from 'http';
import { URL } from 'url';
import { BookingConfirmationEmailPayload } from './bookingPdf';

export interface EmailSendResult {
  success: boolean;
  provider: 'emailjs' | 'custom_http' | 'fallback';
}

export interface EmailMessageRequest {
  toEmail: string;
  toName?: string;
  subject: string;
  textBody: string;
  serviceIdOverride?: string;
  templateIdOverride?: string;
  templateParams?: Record<string, any>;
  attachments?: Array<{
    filename: string;
    contentType: string;
    contentBase64: string;
  }>;
}

/**
 * Single centralized Email Vendor Configuration.
 * Changing the email vendor or base/API URL only requires updating this config (or env vars).
 */
export function getEmailVendorConfig() {
  return {
    provider: (process.env.EMAIL_PROVIDER || 'emailjs').trim().toLowerCase(),
    emailJsApiUrl: (process.env.EMAILJS_API_URL || 'https://api.emailjs.com/api/v1.0/email/send').trim(),
    emailJsServiceId: process.env.EMAILJS_SERVICE_ID || '',
    emailJsBookingServiceId: process.env.EMAILJS_BOOKING_SERVICE_ID || process.env.EMAILJS_SERVICE_ID || 'service_dei9fi5',
    emailJsOtpTemplateId: process.env.EMAILJS_TEMPLATE_ID_OTP || process.env.EMAILJS_TEMPLATE_ID || '',
    emailJsBookingTemplateId:
      process.env.EMAILJS_TEMPLATE_ID_ORDER ||
      process.env.EMAILJS_TEMPLATE_ID_Order ||
      process.env.EMAILJS_BOOKING_TEMPLATE_ID ||
      'order_confirmation',
    emailJsPublicKey: process.env.EMAILJS_PUBLIC_KEY || '',
    emailJsPrivateKey: process.env.EMAILJS_PRIVATE_KEY || '',
    companyMail: process.env.EMAILJS_COMPANY_MAIL || 'support@vedantabus.co.in',
    customApiUrl: (process.env.EMAIL_API_URL || process.env.EMAIL_API_BASE_URL || '').trim(),
    customApiKey: process.env.EMAIL_API_KEY || '',
    fromEmail: process.env.EMAIL_FROM || 'VedantaBus Bookings <no-reply@vedantabus.co.in>',
  };
}

export function isEmailConfigured(): boolean {
  const cfg = getEmailVendorConfig();
  if (cfg.provider === 'custom_http') {
    return Boolean(cfg.customApiUrl);
  }
  return Boolean(cfg.emailJsBookingServiceId && cfg.emailJsBookingTemplateId && cfg.emailJsPublicKey);
}

function postJson(urlString: string, body: Record<string, any>, extraHeaders: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  const parsed = new URL(urlString);
  const payload = JSON.stringify(body);
  const transport = parsed.protocol === 'http:' ? http : https;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...extraHeaders,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode || 0, body: data });
        });
      }
    );

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

/**
 * Vendor-isolated email dispatch entry point.
 * Swap or add providers here without touching booking, payment, or auth callers.
 */
export async function sendEmail(message: EmailMessageRequest): Promise<EmailSendResult> {
  const cfg = getEmailVendorConfig();

  if (cfg.provider === 'custom_http' && cfg.customApiUrl) {
    try {
      const resp = await postJson(
        cfg.customApiUrl,
        {
          from: cfg.fromEmail,
          to: message.toEmail,
          toName: message.toName || message.toEmail.split('@')[0],
          subject: message.subject,
          text: message.textBody,
          attachments: message.attachments || [],
          metadata: message.templateParams || {},
        },
        cfg.customApiKey ? { Authorization: `Bearer ${cfg.customApiKey}` } : {}
      );
      if (resp.status >= 200 && resp.status < 300) {
        return { success: true, provider: 'custom_http' };
      }
      console.warn('[EmailService] Custom HTTP email API returned non-2xx:', resp.status, resp.body);
      return { success: false, provider: 'fallback' };
    } catch (err: any) {
      console.error('[EmailService] Network error calling custom HTTP email API:', err?.message || err);
      return { success: false, provider: 'fallback' };
    }
  }

  // Default provider: EmailJS server-side REST API
  const serviceId = message.serviceIdOverride || cfg.emailJsServiceId;
  const templateId = message.templateIdOverride || cfg.emailJsOtpTemplateId;
  if (!serviceId || !templateId || !cfg.emailJsPublicKey) {
    console.warn(
      '[EmailJS] Env not configured for email (missing EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID_OTP/ORDER, or EMAILJS_PUBLIC_KEY).'
    );
    return { success: false, provider: 'fallback' };
  }

  const firstPdf = message.attachments?.[0];
  const payload = {
    service_id: serviceId,
    template_id: templateId,
    user_id: cfg.emailJsPublicKey,
    ...(cfg.emailJsPrivateKey ? { accessToken: cfg.emailJsPrivateKey } : {}),
    template_params: {
      to_email: message.toEmail,
      email: message.toEmail,
      to_name: message.toName || message.toEmail.split('@')[0],
      subject: message.subject,
      message: message.textBody,
      text: message.textBody,
      companymail: cfg.companyMail,
      app_name: process.env.COMPANY_NAME || 'VedantaBus',
      company_name: process.env.COMPANY_NAME || 'VedantaBus',
      domain_url: (process.env.FRONTEND_URL || 'https://vedantabus.co.in').replace(/\/+$/, ''),
      domain_name: (process.env.FRONTEND_URL || 'https://vedantabus.co.in').replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
      profile_url: `${(process.env.FRONTEND_URL || 'https://vedantabus.co.in').replace(/\/+$/, '')}/profile`,
      support_phone: process.env.SUPPORT_PHONE || '+91-8208024895',
      ...(firstPdf
        ? {
            attachment: `data:${firstPdf.contentType};base64,${firstPdf.contentBase64}`,
            pdf_base64: firstPdf.contentBase64,
            pdf_filename: firstPdf.filename,
          }
        : {}),
      ...(message.templateParams || {}),
    },
  };

  try {
    const resp = await postJson(cfg.emailJsApiUrl, payload);
    if (resp.status >= 200 && resp.status < 300) {
      return { success: true, provider: 'emailjs' };
    }
    console.warn('[EmailJS] API returned non-200:', resp.status, resp.body);
    return { success: false, provider: 'fallback' };
  } catch (err: any) {
    console.error('[EmailJS] Network error while sending email:', err?.message || err);
    return { success: false, provider: 'fallback' };
  }
}

export function formatBookingConfirmationText(details: BookingConfirmationEmailPayload): string {
  const fb = details.fareBreakdown;
  const total = Number(fb?.totalAmount ?? details.totalAmount ?? 0);
  const hasStructured = Boolean(fb && typeof fb.baseFare === 'number');
  const taxes = hasStructured ? Number(fb!.taxes || 0) : Math.round(total - total / 1.05);
  const baseFare = hasStructured ? Number(fb!.baseFare) : Math.max(0, total - taxes);
  const addons = Array.isArray(fb?.addons) ? fb!.addons : [];
  const discountAmount = Number(fb?.discountAmount || 0);

  const lines: string[] = [
    `Dear ${details.customerName || 'Traveller'},`,
    '',
    `Your VedantaBus ${details.bookingType === 'PACKAGE' ? 'Tour Package' : 'Bus Ticket'} booking is CONFIRMED.`,
    '',
    `Booking ID: #${details.bookingId}`,
    `Status: ${details.status}`,
    `${details.bookingType === 'PACKAGE' ? 'Package' : 'Route'}: ${details.title}`,
    `Travel Date: ${details.travelDateLabel}`,
  ];

  if (details.departureLabel) lines.push(`Departure: ${details.departureLabel}`);
  if (details.arrivalLabel) lines.push(`Arrival: ${details.arrivalLabel}`);
  if (details.durationLabel) lines.push(`Duration: ${details.durationLabel}`);
  if (details.accommodationLabel) lines.push(`Accommodation: ${details.accommodationLabel}`);
  if (details.coachOrTransportLabel) lines.push(`Coach / Transport: ${details.coachOrTransportLabel}`);
  if (details.busPlate) lines.push(`Bus Plate: ${details.busPlate}`);
  if (details.seatsOrCountLabel) {
    lines.push(`${details.bookingType === 'PACKAGE' ? 'Travellers' : 'Seats'}: ${details.seatsOrCountLabel}`);
  }

  lines.push('', details.bookingType === 'PACKAGE' ? 'Travellers:' : 'Passengers:');
  const paxList = details.passengers.length > 0 ? details.passengers : [{ name: details.customerName }];
  paxList.forEach((p, idx) => {
    const ageGender = [p.age ? `${p.age} Yrs` : '', p.gender || ''].filter(Boolean).join(' / ') || '-';
    const alloc = p.seat || (details.bookingType === 'PACKAGE' ? 'Included' : `Seat ${idx + 1}`);
    lines.push(`  ${idx + 1}. ${p.name || `Traveller ${idx + 1}`} (${ageGender}) - ${alloc}`);
  });

  lines.push('', 'Fare Breakdown:');
  lines.push(`  Base Fare: INR ${baseFare.toLocaleString('en-IN')}`);
  for (const a of addons) {
    lines.push(`  ${a.label}: +INR ${Number(a.amount || 0).toLocaleString('en-IN')}`);
  }
  if (discountAmount > 0) {
    lines.push(`  Coupon Discount${fb?.discountCode ? ` (${fb.discountCode})` : ''}: -INR ${discountAmount.toLocaleString('en-IN')}`);
  }
  lines.push(`  GST & Taxes (5%): INR ${taxes.toLocaleString('en-IN')}`);
  lines.push(`  Total Amount: INR ${total.toLocaleString('en-IN')}`);

  lines.push(
    '',
    `Order ID: ${details.merchantOrderId}`,
    `HDFC Txn: ${details.providerTransactionId || details.merchantOrderId}`,
    ...(details.paymentMethod ? [`Payment Method: ${details.paymentMethod}`] : []),
    '',
    'You can view or print your official booking PDF anytime in My Profile -> Upcoming Trips.',
    `24x7 Support: ${process.env.SUPPORT_PHONE || '+91-8208024895'}`,
    `Thank you for choosing ${process.env.COMPANY_NAME || 'VedantaBus'}!`
  );

  return lines.join('\n');
}

export async function sendBookingConfirmationEmail(details: BookingConfirmationEmailPayload): Promise<EmailSendResult> {
  if (!details.toEmail) {
    return { success: false, provider: 'fallback' };
  }
  const cfg = getEmailVendorConfig();
  const textBody = formatBookingConfirmationText(details);

  return sendEmail({
    toEmail: details.toEmail,
    toName: details.customerName,
    subject: `Booking Confirmed #${details.bookingId} — ${details.title} | ${process.env.COMPANY_NAME || 'VedantaBus'}`,
    textBody,
    serviceIdOverride: cfg.emailJsBookingServiceId,
    templateIdOverride: cfg.emailJsBookingTemplateId,
    templateParams: {
      booking_id: details.bookingId,
      booking_type: details.bookingType === 'PACKAGE' ? 'Tour Package' : 'Bus Ticket',
      booking_status: details.status,
      booking_title: details.title,
      travel_date: details.travelDateLabel,
      total_amount: `INR ${Number(details.totalAmount || 0).toLocaleString('en-IN')}`,
      order_id: details.merchantOrderId,
      hdfc_txn_id: details.providerTransactionId || details.merchantOrderId,
      payment_method: details.paymentMethod || 'HDFC SmartGateway',
      booking_details: textBody,
    },
  });
}
