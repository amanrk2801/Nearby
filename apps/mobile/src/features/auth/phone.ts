import { phoneSchema } from '@nearby/contracts';
import { z } from 'zod';

/**
 * Turns what people type or autofill (98765 43210, 098765..., +91 98765...) into +91XXXXXXXXXX.
 * A number that is still wrong after this fails phoneSchema.
 */
export function toE164(input: string): string {
  const digits = input.replace(/\D/g, '');
  const national =
    digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits;
  return `+91${national}`;
}

export const phoneFormSchema = z.object({ phone: z.string().transform(toE164).pipe(phoneSchema) });

/** +919876543210 as +91 98765 43210. */
export function formatPhone(phone: string): string {
  return phone.replace(/^(\+91)(\d{5})(\d{5})$/, '$1 $2 $3');
}
