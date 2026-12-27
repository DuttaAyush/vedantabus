import { sendEmail, EmailSendResult } from '../services/emailService';

export type EmailJsResult = EmailSendResult;

/**
 * Server-side OTP email helper delegating to the centralized EmailService.
 */
export async function sendOtpEmail(email: string, otp: string): Promise<EmailSendResult> {
  const result = await sendEmail({
    toEmail: email,
    toName: email.split('@')[0],
    subject: 'Your VedantaBus Verification OTP',
    textBody: `Your VedantaBus verification code is ${otp}.`,
    templateParams: {
      otp,
      otp_code: otp,
      passcode: otp,
    },
  });
  return {
    success: result.success,
    provider: result.success ? result.provider : 'fallback',
  };
}
