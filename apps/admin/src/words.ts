import type { ReportReason } from '@nearby/contracts';

export const REASON: Record<ReportReason, string> = {
  intimate_imagery: 'Intimate pictures',
  underage: 'Under 18',
  threat_or_violence: 'Threat or violence',
  harassment: 'Harassment',
  impersonation: 'Impersonation',
  spam_or_scam: 'Spam or scam',
  offline_behaviour: 'Behaviour when meeting',
  other: 'Something else',
};

/** `duplicate_photo` → `Duplicate photo` */
export const plain = (code: string) =>
  code.charAt(0).toUpperCase() + code.slice(1).replace(/[_.]/g, ' ');

export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function due(iso: string | null, now = Date.now()): { text: string; late: boolean } {
  if (iso === null) return { text: 'No deadline set', late: false };
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  const size = Math.abs(minutes);
  const text = size < 90 ? `${size} min` : `${Math.round(size / 60)} h`;
  return minutes < 0 ? { text: `${text} late`, late: true } : { text: `${text} left`, late: false };
}
