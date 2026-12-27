import crypto from 'crypto';
import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/prisma';
import { generateAccessToken } from '../../src/middleware/auth';
import * as hdfc from '../../src/services/hdfcSmartGateway';
import * as seatLock from '../../src/utils/seatLock';

describe('Unit/Mocked Integration: HDFC Payment Lifecycle', () => {
  const origEnv = { ...process.env };
  const userToken = generateAccessToken('user_1', 'USER');
  const otherUserToken = generateAccessToken('user_2', 'USER');
  const adminToken = generateAccessToken('admin_1', 'ADMIN');

  beforeEach(() => {
    process.env.HDFC_API_KEY = 'test_api_key';
    process.env.HDFC_MERCHANT_ID = 'test_merchant';
    process.env.HDFC_PAYMENT_PAGE_CLIENT_ID = 'test_client';
    process.env.HDFC_RETURN_URL = 'https://staging.vedantabus.co.in/payment/return';
    process.env.HDFC_WEBHOOK_SECRET = 'whsec_test_secret';
    delete process.env.EMAILJS_SERVICE_ID;
  });

  afterEach(() => {
    process.env = { ...origEnv };
    jest.restoreAllMocks();
  });

  describe('POST /api/payments/sessions', () => {
    it('requires authentication and required fields', async () => {
      const unauth = await request(app).post('/api/payments/sessions').send({});
      expect(unauth.status).toBe(401);

      const bad = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ bookingType: 'BUS' });
      expect(bad.status).toBe(400);
    });

    it('creates a pending payment using server-side booking amount and reuses idempotent sessions', async () => {
      const future = new Date(Date.now() + 4 * 60 * 1000);
      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'YB-1001',
            userId: 'user_1',
            status: 'Pending',
            totalAmount: '1250.00',
            paymentExpiresAt: future,
            user: { email: 'u1@test.local', phone: '9876543210' },
          }),
        },
        packageBooking: { findUnique: jest.fn() },
        payment: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: 'pay_1',
            bookingType: 'BUS',
            busBookingId: 'YB-1001',
            merchantOrderId: 'VBB1001',
            amount: '1250.00',
            status: 'CREATED',
            expiresAt: future,
          }),
        },
      };
      jest.spyOn(prisma, '$transaction').mockImplementation((fn: any) => fn(txMock));
      jest.spyOn(hdfc, 'createHdfcCheckoutSession').mockResolvedValue({
        providerOrderId: 'VBB1001',
        sessionId: 'sess_1',
        checkoutUrl: 'https://smartgatewayuat.hdfcbank.com/pay/sess_1',
        payload: { id: 'sess_1' },
      });
      jest.spyOn(prisma.payment, 'update').mockResolvedValue({
        id: 'pay_1',
        bookingType: 'BUS',
        busBookingId: 'YB-1001',
        merchantOrderId: 'VBB1001',
        providerOrderId: 'VBB1001',
        checkoutSessionId: 'sess_1',
        amount: '1250.00',
        status: 'PENDING',
        expiresAt: future,
      } as any);

      const res = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ bookingType: 'BUS', bookingId: 'YB-1001', idempotencyKey: 'idem_1' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.checkout.checkoutUrl).toBe('https://smartgatewayuat.hdfcbank.com/pay/sess_1');
      expect(hdfc.createHdfcCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 1250, customerId: 'user_1' })
      );
      expect(txMock.$executeRaw).toHaveBeenCalled();

      // Duplicate idempotencyKey for another booking -> 409
      txMock.payment.findUnique.mockResolvedValue({
        id: 'pay_1',
        busBookingId: 'YB-OTHER',
        status: 'PENDING',
        expiresAt: future,
      } as any);
      const conflict = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ bookingType: 'BUS', bookingId: 'YB-1001', idempotencyKey: 'idem_1' });
      expect(conflict.status).toBe(409);

      // In-flight CREATED payment -> 409 instead of returning checkout: null
      txMock.payment.findUnique.mockResolvedValue(null);
      txMock.payment.findFirst.mockResolvedValue({
        id: 'pay_inflight',
        busBookingId: 'YB-1001',
        status: 'CREATED',
        gatewayPayload: null,
        expiresAt: future,
      } as any);
      const inflightRes = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ bookingType: 'BUS', bookingId: 'YB-1001', idempotencyKey: 'idem_2' });
      expect(inflightRes.status).toBe(409);
    });

    it('marks Payment FAILED on transient gateway 502 without cancelling valid Pending booking and allows retry', async () => {
      const future = new Date(Date.now() + 4 * 60 * 1000);
      const busUpdateSpy = jest.spyOn(prisma.busBooking, 'update');
      const paymentUpdateSpy = jest.spyOn(prisma.payment, 'update').mockResolvedValue({
        id: 'pay_retry_2',
        bookingType: 'BUS',
        busBookingId: 'YB-RETRY',
        merchantOrderId: 'VBBRETRY2',
        status: 'PENDING',
        expiresAt: future,
      } as any);

      const txMock1 = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'YB-RETRY',
            userId: 'user_1',
            status: 'Pending',
            totalAmount: '900.00',
            paymentExpiresAt: future,
            user: { email: 'u1@test.local', phone: '9876543210' },
          }),
        },
        packageBooking: { findUnique: jest.fn() },
        payment: {
          findUnique: jest.fn().mockResolvedValue(null),
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({
            id: 'pay_retry_1',
            bookingType: 'BUS',
            busBookingId: 'YB-RETRY',
            merchantOrderId: 'VBBRETRY1',
            amount: '900.00',
            status: 'CREATED',
            expiresAt: future,
          }),
        },
      };
      const txMock2 = {
        ...txMock1,
        payment: {
          ...txMock1.payment,
          create: jest.fn().mockResolvedValue({
            id: 'pay_retry_2',
            bookingType: 'BUS',
            busBookingId: 'YB-RETRY',
            merchantOrderId: 'VBBRETRY2',
            amount: '900.00',
            status: 'CREATED',
            expiresAt: future,
          }),
        },
      };

      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce((fn: any) => fn(txMock1))
        .mockImplementationOnce((fn: any) => fn(txMock2));

      jest
        .spyOn(hdfc, 'createHdfcCheckoutSession')
        .mockRejectedValueOnce(new Error('HDFC upstream 502'))
        .mockResolvedValueOnce({
          providerOrderId: 'VBBRETRY2',
          sessionId: 'sess_retry_2',
          checkoutUrl: 'https://smartgatewayuat.hdfcbank.com/pay/sess_retry_2',
          payload: { id: 'sess_retry_2' },
        });

      const firstAttempt = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ bookingType: 'BUS', bookingId: 'YB-RETRY', idempotencyKey: 'idem_fail_1' });

      expect(firstAttempt.status).toBe(502);
      expect(busUpdateSpy).not.toHaveBeenCalled();
      expect(paymentUpdateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'pay_retry_1' },
          data: expect.objectContaining({ status: 'FAILED' }),
        })
      );

      const retryAttempt = await request(app)
        .post('/api/payments/sessions')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ bookingType: 'BUS', bookingId: 'YB-RETRY', idempotencyKey: 'idem_retry_2' });

      expect(retryAttempt.status).toBe(201);
      expect(retryAttempt.body.checkout.checkoutUrl).toBe(
        'https://smartgatewayuat.hdfcbank.com/pay/sess_retry_2'
      );
    });
  });

  describe('GET /api/payments/:id', () => {
    it('enforces owner/admin authorization and expires overdue pending payments after checking HDFC', async () => {
      const past = new Date(Date.now() - 60_000);
      jest
        .spyOn(prisma.payment, 'findUnique')
        .mockResolvedValueOnce({
          id: 'pay_exp',
          status: 'PENDING',
          merchantOrderId: 'VBBEXP',
          busBookingId: 'YB-EXP',
          expiresAt: past,
          busBooking: { userId: 'user_1' },
          refunds: [],
        } as any)
        .mockResolvedValueOnce({
          id: 'pay_exp',
          status: 'PENDING',
          merchantOrderId: 'VBBEXP',
          busBookingId: 'YB-EXP',
          expiresAt: past,
          busBooking: { userId: 'user_1' },
          refunds: [],
        } as any)
        .mockResolvedValueOnce({
          id: 'pay_exp',
          status: 'EXPIRED',
          merchantOrderId: 'VBBEXP',
          busBookingId: 'YB-EXP',
          expiresAt: past,
          busBooking: { id: 'YB-EXP', userId: 'user_1', status: 'Cancelled' },
          refunds: [],
        } as any);

      const forbidden = await request(app)
        .get('/api/payments/pay_exp')
        .set('Authorization', `Bearer ${otherUserToken}`);
      expect(forbidden.status).toBe(403);

      const statusSpy = jest.spyOn(hdfc, 'getHdfcOrderStatus').mockResolvedValue({
        status: 'PENDING',
        raw: { status: 'NEW' },
      } as any);

      const txMock = {
        payment: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_exp', status: 'EXPIRED' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({ status: 'Pending', tripId: 'trip_1', seatNumbers: ['L1'] }),
          update: jest.fn().mockResolvedValue({ id: 'YB-EXP', tripId: 'trip_1', seatNumbers: ['L1'] }),
        },
        trip: {
          findUnique: jest.fn().mockResolvedValue({ seatStatuses: { L1: 'male', L2: 'ladies' } }),
          update: jest.fn().mockResolvedValue({}),
        },
        packageBooking: { findUnique: jest.fn(), update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementation((fn: any) => fn(txMock));

      const res = await request(app)
        .get('/api/payments/pay_exp')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(statusSpy).toHaveBeenCalledWith('VBBEXP', 'user_1');
      expect(res.body.payment.status).toBe('EXPIRED');
      expect(txMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-EXP' },
        data: { status: 'Cancelled', paymentExpiresAt: null },
      });
      expect(txMock.trip.update).toHaveBeenCalledWith({
        where: { id: 'trip_1' },
        data: { seatStatuses: { L2: 'ladies' } },
      });
    });

    it('confirms overdue pending payment if HDFC reports CHARGED on return (4:59 -> 5:01)', async () => {
      const past = new Date(Date.now() - 10_000);
      jest
        .spyOn(prisma.payment, 'findUnique')
        .mockResolvedValueOnce({
          id: 'pay_late_ok',
          status: 'PENDING',
          merchantOrderId: 'VBBLATE',
          busBookingId: 'YB-LATE',
          packageBookingId: null,
          expiresAt: past,
          busBooking: { userId: 'user_1' },
          refunds: [],
        } as any)
        .mockResolvedValueOnce({
          id: 'pay_late_ok',
          status: 'SUCCESS',
          merchantOrderId: 'VBBLATE',
          busBookingId: 'YB-LATE',
          packageBookingId: null,
          expiresAt: past,
          busBooking: { id: 'YB-LATE', userId: 'user_1', status: 'Confirmed' },
          refunds: [],
        } as any);

      jest.spyOn(hdfc, 'getHdfcOrderStatus').mockResolvedValue({
        status: 'SUCCESS',
        providerOrderId: 'VBBLATE',
        transactionId: 'txn_late_1',
        paymentMethod: 'CARD',
        amount: '1250.00',
        currency: 'INR',
        raw: { status: 'CHARGED' },
      } as any);
      jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_late' } as any);

      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_late_ok',
            busBookingId: 'YB-LATE',
            packageBookingId: null,
            status: 'PENDING',
            paidAt: null,
            amount: '1250.00',
            currency: 'INR',
          }),
          update: jest.fn().mockResolvedValue({ id: 'pay_late_ok', status: 'SUCCESS' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'YB-LATE',
            tripId: 'trip_1',
            seatNumbers: ['L1'],
            status: 'Pending',
            offerCode: null,
            discountAmount: null,
          }),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({ id: 'YB-LATE', status: 'Confirmed' }),
        },
        packageBooking: { findUnique: jest.fn(), update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementation((fn: any) => fn(txMock));

      const res = await request(app)
        .get('/api/payments/pay_late_ok')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.payment.status).toBe('SUCCESS');
      expect(res.body.payment.busBooking.id).toBe('YB-LATE');
      expect(txMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-LATE' },
        data: { status: 'Confirmed', paymentExpiresAt: null },
      });
    });
  });

  describe('POST /api/payments/:id/cancel', () => {
    it('cancels an unverified pending payment after checking HDFC and frees seats', async () => {
      const future = new Date(Date.now() + 4 * 60 * 1000);
      jest
        .spyOn(prisma.payment, 'findUnique')
        .mockResolvedValueOnce({
          id: 'pay_abort',
          status: 'PENDING',
          merchantOrderId: 'VBBABORT',
          busBookingId: 'YB-ABORT',
          packageBookingId: null,
          expiresAt: future,
          busBooking: { userId: 'user_1' },
          refunds: [],
        } as any)
        .mockResolvedValueOnce({
          id: 'pay_abort',
          status: 'CANCELLED',
          merchantOrderId: 'VBBABORT',
          busBookingId: 'YB-ABORT',
          busBooking: { id: 'YB-ABORT', userId: 'user_1', status: 'Cancelled' },
          refunds: [],
        } as any);

      jest.spyOn(hdfc, 'getHdfcOrderStatus').mockResolvedValue({
        status: 'NEW',
        raw: { status: 'NEW' },
      } as any);
      const forceReleaseSpy = jest.spyOn(seatLock, 'forceReleaseSeats').mockResolvedValue(undefined);

      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_abort',
            status: 'PENDING',
            busBookingId: 'YB-ABORT',
            packageBookingId: null,
          }),
          update: jest.fn().mockResolvedValue({ id: 'pay_abort', status: 'CANCELLED' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            status: 'Pending',
            tripId: 'trip_1',
            seatNumbers: ['L5'],
          }),
          update: jest.fn().mockResolvedValue({
            id: 'YB-ABORT',
            tripId: 'trip_1',
            seatNumbers: ['L5'],
            status: 'Cancelled',
          }),
        },
        trip: {
          findUnique: jest.fn().mockResolvedValue({ seatStatuses: { L5: 'male', L6: 'ladies' } }),
          update: jest.fn().mockResolvedValue({}),
        },
        paymentEvent: { create: jest.fn().mockResolvedValue({ id: 'pe_abort' }) },
      };
      jest.spyOn(prisma, '$transaction').mockImplementationOnce((fn: any) => fn(txMock));

      const res = await request(app)
        .post('/api/payments/pay_abort/cancel')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ reason: 'User cancelled on HDFC payment page.' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.payment.status).toBe('CANCELLED');
      expect(txMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-ABORT' },
        data: { status: 'Cancelled', paymentExpiresAt: null },
      });
      expect(txMock.trip.update).toHaveBeenCalledWith({
        where: { id: 'trip_1' },
        data: { seatStatuses: { L6: 'ladies' } },
      });
      expect(forceReleaseSpy).toHaveBeenCalledWith('trip_1', ['L5']);
    });

    it('confirms instead of cancelling if HDFC already reports CHARGED', async () => {
      const future = new Date(Date.now() + 4 * 60 * 1000);
      jest
        .spyOn(prisma.payment, 'findUnique')
        .mockResolvedValueOnce({
          id: 'pay_paid_cancel',
          status: 'PENDING',
          merchantOrderId: 'VBBPAID',
          busBookingId: 'YB-PAID',
          packageBookingId: null,
          expiresAt: future,
          busBooking: { userId: 'user_1' },
          refunds: [],
        } as any)
        .mockResolvedValueOnce({
          id: 'pay_paid_cancel',
          status: 'SUCCESS',
          merchantOrderId: 'VBBPAID',
          busBookingId: 'YB-PAID',
          busBooking: { id: 'YB-PAID', userId: 'user_1', status: 'Confirmed' },
          refunds: [],
        } as any);

      jest.spyOn(hdfc, 'getHdfcOrderStatus').mockResolvedValue({
        status: 'CHARGED',
        transaction_id: 'txn_paid_1',
        amount: '1250.00',
        currency: 'INR',
      } as any);

      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_paid_cancel',
            status: 'PENDING',
            busBookingId: 'YB-PAID',
            packageBookingId: null,
            paidAt: null,
            amount: '1250.00',
            currency: 'INR',
          }),
          update: jest.fn().mockResolvedValue({ id: 'pay_paid_cancel', status: 'SUCCESS' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'YB-PAID',
            tripId: 'trip_1',
            seatNumbers: ['L1'],
            status: 'Pending',
            offerCode: null,
            discountAmount: null,
          }),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({ id: 'YB-PAID', status: 'Confirmed' }),
        },
        packageBooking: { findUnique: jest.fn(), update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementationOnce((fn: any) => fn(txMock));

      const res = await request(app)
        .post('/api/payments/pay_paid_cancel/cancel')
        .set('Authorization', `Bearer ${userToken}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.payment.status).toBe('SUCCESS');
      expect(res.body.payment.busBooking.id).toBe('YB-PAID');
      expect(txMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-PAID' },
        data: { status: 'Confirmed', paymentExpiresAt: null },
      });
    });
  });

  describe('POST /api/payments/webhooks/hdfc', () => {
    function sign(body: Buffer) {
      return crypto.createHmac('sha256', 'whsec_test_secret').update(body).digest('hex');
    }

    it('rejects invalid signatures with 401', async () => {
      const res = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-hdfc-signature', 'bad_sig')
        .send(JSON.stringify({ order_id: 'VBB1001', status: 'CHARGED' }));

      expect(res.status).toBe(401);
    });

    it('ignores duplicate events and confirms booking on CHARGED webhook', async () => {
      const raw = JSON.stringify({
        event_id: 'evt_1',
        order_id: 'VBB1001',
        status: 'CHARGED',
        transaction_id: 'txn_hdfc_1',
        payment_method: 'UPI',
      });
      const sig = sign(Buffer.from(raw));

      jest.spyOn(prisma.payment, 'findFirst').mockResolvedValue({
        id: 'pay_1',
        merchantOrderId: 'VBB1001',
        busBookingId: 'YB-1001',
        packageBookingId: null,
        status: 'PENDING',
      } as any);

      const createEvent = jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_1' } as any);
      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_1', busBookingId: 'YB-1001', packageBookingId: null, status: 'PENDING', paidAt: null, amount: '1250.00', currency: 'INR' }),
          update: jest.fn().mockResolvedValue({ id: 'pay_1', status: 'SUCCESS' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({ id: 'YB-1001', tripId: 'trip_1', seatNumbers: ['L1'], status: 'Pending', offerCode: null, discountAmount: null }),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn().mockResolvedValue({ id: 'YB-1001', status: 'Confirmed' }),
        },
        packageBooking: { update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementation((fn: any) => fn(txMock));

      const okRes = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-hdfc-signature', sig)
        .send(raw);

      expect(okRes.status).toBe(200);
      expect(txMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-1001' },
        data: { status: 'Confirmed', paymentExpiresAt: null },
      });

      // Duplicate webhook event (Prisma P2002)
      createEvent.mockRejectedValue({ code: 'P2002' });
      const dupRes = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-hdfc-signature', sig)
        .send(raw);
      expect(dupRes.status).toBe(200);
      expect(dupRes.body.message).toMatch(/Duplicate webhook ignored/i);
    });

    it('cancels pending booking and frees seats when HDFC webhook reports FAILED', async () => {
      const raw = JSON.stringify({
        event_id: 'evt_fail_1',
        order_id: 'VBB1001',
        status: 'JUSPAY_DECLINED',
        error_message: 'Card declined by issuer',
      });
      const sig = sign(Buffer.from(raw));

      jest.spyOn(prisma.payment, 'findFirst').mockResolvedValue({
        id: 'pay_fail',
        merchantOrderId: 'VBB1001',
        busBookingId: 'YB-FAIL',
        packageBookingId: null,
        status: 'PENDING',
      } as any);
      jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_fail' } as any);
      const forceReleaseSpy = jest.spyOn(seatLock, 'forceReleaseSeats').mockResolvedValue(undefined);

      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_fail', busBookingId: 'YB-FAIL', packageBookingId: null, status: 'PENDING', paidAt: null }),
          update: jest.fn().mockResolvedValue({ id: 'pay_fail', status: 'FAILED', providerErrorMessage: 'Card declined by issuer' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({ status: 'Pending', tripId: 'trip_1', seatNumbers: ['L3'] }),
          update: jest.fn().mockResolvedValue({ id: 'YB-FAIL', tripId: 'trip_1', seatNumbers: ['L3'] }),
        },
        trip: {
          findUnique: jest.fn().mockResolvedValue({ seatStatuses: { L3: 'male', L4: 'ladies' } }),
          update: jest.fn().mockResolvedValue({}),
        },
        packageBooking: { findUnique: jest.fn(), update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementation((fn: any) => fn(txMock));

      const res = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-hdfc-signature', sig)
        .send(raw);

      expect(res.status).toBe(200);
      expect(txMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-FAIL' },
        data: { status: 'Cancelled', paymentExpiresAt: null },
      });
      expect(txMock.trip.update).toHaveBeenCalledWith({
        where: { id: 'trip_1' },
        data: { seatStatuses: { L4: 'ladies' } },
      });
      expect(forceReleaseSpy).toHaveBeenCalledWith('trip_1', ['L3']);
    });

    it('flags REFUND_PENDING and does not confirm booking on gateway amount mismatch', async () => {
      const raw = JSON.stringify({
        event_id: 'evt_mismatch',
        order_id: 'VBB1001',
        status: 'CHARGED',
        amount: '500.00',
        currency: 'INR',
      });
      const sig = sign(Buffer.from(raw));

      jest.spyOn(prisma.payment, 'findFirst').mockResolvedValue({
        id: 'pay_mis',
        merchantOrderId: 'VBB1001',
        busBookingId: 'YB-MIS',
        packageBookingId: null,
        status: 'PENDING',
      } as any);
      jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_mis' } as any);

      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_mis', busBookingId: 'YB-MIS', packageBookingId: null, status: 'PENDING', paidAt: null, amount: '1250.00', currency: 'INR' }),
          update: jest.fn().mockResolvedValue({ id: 'pay_mis', status: 'REFUND_PENDING' }),
        },
        busBooking: { update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementation((fn: any) => fn(txMock));

      const res = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-juspay-signature', sig)
        .send(raw);

      expect(res.status).toBe(200);
      expect(txMock.busBooking.update).not.toHaveBeenCalled();
      expect(txMock.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'REFUND_PENDING' }),
        })
      );
    });

    it('is idempotent on duplicate CHARGED outcomes and prevents resurrecting Cancelled bookings', async () => {
      const rawDup = JSON.stringify({
        event_id: 'evt_dup_2',
        order_id: 'VBB1001',
        status: 'CHARGED',
        transaction_id: 'txn_hdfc_1',
      });
      jest.spyOn(prisma.payment, 'findFirst').mockResolvedValue({
        id: 'pay_done',
        merchantOrderId: 'VBB1001',
        busBookingId: 'YB-DONE',
        packageBookingId: null,
        status: 'PENDING',
      } as any);
      jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_dup2' } as any);

      const dupTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({ id: 'pay_done', status: 'SUCCESS', busBookingId: 'YB-DONE' }),
          update: jest.fn(),
        },
        busBooking: { findUnique: jest.fn(), update: jest.fn() },
      };
      jest.spyOn(prisma, '$transaction').mockImplementationOnce((fn: any) => fn(dupTxMock));

      const dupSuccessRes = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-hdfc-signature', sign(Buffer.from(rawDup)))
        .send(rawDup);

      expect(dupSuccessRes.status).toBe(200);
      expect(dupTxMock.payment.update).not.toHaveBeenCalled();
      expect(dupTxMock.busBooking.update).not.toHaveBeenCalled();

      // Late CHARGED webhook for an already Cancelled booking -> REFUND_PENDING, never Confirmed
      const rawCancelled = JSON.stringify({
        event_id: 'evt_late_cancelled',
        order_id: 'VBBCAN1',
        status: 'CHARGED',
        transaction_id: 'txn_late_cancel',
      });
      jest.spyOn(prisma.payment, 'findFirst').mockResolvedValue({
        id: 'pay_can',
        merchantOrderId: 'VBBCAN1',
        busBookingId: 'YB-CAN',
        packageBookingId: null,
        status: 'EXPIRED',
      } as any);
      jest.spyOn(prisma.paymentEvent, 'create').mockResolvedValue({ id: 'pe_can' } as any);

      const cancelTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_can',
            busBookingId: 'YB-CAN',
            packageBookingId: null,
            status: 'EXPIRED',
            paidAt: null,
            amount: '1250.00',
            currency: 'INR',
          }),
          update: jest.fn().mockResolvedValue({ id: 'pay_can', status: 'REFUND_PENDING' }),
        },
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'YB-CAN',
            tripId: 'trip_1',
            seatNumbers: ['L1'],
            status: 'Cancelled',
            offerCode: null,
            discountAmount: null,
          }),
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn(),
        },
      };
      jest.spyOn(prisma, '$transaction').mockImplementationOnce((fn: any) => fn(cancelTxMock));

      const cancelRes = await request(app)
        .post('/api/payments/webhooks/hdfc')
        .set('Content-Type', 'application/json')
        .set('x-hdfc-signature', sign(Buffer.from(rawCancelled)))
        .send(rawCancelled);

      expect(cancelRes.status).toBe(200);
      expect(cancelTxMock.busBooking.update).not.toHaveBeenCalled();
      expect(cancelTxMock.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'REFUND_PENDING' }),
        })
      );
    });
  });

  describe('GET /api/payments/by-order/:orderId', () => {
    it('looks up payment by merchantOrderId for the owner', async () => {
      jest.spyOn(prisma.payment, 'findFirst').mockResolvedValue({
        id: 'pay_ord',
        merchantOrderId: 'VBB999',
        status: 'SUCCESS',
        expiresAt: new Date(Date.now() + 60_000),
        busBooking: { userId: 'user_1' },
        refunds: [],
      } as any);

      const res = await request(app)
        .get('/api/payments/by-order/VBB999')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.payment.id).toBe('pay_ord');
    });
  });

  describe('POST /api/admin/payments/:id/refunds', () => {
    it('enforces admin auth and processes full refund', async () => {
      const userAttempt = await request(app)
        .post('/api/admin/payments/pay_1/refunds')
        .set('Authorization', `Bearer ${userToken}`)
        .send({});
      expect(userAttempt.status).toBe(403);

      const lockTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_1',
            merchantOrderId: 'VBB1001',
            providerOrderId: 'VBB1001',
            busBookingId: 'YB-1001',
            packageBookingId: null,
            busBooking: { userId: 'user_1' },
            amount: '1250.00',
            status: 'SUCCESS',
            refunds: [],
          }),
        },
        paymentRefund: {
          create: jest.fn().mockImplementation(async (args: any) => ({
            id: 'ref_1',
            paymentId: 'pay_1',
            merchantRefundId: args.data.merchantRefundId,
            amount: '1250.00',
            status: 'CREATED',
          })),
        },
      };
      const refundSpy = jest.spyOn(hdfc, 'createHdfcRefund').mockImplementation(
        async (_orderId, _amt, merchantRefundId) =>
          ({
            status: 'CHARGED',
            refunds: [
              {
                unique_request_id: merchantRefundId,
                ref: 'rfnd_hdfc_1',
                status: 'SUCCESS',
              },
            ],
          } as any)
      );
      const forceReleaseSpy = jest.spyOn(seatLock, 'forceReleaseSeats').mockResolvedValue(undefined);
      const completeTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        paymentRefund: { update: jest.fn().mockResolvedValue({ id: 'ref_1', status: 'SUCCESS', providerRefundId: 'rfnd_hdfc_1' }) },
        payment: { update: jest.fn().mockResolvedValue({ id: 'pay_1', status: 'REFUNDED' }) },
        busBooking: {
          update: jest.fn().mockResolvedValue({ id: 'YB-1001', tripId: 'trip_1', seatNumbers: ['L1'], status: 'Refunded' }),
        },
        trip: {
          findUnique: jest.fn().mockResolvedValue({ seatStatuses: { L1: 'male', L2: 'ladies' } }),
          update: jest.fn().mockResolvedValue({}),
        },
        packageBooking: { update: jest.fn() },
      };
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce((fn: any) => fn(lockTxMock))
        .mockImplementationOnce((fn: any) => fn(completeTxMock));

      const res = await request(app)
        .post('/api/admin/payments/pay_1/refunds')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Customer requested cancellation' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const [, , usedRefundId, usedCustomerId] = refundSpy.mock.calls[0];
      expect(usedRefundId.length).toBeLessThanOrEqual(20);
      expect(usedCustomerId).toBe('user_1');
      expect(completeTxMock.busBooking.update).toHaveBeenCalledWith({
        where: { id: 'YB-1001' },
        data: { status: 'Refunded', paymentExpiresAt: null },
        select: { tripId: true, seatNumbers: true },
      });
      expect(completeTxMock.trip.update).toHaveBeenCalledWith({
        where: { id: 'trip_1' },
        data: { seatStatuses: { L2: 'ladies' } },
      });
      expect(forceReleaseSpy).toHaveBeenCalledWith('trip_1', ['L1']);
    });

    it('keeps refund REFUND_PENDING when HDFC refunds[] status is PENDING even if order status is CHARGED, and allows admin refund on REFUND_PENDING', async () => {
      const lockTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_pending_ref',
            merchantOrderId: 'VBBPR1',
            providerOrderId: 'VBBPR1',
            busBookingId: 'YB-PR1',
            packageBookingId: null,
            busBooking: { userId: 'user_1' },
            amount: '1250.00',
            status: 'REFUND_PENDING',
            refunds: [],
          }),
        },
        paymentRefund: {
          create: jest.fn().mockImplementation(async (args: any) => ({
            id: 'ref_pr1',
            paymentId: 'pay_pending_ref',
            merchantRefundId: args.data.merchantRefundId,
            amount: '1250.00',
            status: 'CREATED',
          })),
        },
      };
      jest.spyOn(hdfc, 'createHdfcRefund').mockImplementation(
        async (_orderId, _amt, merchantRefundId) =>
          ({
            status: 'CHARGED',
            refunds: [
              {
                unique_request_id: merchantRefundId,
                ref: 'rfnd_pending_1',
                status: 'PENDING',
              },
            ],
          } as any)
      );
      const completeTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        paymentRefund: { update: jest.fn().mockResolvedValue({ id: 'ref_pr1', status: 'PENDING', providerRefundId: 'rfnd_pending_1' }) },
        payment: { update: jest.fn().mockResolvedValue({ id: 'pay_pending_ref', status: 'REFUND_PENDING' }) },
        busBooking: { update: jest.fn() },
        packageBooking: { update: jest.fn() },
      };
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce((fn: any) => fn(lockTxMock))
        .mockImplementationOnce((fn: any) => fn(completeTxMock));

      const res = await request(app)
        .post('/api/admin/payments/pay_pending_ref/refunds')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Late webhook after cancellation' });

      expect(res.status).toBe(200);
      expect(completeTxMock.payment.update).toHaveBeenCalledWith({
        where: { id: 'pay_pending_ref' },
        data: { status: 'REFUND_PENDING' },
      });
      expect(completeTxMock.busBooking.update).not.toHaveBeenCalled();
    });

    it('marks refund FAILED and leaves payment SUCCESS when HDFC rejects refund', async () => {
      const lockTxMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        payment: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pay_2',
            merchantOrderId: 'VBB1002',
            providerOrderId: 'VBB1002',
            busBookingId: 'YB-1002',
            packageBookingId: null,
            busBooking: { userId: 'user_1' },
            amount: '1250.00',
            status: 'SUCCESS',
            refunds: [],
          }),
        },
        paymentRefund: {
          create: jest.fn().mockResolvedValue({
            id: 'ref_2',
            paymentId: 'pay_2',
            merchantRefundId: 'VBR2',
            amount: '1250.00',
            status: 'CREATED',
          }),
        },
      };
      jest.spyOn(prisma, '$transaction').mockImplementationOnce((fn: any) => fn(lockTxMock));
      jest.spyOn(hdfc, 'createHdfcRefund').mockResolvedValue({
        status: 'CHARGED',
        refund_status: 'FAILED',
        error_message: 'Insufficient merchant balance',
      });
      const refundUpdate = jest.spyOn(prisma.paymentRefund, 'update').mockResolvedValue({
        id: 'ref_2',
        status: 'FAILED',
        providerErrorMessage: 'Insufficient merchant balance',
      } as any);

      const res = await request(app)
        .post('/api/admin/payments/pay_2/refunds')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

      expect(res.status).toBe(502);
      expect(res.body.success).toBe(false);
      expect(refundUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'FAILED' }),
        })
      );
    });
  });

  describe('User Booking Cancellation & Admin Notification', () => {
    it('cancelling a Confirmed paid booking notifies admin via SupportTicket and never triggers HDFC refund', async () => {
      const refundSpy = jest.spyOn(hdfc, 'createHdfcRefund');
      const forceReleaseSpy = jest.spyOn(seatLock, 'forceReleaseSeats').mockResolvedValue(undefined);

      jest.spyOn(prisma.busBooking, 'findUnique').mockResolvedValue({
        id: 'YB-USER-CANCEL',
        userId: 'user_1',
        tripId: 'trip_1',
        seatNumbers: ['L7'],
        totalAmount: '1100.00',
        status: 'Confirmed',
      } as any);

      const txMock = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        busBooking: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'YB-USER-CANCEL',
            userId: 'user_1',
            tripId: 'trip_1',
            seatNumbers: ['L7'],
            totalAmount: '1100.00',
            status: 'Confirmed',
          }),
          update: jest.fn().mockResolvedValue({ id: 'YB-USER-CANCEL', status: 'Cancelled' }),
        },
        supportTicket: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'tkt_1', status: 'Open' }),
        },
        payment: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'pay_paid_1',
            merchantOrderId: 'VBB1100',
            providerTransactionId: 'txn_1100',
            amount: '1100.00',
          }),
        },
        trip: {
          findUnique: jest.fn().mockResolvedValue({ seatStatuses: { L7: 'male', L8: 'ladies' } }),
          update: jest.fn().mockResolvedValue({}),
        },
      };
      jest.spyOn(prisma, '$transaction').mockImplementationOnce((fn: any) => fn(txMock));

      const res = await request(app)
        .delete('/api/bookings/YB-USER-CANCEL')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ reason: 'Change of travel plans' });

      expect(res.status).toBe(200);
      expect(res.body.data.refundRequested).toBe(true);
      expect(refundSpy).not.toHaveBeenCalled();
      expect(txMock.supportTicket.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user_1',
            status: 'Open',
            subject: expect.stringContaining('YB-USER-CANCEL'),
          }),
        })
      );
      expect(txMock.trip.update).toHaveBeenCalledWith({
        where: { id: 'trip_1' },
        data: { seatStatuses: { L8: 'ladies' } },
      });
      expect(forceReleaseSpy).toHaveBeenCalledWith('trip_1', ['L7']);
    });
  });
});
