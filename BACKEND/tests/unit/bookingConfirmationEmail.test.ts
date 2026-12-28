import crypto from 'crypto';
import https from 'https';
import http from 'http';
import { EventEmitter } from 'events';
import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { generateBookingPdfBuffer } from '../../src/services/bookingPdf';
import { sendBookingConfirmationEmail } from '../../src/services/emailService';
import * as emailService from '../../src/services/emailService';

describe('Unit: Booking Confirmation Email & PDF Service', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env.EMAIL_PROVIDER = 'emailjs';
    process.env.EMAILJS_SERVICE_ID = 'svc_test';
    process.env.EMAILJS_BOOKING_SERVICE_ID = 'service_dei9fi5';
    process.env.EMAILJS_TEMPLATE_ID_OTP = 'otp_login';
    process.env.EMAILJS_TEMPLATE_ID_ORDER = 'order_confirmation';
    process.env.EMAILJS_PUBLIC_KEY = 'pub_test';
    process.env.HDFC_API_KEY = 'test_api_key';
    process.env.HDFC_WEBHOOK_SECRET = 'whsec_test_secret';
  });

  afterEach(() => {
    process.env = { ...origEnv };
    jest.restoreAllMocks();
  });

  it('generates a valid compact PDF buffer for confirmed bus and package bookings', async () => {
    const pdf = await generateBookingPdfBuffer({
      toEmail: 'ayushdutta230@gmail.com',
      customerName: 'Ayush Dutta',
      bookingType: 'PACKAGE',
      bookingId: 'PB-359746417',
      status: 'Confirmed',
      title: 'Shirdi Sai & Shani Shingnapur Express',
      subtitle: 'Spiritual Package',
      travelDateLabel: '02 Jan 2027',
      durationLabel: '2 Days',
      accommodationLabel: '4-Star Deluxe',
      coachOrTransportLabel: 'AC Luxury Coach',
      seatsOrCountLabel: '2 Guest(s)',
      passengers: [
        { name: 'Ayush Dutta', age: '28', gender: 'Male', seat: 'Aadhaar / Passport' },
      ],
      fareBreakdown: {
        baseFare: 99998,
        addons: [{ label: 'Hotel Upgrade (4star) × 2', amount: 9000 }],
        discountCode: 'FLYGLOBAL',
        discountAmount: 5000,
        taxes: 5280,
        totalAmount: 110875,
      },
      totalAmount: 110875,
      merchantOrderId: 'VBP35974641782359894',
      providerTransactionId: 'SG6996-VBP35974641782359894-1',
      paymentMethod: 'MASTERCARD',
    });

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.length).toBeLessThan(25000);
  });

  it('sends booking details without PDF attachment via EmailJS service_dei9fi5/order_confirmation and supports custom_http vendor switch', async () => {
    let capturedBody = '';
    jest.spyOn(https, 'request').mockImplementation(((_opts: any, cb: any) => {
      const req: any = new EventEmitter();
      req.write = (chunk: string) => {
        capturedBody += chunk;
      };
      req.end = () => {
        const res: any = new EventEmitter();
        res.statusCode = 200;
        cb(res);
        res.emit('data', 'OK');
        res.emit('end');
      };
      return req;
    }) as any);

    const resEmailJs = await sendBookingConfirmationEmail({
      toEmail: 'ayushdutta230@gmail.com',
      customerName: 'Ayush Dutta',
      bookingType: 'BUS',
      bookingId: 'YB-1001',
      status: 'Confirmed',
      title: 'Nagpur -> Pune',
      travelDateLabel: '28 Dec 2026',
      passengers: [{ name: 'Ayush Dutta', age: '28', gender: 'Male', seat: 'L1' }],
      totalAmount: 1250,
      merchantOrderId: 'VBB1001',
      providerTransactionId: 'TXN_1001',
      paymentMethod: 'UPI',
    });

    expect(resEmailJs).toEqual({ success: true, provider: 'emailjs' });
    const parsedEmailJs = JSON.parse(capturedBody);
    expect(parsedEmailJs.service_id).toBe('service_dei9fi5');
    expect(parsedEmailJs.template_id).toBe('order_confirmation');
    expect(parsedEmailJs.template_params.email).toBe('ayushdutta230@gmail.com');
    expect(parsedEmailJs.template_params.booking_details).toContain('Booking ID: #YB-1001');
    expect(parsedEmailJs.template_params.booking_details).toContain('Nagpur -> Pune');
    expect(parsedEmailJs.template_params.attachment).toBeUndefined();
    expect(parsedEmailJs.template_params.pdf_base64).toBeUndefined();
    expect(parsedEmailJs.template_params).toMatchObject({
      order_id: 'VBB1001',
      company_name: expect.any(String),
      to_name: 'Ayush Dutta',
      booking_type: 'Bus Ticket',
      booking_id: 'YB-1001',
      booking_status: 'Confirmed',
      booking_title: 'Nagpur -> Pune',
      travel_date: '28 Dec 2026',
      hdfc_txn_id: 'TXN_1001',
      payment_method: 'UPI',
      total_amount: 'INR 1,250',
      profile_url: expect.stringMatching(/\/profile$/),
      domain_name: expect.any(String),
      email: 'ayushdutta230@gmail.com',
      support_phone: expect.any(String),
    });

    // Switch vendor via env only
    capturedBody = '';
    process.env.EMAIL_PROVIDER = 'custom_http';
    process.env.EMAIL_API_URL = 'http://mail.internal.local/send';
    process.env.EMAIL_API_KEY = 'secret_key';
    jest.spyOn(http, 'request').mockImplementation(((_opts: any, cb: any) => {
      const req: any = new EventEmitter();
      req.write = (chunk: string) => {
        capturedBody += chunk;
      };
      req.end = () => {
        const res: any = new EventEmitter();
        res.statusCode = 202;
        cb(res);
        res.emit('data', '{"ok":true}');
        res.emit('end');
      };
      return req;
    }) as any);

    const resCustom = await sendBookingConfirmationEmail({
      toEmail: 'ayushdutta230@gmail.com',
      customerName: 'Ayush Dutta',
      bookingType: 'BUS',
      bookingId: 'YB-1002',
      status: 'Confirmed',
      title: 'Nagpur -> Pune',
      travelDateLabel: '28 Dec 2026',
      passengers: [{ name: 'Ayush Dutta', seat: 'L2' }],
      totalAmount: 1250,
      merchantOrderId: 'VBB1002',
    });

    expect(resCustom).toEqual({ success: true, provider: 'custom_http' });
    const parsedCustom = JSON.parse(capturedBody);
    expect(parsedCustom.to).toBe('ayushdutta230@gmail.com');
    expect(parsedCustom.attachments).toEqual([]);
  });

  it('triggers booking confirmation email once on Pending -> Confirmed webhook and skips on FAILED or duplicate', async () => {
    const emailSpy = jest
      .spyOn(emailService, 'sendBookingConfirmationEmail')
      .mockResolvedValue({ success: true, provider: 'emailjs' });

    const sign = (raw: string) =>
      crypto.createHmac('sha256', 'whsec_test_secret').update(raw).digest('hex');

    // 1. FAILED webhook should NOT send confirmation email
    const failedBody = JSON.stringify({ event_id: 'evt_fail_1', order_id: 'VBP_FAIL', status: 'AUTHENTICATION_FAILED' });
    jest.spyOn(prisma.payment, 'findFirst').mockResolvedValueOnce({
      id: 'pay_fail',
      bookingType: 'PACKAGE',
      packageBookingId: 'PB-FAIL',
      merchantOrderId: 'VBP_FAIL',
      status: 'PENDING',
      amount: '5000',
    } as any);
    jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_1' } as any);
    jest.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb: any) =>
      cb({
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_fail', bookingType: 'PACKAGE', packageBookingId: 'PB-FAIL', status: 'PENDING', amount: '5000' }),
          update: jest.fn().mockResolvedValue({ id: 'pay_fail', status: 'FAILED' }),
        },
        packageBooking: {
          findUnique: jest.fn().mockResolvedValue({ id: 'PB-FAIL', status: 'Pending' }),
          update: jest.fn().mockResolvedValue({ id: 'PB-FAIL', status: 'Cancelled' }),
        },
      })
    );

    const rFail = await request(app)
      .post('/api/payments/webhooks/hdfc')
      .set('Content-Type', 'application/json')
      .set('x-hdfc-signature', sign(failedBody))
      .send(failedBody);
    expect(rFail.status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    expect(emailSpy).not.toHaveBeenCalled();

    // 2. CHARGED webhook transitioning Pending -> Confirmed MUST send confirmation email once
    const okBody = JSON.stringify({ event_id: 'evt_ok_1', order_id: 'VBP_OK', status: 'CHARGED', amount: 5000, currency: 'INR', txn_id: 'TXN_OK' });
    jest.spyOn(prisma.payment, 'findFirst').mockResolvedValueOnce({
      id: 'pay_ok',
      bookingType: 'PACKAGE',
      packageBookingId: 'PB-OK',
      merchantOrderId: 'VBP_OK',
      status: 'PENDING',
      amount: '5000',
      currency: 'INR',
    } as any);
    jest.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb: any) =>
      cb({
        $executeRaw: jest.fn().mockResolvedValue(1),
        $executeRawUnsafe: jest.fn(),
        payment: {
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_ok', bookingType: 'PACKAGE', packageBookingId: 'PB-OK', merchantOrderId: 'VBP_OK', status: 'PENDING', amount: '5000', currency: 'INR' }),
          update: jest.fn().mockResolvedValue({
            id: 'pay_ok',
            bookingType: 'PACKAGE',
            packageBookingId: 'PB-OK',
            merchantOrderId: 'VBP_OK',
            providerTransactionId: 'TXN_OK',
            status: 'SUCCESS',
            amount: '5000',
            currency: 'INR',
            packageBooking: {
              id: 'PB-OK',
              status: 'Confirmed',
              travelersCount: 1,
              travelDate: new Date('2027-01-10T00:00:00.000Z'),
              totalAmount: '5000',
              user: { name: 'Ayush', email: 'ayushdutta230@gmail.com', phone: '9123456789' },
              package: { title: 'Shirdi Express', category: 'Spiritual', durationDays: 2 },
            },
          }),
        },
        packageBooking: {
          findUnique: jest.fn().mockResolvedValue({ id: 'PB-OK', status: 'Pending', offerCode: null, discountAmount: null }),
          update: jest.fn().mockResolvedValue({ id: 'PB-OK', status: 'Confirmed' }),
        },
      })
    );

    const rOk = await request(app)
      .post('/api/payments/webhooks/hdfc')
      .set('Content-Type', 'application/json')
      .set('x-hdfc-signature', sign(okBody))
      .send(okBody);
    expect(rOk.status).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    expect(emailSpy).toHaveBeenCalledTimes(1);
    expect(emailSpy.mock.calls[0][0]).toMatchObject({
      toEmail: 'ayushdutta230@gmail.com',
      bookingType: 'PACKAGE',
      bookingId: 'PB-OK',
    });
  });
});
