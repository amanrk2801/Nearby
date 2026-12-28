import { waitMessage } from './messages';
import { formatPhone, phoneFormSchema } from './phone';

describe('phone form', () => {
  it.each(['9876543210', '98765 43210', '09876543210', '+91 98765-43210', '919876543210'])(
    'understands %s',
    (phone) => {
      expect(phoneFormSchema.parse({ phone })).toEqual({ phone: '+919876543210' });
    },
  );

  it.each(['', '98765', '1234567890', '+1 415 555 0100'])('rejects "%s"', (phone) => {
    expect(phoneFormSchema.safeParse({ phone }).success).toBe(false);
  });

  it('shows the number in a readable form', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
  });
});

describe('waitMessage', () => {
  it.each([
    [1, '1 second'],
    [30, '30 seconds'],
    [120, '2 minutes'],
    [80_000, '23 hours'],
  ])('%i', (seconds, text) => {
    expect(waitMessage(seconds)).toContain(`in ${text}`);
  });
});
