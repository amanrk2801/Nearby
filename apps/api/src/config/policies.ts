import type { ReportReason } from '@nearby/contracts';

/**
 * Rules that wait for legal review: see docs/legal/requirements.md. They live here, with a version
 * that is stored next to every decision made under them. Production refuses to start with a draft.
 */
export const RETENTION_POLICY = {
  version: '2026-12-28.1-draft',
  /**
   * What must be set aside before an account is erased. Nothing, until question 1 in the legal
   * register is answered. Reports and moderation decisions are kept apart from the account anyway.
   */
  setAside: [] as readonly never[],
};

/** How quickly reports must be handled, in hours, by reason. Waits for L7 to L9. */
export const RESPONSE_POLICY: {
  version: string;
  hours: Partial<Record<ReportReason, number>>;
} = {
  version: '2026-12-28.1-draft',
  /** Empty means no deadline: reports are then handled in the order they arrive. */
  hours: {},
};

export function responseDue(reason: ReportReason, now = Date.now()): Date | null {
  const hours = RESPONSE_POLICY.hours[reason];
  return hours === undefined ? null : new Date(now + hours * 3_600_000);
}

export const DRAFT_POLICIES = {
  'account deletion': RETENTION_POLICY.version,
  'report response': RESPONSE_POLICY.version,
};
