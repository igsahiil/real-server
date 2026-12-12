import { config } from '../config/env.js';

/**
 * Normalizes a phone number to WhatsApp E.164 digits without '+' (e.g. 919876543210).
 * Defaults 10-digit Indian mobile numbers to +91.
 */
export function normalizeWhatsAppPhone(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

export async function sendWhatsAppOtpTemplate(
  toPhoneDigits: string,
  otpCode: string
): Promise<{ sentViaApi: boolean }> {
  const { apiVersion, phoneNumberId, accessToken, otpTemplateName, otpTemplateLang, otpHasButton } =
    config.whatsapp;

  if (!phoneNumberId || !accessToken || !otpTemplateName) {
    if (!config.isProd) {
      console.log(`[WhatsApp OTP Dev Fallback] Phone: ${toPhoneDigits}, OTP: ${otpCode}`);
      return { sentViaApi: false };
    }
    const err: any = new Error('WhatsApp Cloud API is not configured on the server.');
    err.statusCode = 500;
    err.code = 'WHATSAPP_NOT_CONFIGURED';
    throw err;
  }

  const components: Array<Record<string, unknown>> = [
    {
      type: 'body',
      parameters: [{ type: 'text', text: otpCode }],
    },
  ];

  if (otpHasButton) {
    components.push({
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: otpCode }],
    });
  }

  const endpoint = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;
  const res = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: toPhoneDigits,
      type: 'template',
      template: {
        name: otpTemplateName,
        language: { code: otpTemplateLang || 'en_US' },
        components,
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    const err: any = new Error(`Failed to send WhatsApp OTP (${res.status}). ${errBody}`);
    err.statusCode = 502;
    err.code = 'WHATSAPP_SEND_FAILED';
    throw err;
  }

  return { sentViaApi: true };
}
