import type { ErrorCode, FieldProblem } from '@nearby/contracts';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  MALFORMED_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  OTP_INCORRECT: 400,
  OTP_EXPIRED: 400,
  ACCOUNT_BANNED: 403,
  CONSENT_REQUIRED: 403,
  UNDERAGE: 403,
  INVALID_CELL: 422,
  LOCATION_REJECTED: 422,
  NEARBY_INACTIVE: 409,
  WAITING_FOR_REPLY: 409,
  UNAVAILABLE: 503,
  INTERNAL: 500,
};

/** An expected failure. The message is sent to the client and logged: no personal data in it. */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: { fields?: FieldProblem[]; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.status = STATUS[code];
  }
}
