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

export const DRAFT_POLICIES = { 'account deletion': RETENTION_POLICY.version };
