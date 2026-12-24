import crypto from 'node:crypto';

const OTP_PROVIDER_URL = process.env.OTP_PROVIDER_URL || 'https://bulkblaster-biotp-api-290441563653.asia-south1.run.app/send-otp';
const OTP_PROVIDER_API_KEY = process.env.OTP_PROVIDER_API_KEY || '';
const OTP_PROVIDER_SENDER_TYPE = process.env.OTP_PROVIDER_SENDER_TYPE || 'FREEWAOTP';

export async function sendProviderOtp({ phone, otp }) {
  if (process.env.DEV_MODE === 'true') {
    return { id: `dev_${crypto.randomUUID()}`, simulated: true };
  }
  if (!OTP_PROVIDER_API_KEY) {
    const error = new Error('OTP_PROVIDER_API_KEY is not configured.');
    error.status = 503;
    throw error;
  }
  const response = await fetch(OTP_PROVIDER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: OTP_PROVIDER_API_KEY,
      phone: String(phone).replace(/^91/, ''),
      otp: String(otp),
      senderType: OTP_PROVIDER_SENDER_TYPE,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error || data?.message || `OTP provider returned ${response.status}.`);
    error.status = response.status >= 500 ? 502 : response.status;
    throw error;
  }
  return { id: data?.id || data?.messageId || null, provider: data };
}
