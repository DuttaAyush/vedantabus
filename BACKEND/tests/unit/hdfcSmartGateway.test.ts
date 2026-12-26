import crypto from 'crypto';
import {
  createHdfcCheckoutSession,
  hdfcPaymentStatus,
  hdfcRefundStatus,
  sanitizeGatewayPayload,
  verifyHdfcWebhook,
} from '../../src/services/hdfcSmartGateway';

describe('Unit: HDFC SmartGateway Adapter (src/services/hdfcSmartGateway.ts)', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    jest.restoreAllMocks();
  });

  it('sanitizeGatewayPayload strips sensitive keys recursively', () => {
    const input = {
      order_id: 'VB123',
      apiKey: 'secret-key',
      nested: {
        authorization: 'Bearer xyz',
        card_number: '4111',
        cvv: '123',
        status: 'CHARGED',
      },
      items: [{ token: 'tok_1', amount: 500 }],
    };

    expect(sanitizeGatewayPayload(input)).toEqual({
      order_id: 'VB123',
      nested: { status: 'CHARGED' },
      items: [{ amount: 500 }],
    });
  });

  it('hdfcPaymentStatus maps HDFC statuses to internal states', () => {
    expect(hdfcPaymentStatus('CHARGED')).toBe('SUCCESS');
    expect(hdfcPaymentStatus('success')).toBe('SUCCESS');
    expect(hdfcPaymentStatus('CAPTURED')).toBe('SUCCESS');
    expect(hdfcPaymentStatus('FAILED')).toBe('FAILED');
    expect(hdfcPaymentStatus('AUTHORIZATION_FAILED')).toBe('FAILED');
    expect(hdfcPaymentStatus('AUTHENTICATION_FAILED')).toBe('FAILED');
    expect(hdfcPaymentStatus('DECLINED')).toBe('FAILED');
    expect(hdfcPaymentStatus('JUSPAY_DECLINED')).toBe('FAILED');
    expect(hdfcPaymentStatus('REJECTED')).toBe('FAILED');
    expect(hdfcPaymentStatus('CANCELLED')).toBe('CANCELLED');
    expect(hdfcPaymentStatus('CANCELED')).toBe('CANCELLED');
    expect(hdfcPaymentStatus('VOIDED')).toBe('CANCELLED');
    expect(hdfcPaymentStatus('ABORTED')).toBe('CANCELLED');
    expect(hdfcPaymentStatus('USER_DROPPED')).toBe('CANCELLED');
    expect(hdfcPaymentStatus('EXPIRED')).toBe('FAILED');
    expect(hdfcPaymentStatus('PENDING_VBV')).toBe('PENDING');
    expect(hdfcPaymentStatus(undefined)).toBe('PENDING');
  });

  it('verifyHdfcWebhook validates hex/base64 HMAC-SHA256 signatures and handles non-ASCII safely', () => {
    process.env.HDFC_WEBHOOK_SECRET = 'whsec_test_123';
    const rawBody = Buffer.from(JSON.stringify({ order_id: 'VB1', status: 'CHARGED' }));
    const sig = crypto.createHmac('sha256', 'whsec_test_123').update(rawBody).digest('hex');
    const sigBase64 = crypto.createHmac('sha256', 'whsec_test_123').update(rawBody).digest('base64');

    expect(verifyHdfcWebhook(rawBody, sig)).toBe(true);
    expect(verifyHdfcWebhook(rawBody, `sha256=${sig}`)).toBe(true);
    expect(verifyHdfcWebhook(rawBody, sigBase64)).toBe(true);
    expect(verifyHdfcWebhook(rawBody, '0'.repeat(sig.length))).toBe(false);
    expect(verifyHdfcWebhook(rawBody, '€'.repeat(sig.length))).toBe(false);
    expect(verifyHdfcWebhook(rawBody, undefined)).toBe(false);

    delete process.env.HDFC_WEBHOOK_SECRET;
    expect(verifyHdfcWebhook(rawBody, sig)).toBe(false);
  });

  it('hdfcRefundStatus maps refund statuses accurately and never treats CHARGED order status as refund SUCCESS', () => {
    expect(hdfcRefundStatus('SUCCESS')).toBe('SUCCESS');
    expect(hdfcRefundStatus('PROCESSED')).toBe('SUCCESS');
    expect(hdfcRefundStatus('FAILED')).toBe('FAILED');
    expect(hdfcRefundStatus('REJECTED')).toBe('FAILED');
    expect(hdfcRefundStatus('INITIATED')).toBe('PENDING');
    expect(hdfcRefundStatus('CHARGED')).toBe('PENDING');
  });

  it('createHdfcCheckoutSession validates config and sends Basic-auth form request', async () => {
    delete process.env.HDFC_API_KEY;
    await expect(
      createHdfcCheckoutSession({
        merchantOrderId: 'VBB123',
        returnPaymentId: 'pay_1',
        amount: 999,
        customerId: 'user_1',
        description: 'Bus ticket',
      })
    ).rejects.toThrow(/HDFC test gateway is not configured/i);

    process.env.HDFC_API_KEY = 'key_test';
    process.env.HDFC_MERCHANT_ID = 'merch_test';
    process.env.HDFC_PAYMENT_PAGE_CLIENT_ID = 'client_test';
    process.env.HDFC_RETURN_URL = 'https://staging.example.com/payment/return';
    delete process.env.HDFC_API_BASE_URL;
    await expect(
      createHdfcCheckoutSession({
        merchantOrderId: 'VBB123',
        returnPaymentId: 'pay_1',
        amount: 999,
        customerId: 'user_1',
        description: 'Bus ticket',
      })
    ).rejects.toThrow(/HDFC_API_BASE_URL must be configured/i);

    process.env.HDFC_API_BASE_URL = 'https://smartgateway.hdfcuat.bank.in';

    const fetchSpy = jest.spyOn(global, 'fetch' as any).mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'sess_123',
        order_id: 'VBB123',
        payment_links: { web: 'https://smartgateway.hdfcuat.bank.in/pay/sess_123' },
        api_key: 'should-be-stripped',
      }),
    } as any);

    const session = await createHdfcCheckoutSession({
      merchantOrderId: 'VBB123',
      returnPaymentId: 'pay_1',
      amount: 999,
      customerId: 'user_1',
      customerEmail: 'u@example.com',
      customerPhone: '9999999999',
      description: 'Bus ticket',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, any];
    expect(url).toBe('https://smartgateway.hdfcuat.bank.in/session');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.headers['x-merchantid']).toBe('merch_test');
    expect(init.headers['x-customerid']).toBe('user_1');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('key_test:').toString('base64')}`);
    const sentBody = JSON.parse(String(init.body));
    expect(sentBody.action).toBe('paymentPage');
    expect(sentBody.amount).toBe('999.00');
    expect(sentBody.return_url).toBe('https://staging.example.com/payment/return?payment_id=pay_1');
    expect(session.checkoutUrl).toBe('https://smartgateway.hdfcuat.bank.in/pay/sess_123');
    expect(session.payload).not.toHaveProperty('api_key');
  });
});
