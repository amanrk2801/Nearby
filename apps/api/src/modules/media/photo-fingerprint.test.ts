import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { fingerprint, SAME_PICTURE_BITS } from './photo-fingerprint.js';

/** Soft shapes in random places: what a photo looks like when it is tiny. */
function picture(seed: number) {
  let state = seed * 7919;
  const random = (max: number) => {
    state = (state * 48271) % 2147483647;
    return (state / 2147483647) * max;
  };
  const shapes = Array.from(
    { length: 12 },
    () =>
      `<ellipse cx="${random(100)}%" cy="${random(100)}%" rx="${5 + random(30)}%" ry="${5 + random(30)}%" fill="hsl(${random(360)} 60% ${15 + random(65)}%)"/>`,
  );
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="100%" height="100%" fill="#777"/>${shapes.join('')}</svg>`,
    ),
  );
}
const bits = (a: bigint | null, b: bigint | null) =>
  BigInt.asUintN(64, (a ?? 0n) ^ (b ?? 0n))
    .toString(2)
    .replaceAll('0', '').length;

describe('fingerprint', () => {
  it('stays nearly the same for a smaller, brighter copy', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const original = await picture(seed).jpeg().toBuffer();
      const copy = await sharp(original)
        .resize(480)
        .modulate({ brightness: 1.1 })
        .jpeg({ quality: 50 })
        .toBuffer();
      const [a, b] = [await fingerprint(sharp(original)), await fingerprint(sharp(copy))];
      expect(a).not.toBeNull();
      expect(bits(a, b)).toBeLessThanOrEqual(SAME_PICTURE_BITS);
    }
  });

  it('differs between pictures', async () => {
    const all = await Promise.all(
      Array.from({ length: 40 }, (_, i) => fingerprint(picture(i + 1))),
    );
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) expect(bits(a, b)).toBeGreaterThan(SAME_PICTURE_BITS);
    });
  });

  it('says nothing about a plain colour', async () => {
    const plain = sharp({ create: { width: 500, height: 500, channels: 3, background: '#c33' } });
    expect(await fingerprint(plain)).toBeNull();
  });
});
