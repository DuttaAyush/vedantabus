import crypto from 'crypto';

type HdfcResponse = Record<string, any>;

const baseUrl = () => {
  const url = process.env.HDFC_API_BASE_URL?.trim();
  if (!url) {
    throw new Error('HDFC_API_BASE_URL must be configured.');
  }
  return url.replace(/\/+$/, '');
};

function credentials() {
  const apiKey = process.env.HDFC_API_KEY;
  const merchantId = process.env.HDFC_MERCHANT_ID;
  const paymentPageClientId = process.env.HDFC_PAYMENT_PAGE_CLIENT_ID || process.env.HDFC_CLIENT_ID;
  if (!apiKey || !merchantId || !paymentPageClientId) {
    throw new Error('HDFC test gateway is not configured. Set HDFC_API_KEY, HDFC_MERCHANT_ID, and HDFC_PAYMENT_PAGE_CLIENT_ID.');
  }
  return { apiKey, merchantId, paymentPageClientId };
}

async function hdfcRequest(path: string, init: RequestInit = {}): Promise<HdfcResponse> {
  const { apiKey, merchantId } = credentials();
  const response = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`,
      'x-merchantid': merchantId,
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.error_message || body?.message || `HDFC request failed (${response.status}).`;
    const error: any = new Error(message);
    error.code = body?.error_code || String(response.status);
    error.payload = body;
    throw error;
  }
  return body;
}

export function sanitizeGatewayPayload(value: any): any {
  if (Array.isArray(value)) return value.map(sanitizeGatewayPayload);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !/(api.?key|authorization|token|card|cvv|secret|password)/i.test(key))
    .map(([key, item]) => [key, sanitizeGatewayPayload(item)]));
}

export async function createHdfcCheckoutSession(input: {
  merchantOrderId: string;
  returnPaymentId: string;
  amount: number;
  customerId: string;
  customerEmail?: string;
  customerPhone?: string;
  description: string;
}) {
  const { paymentPageClientId } = credentials();
  const returnUrl = process.env.HDFC_RETURN_URL;
  if (!returnUrl) throw new Error('HDFC_RETURN_URL must be configured before creating a payment session.');

  const payload = {
    order_id: input.merchantOrderId,
    amount: Number(input.amount).toFixed(2),
    currency: 'INR',
    customer_id: input.customerId,
    customer_email: input.customerEmail || '',
    customer_phone: input.customerPhone || '',
    description: input.description,
    return_url: `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}payment_id=${encodeURIComponent(input.returnPaymentId)}`,
    payment_page_client_id: paymentPageClientId,
    action: 'paymentPage',
    'metadata.expiryInMins': '5',
  };

  const response = await hdfcRequest('/session', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-customerid': input.customerId,
    },
    body: JSON.stringify(payload),
  });
  const checkoutUrl = response.checkout_url || response.payment_url || response.payment_link || response?.payment_links?.web || null;
  if (!checkoutUrl || typeof checkoutUrl !== 'string') {
    const err: any = new Error('HDFC did not return a hosted checkout URL.');
    err.code = 'MISSING_CHECKOUT_URL';
    err.payload = sanitizeGatewayPayload(response);
    throw err;
  }
  return {
    providerOrderId: String(response.order_id || input.merchantOrderId),
    sessionId: response.session_id || response.id || null,
    checkoutUrl,
    payload: sanitizeGatewayPayload(response),
  };
}

export async function getHdfcOrderStatus(orderId: string, customerId?: string) {
  const sanitized = sanitizeGatewayPayload(
    await hdfcRequest(`/orders/${encodeURIComponent(orderId)}`, {
      ...(customerId ? { headers: { 'x-customerid': customerId } } : {}),
    })
  );
  // Temporary HDFC testing log — comment out or delete this line after sharing Order Status API logs
  console.info('[HDFC_ORDER_STATUS_LOG]', JSON.stringify(sanitized, null, 4));
  return sanitized;
}

export async function createHdfcRefund(
  orderId: string,
  amount: number,
  merchantRefundId: string,
  customerId?: string
) {
  return sanitizeGatewayPayload(await hdfcRequest(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(customerId ? { 'x-customerid': customerId } : {}),
    },
    body: JSON.stringify({
      unique_request_id: merchantRefundId,
      amount: Number(amount).toFixed(2),
    }),
  }));
}

export function extractHdfcRefundEntry(
  gateway: Record<string, any> | null | undefined,
  merchantRefundId?: string,
  providerRefundId?: string | null
) {
  const refunds = Array.isArray(gateway?.refunds) ? gateway.refunds : [];
  const entry =
    refunds.find(
      (r: any) =>
        (merchantRefundId && r?.unique_request_id === merchantRefundId) ||
        (providerRefundId && (r?.ref === providerRefundId || r?.id === providerRefundId))
    ) || (refunds.length === 1 ? refunds[0] : null);

  return {
    entry,
    status: hdfcRefundStatus(entry?.status ?? gateway?.refund_status),
    providerRefundId: entry?.ref || entry?.id || gateway?.refund_id || null,
    errorCode: entry?.error_code || gateway?.error_code || null,
    errorMessage: entry?.error_message || gateway?.error_message || gateway?.message || null,
  };
}

export function verifyHdfcWebhook(rawBody: Buffer, signature: string | undefined): boolean {
  const secret = process.env.HDFC_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const provided = signature.replace(/^sha256=/i, '').trim();
  if (!provided) return false;
  const hmac = crypto.createHmac('sha256', secret).update(rawBody);
  const candidates = [hmac.digest('hex'), crypto.createHmac('sha256', secret).update(rawBody).digest('base64')];
  const providedBuf = Buffer.from(provided, 'utf8');
  return candidates.some((expected) => {
    const expectedBuf = Buffer.from(expected, 'utf8');
    return providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
  });
}

export function hdfcPaymentStatus(value: unknown): 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'PENDING' {
  const status = String(value || '').toUpperCase();
  if (['CHARGED', 'SUCCESS', 'CAPTURED', 'COMPLETED', 'ORDER_SUCCEEDED'].includes(status)) return 'SUCCESS';
  if ([
    'FAILED',
    'FAILURE',
    'AUTHORIZATION_FAILED',
    'AUTHENTICATION_FAILED',
    'DECLINED',
    'JUSPAY_DECLINED',
    'REJECTED',
    'EXPIRED',
    'TIMED_OUT',
    'TIMEOUT',
    'ORDER_FAILED',
  ].includes(status)) return 'FAILED';
  if ([
    'CANCELLED',
    'CANCELED',
    'VOIDED',
    'ABORTED',
    'USER_DROPPED',
    'CUSTOMER_CANCELLED',
    'BANK_CANCELLED',
    'ORDER_CANCELLED',
  ].includes(status)) return 'CANCELLED';
  return 'PENDING';
}

export function hdfcRefundStatus(value: unknown): 'SUCCESS' | 'FAILED' | 'PENDING' {
  const status = String(value || '').toUpperCase();
  if (['SUCCESS', 'PROCESSED', 'COMPLETED'].includes(status)) return 'SUCCESS';
  if (['FAILED', 'FAILURE', 'DECLINED', 'REJECTED'].includes(status)) return 'FAILED';
  return 'PENDING';
}
