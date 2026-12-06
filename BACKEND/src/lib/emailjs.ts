import https from 'https';

export interface EmailJsResult {
  success: boolean;
  provider: 'emailjs' | 'fallback';
}

/**
 * Server-side EmailJS client for VedantaBus.
 * Reads credentials from BACKEND/.env so keys/private key are never exposed to the browser.
 */
export async function sendOtpEmail(email: string, otp: string): Promise<EmailJsResult> {
  const serviceId = process.env.EMAILJS_SERVICE_ID;
  const templateId = process.env.EMAILJS_TEMPLATE_ID;
  const publicKey = process.env.EMAILJS_PUBLIC_KEY;
  const privateKey = process.env.EMAILJS_PRIVATE_KEY;

  if (!serviceId || !templateId || !publicKey) {
    console.warn(
      '[EmailJS] Env not configured for email (missing EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, or EMAILJS_PUBLIC_KEY).'
    );
    return { success: false, provider: 'fallback' };
  }

  const payload = JSON.stringify({
    service_id: serviceId,
    template_id: templateId,
    user_id: publicKey,
    ...(privateKey ? { accessToken: privateKey } : {}),
    template_params: {
      to_email: email,
      email,
      to_name: email.split('@')[0],
      otp,
      otp_code: otp,
      passcode: otp,
      companymail: process.env.EMAILJS_COMPANY_MAIL || 'vedantagroupofcom@gmail.com',
      app_name: 'VedantaBus',
      company_name: 'VedantaBus Travels',
    },
  });

  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: 'api.emailjs.com',
        port: 443,
        path: '/api/v1.0/email/send',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ success: true, provider: 'emailjs' });
          } else {
            console.warn('[EmailJS] API returned non-200:', res.statusCode, data);
            resolve({ success: false, provider: 'fallback' });
          }
        });
      }
    );

    req.on('error', (err) => {
      console.error('[EmailJS] Network error while sending OTP email:', err.message);
      resolve({ success: false, provider: 'fallback' });
    });

    req.write(payload);
    req.end();
  });
}
