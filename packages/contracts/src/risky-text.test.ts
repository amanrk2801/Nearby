import { describe, expect, it } from 'vitest';
import { riskyText } from './risky-text.js';

describe('riskyText', () => {
  it.each([
    ['send 500 to asha.k@okaxis', 'payment'],
    ['do you have GPay?', 'payment'],
    ['look at https://example.test/x', 'link'],
    ['join bit.ly/abc', 'link'],
    ['call me 98765 43210', 'phone'],
    ['+91-98765-43210', 'phone'],
    ['९८७६५४३२१०', 'phone'],
  ])('notices %s', (text, kind) => {
    expect(riskyText(text)).toBe(kind);
  });

  it.each([
    'See you at 6:30 near FC Road',
    'I was born in 1998, you?',
    'ok.come at 7',
    'write to asha@example.com',
    'It cost 1250000 rupees',
    'उद्या भेटूया का?',
  ])('leaves alone: %s', (text) => {
    expect(riskyText(text)).toBeNull();
  });
});
