/** Things that scams are made of. Worth a word of warning while two people hardly know each other. */
export type RiskyText = 'payment' | 'link' | 'phone';

/** Warnings stop once a conversation is this long. */
export const EARLY_MESSAGES = 20;

const PAYMENT_APP = /\b(?:g ?pay|google pay|phone ?pe|paytm|upi|bhim)\b/i;
/** Like name@okaxis. An email address has a dot after the @ part. */
const UPI_ID = /\b[\w.-]{2,}@[a-z]{2,}\b(?!\.[a-z])/i;
const LINK =
  /https?:\/\/|\bwww\.|\b[a-z0-9-]{2,}\.(?:com|in|net|org|me|ly|link|xyz|info|app|site|online|top|shop|co)\b(?!@)/i;
/** An Indian mobile number, however it is spaced. */
const PHONE = /(?<!\d)(?:\+?91[\s.-]*|0)?[6-9](?:[\s.-]*\d){9}(?!\d)/;

export function riskyText(text: string): RiskyText | null {
  // Digits of Devanagari, the script of Marathi and Hindi.
  const plain = text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966));
  if (PAYMENT_APP.test(plain) || UPI_ID.test(plain)) return 'payment';
  // An email address is not a link, though it ends like one.
  if (LINK.test(plain.replace(/\S+@\S+/g, ''))) return 'link';
  return PHONE.test(plain) ? 'phone' : null;
}
