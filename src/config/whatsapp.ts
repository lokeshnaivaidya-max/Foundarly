/**
 * Centralized WhatsApp Business Contact Configuration
 *
 * Opens the official WhatsApp click-to-chat conversation (WhatsApp mobile app
 * on mobile devices, WhatsApp Web / Desktop on desktop browsers) with a
 * pre-filled introductory message. Visitors review and manually tap Send.
 */

export const WHATSAPP_CONTACT = {
  name: 'Abhishek Agarwal',
  phoneDisplay: '+91 63097 18064',
  phoneDigits: '916309718064',
  baseUrl: 'https://wa.me/916309718064',
  defaultMessage:
    'Hello Abhishek, I visited Foundarly and would like to know more about your services.',
} as const;

/**
 * Builds the official WhatsApp click-to-chat URL with an encoded introductory message.
 */
export function getWhatsAppChatUrl(customMessage?: string): string {
  const message = (customMessage ?? WHATSAPP_CONTACT.defaultMessage).trim();
  if (!message) {
    return WHATSAPP_CONTACT.baseUrl;
  }
  return `${WHATSAPP_CONTACT.baseUrl}?text=${encodeURIComponent(message)}`;
}
