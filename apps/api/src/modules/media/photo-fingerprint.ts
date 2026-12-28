import type { Sharp } from 'sharp';

/** Copies differ by a few bits, other pictures by about 32. */
export const SAME_PICTURE_BITS = 6;

const SIDE = 32;
const KEPT = 8;
/** cos(π·k·(2n+1) / 2N): how strongly pixel n belongs to wave k. */
const WAVES = Array.from({ length: KEPT + 1 }, (_, k) =>
  Array.from({ length: SIDE }, (_, n) => Math.cos((Math.PI * k * (2 * n + 1)) / (2 * SIDE))),
);

/**
 * What a picture looks like, in 64 bits: which of its broad light and dark shapes are stronger than
 * most. Resizing, saving again and changing the brightness hardly alter it. Null for a picture
 * without enough in it to compare, such as a plain colour.
 */
export async function fingerprint(image: Sharp): Promise<bigint | null> {
  const grey = await image
    .clone()
    .autoOrient()
    .greyscale()
    .resize({ width: SIDE, height: SIDE, fit: 'fill' })
    .raw()
    .toBuffer();
  const strengths: number[] = [];
  for (const down of WAVES.slice(0, KEPT)) {
    for (const across of WAVES.slice(1)) {
      let sum = 0;
      for (let i = 0; i < SIDE * SIDE; i++) {
        sum += (grey[i] ?? 0) * (across[i % SIDE] ?? 0) * (down[Math.floor(i / SIDE)] ?? 0);
      }
      strengths.push(sum);
    }
  }
  // Weaker than one brightness level: noise, not a shape.
  if (Math.max(...strengths.map(Math.abs)) < SIDE * SIDE) return null;
  const middle = strengths.toSorted((a, b) => a - b)[KEPT * 4] ?? 0;
  const bits = strengths.reduce((all, s) => (all << 1n) | (s >= middle ? 1n : 0n), 0n);
  // PostgreSQL's bigint is signed.
  return BigInt.asIntN(64, bits);
}
