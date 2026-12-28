import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { mask, safeError } from './safe-error.js';

describe('mask', () => {
  it.each([
    ['call +919876543210 now', 'call [number] now'],
    ['call 98765 43210 now', 'call [number] now'],
    ['mail asha@example.com', 'mail [email]'],
    ['at 18.536277, 73.894102', 'at [coordinates]'],
    ['POINT(73.894102 18.536277)', 'POINT([coordinates])'],
    ['Bearer eyJhbGci.eyJzdWIi.c2ln', 'Bearer [token]'],
  ])('%s', (input, expected) => {
    expect(mask(input)).toBe(expected);
  });

  it('leaves ordinary text alone', () => {
    const text = 'connect ECONNREFUSED 127.0.0.1:5442 after 3000ms';
    expect(mask(text)).toBe(text);
  });
});

describe('safeError', () => {
  it('drops query parameters but keeps the database code', () => {
    const cause = Object.assign(new Error('Key (phone_e164)=(+919876543210) already exists'), {
      severity: 'ERROR',
      code: '23505',
      constraint: 'users_phone_e164_key',
      detail: 'Key (phone_e164)=(+919876543210) already exists.',
    });
    const result = safeError(new DrizzleQueryError('insert ...', ['+919876543210'], cause));
    expect(JSON.stringify(result)).not.toContain('9876543210');
    expect(result).toMatchObject({
      type: 'DrizzleQueryError',
      cause: { code: '23505', constraint: 'users_phone_e164_key' },
    });
  });

  it('drops the text of JSON errors, which quote the input', () => {
    let error: unknown;
    try {
      JSON.parse('{"bio": secret}');
    } catch (caught) {
      error = caught;
    }
    expect(JSON.stringify(safeError(error))).not.toContain('secret');
  });

  it('keeps the message and stack frames of ordinary bugs', () => {
    const result = safeError(new TypeError('x is not a function'));
    expect(result.message).toBe('x is not a function');
    expect(result.stack).toMatch(/^\s+at /);
  });
});
