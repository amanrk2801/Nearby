import type { PhotoRejection } from '@nearby/contracts';
import sharp, { type Sharp } from 'sharp';
import { fingerprint } from './photo-fingerprint.js';

/** Shortest side. Smaller photos look poor on a card. */
const MIN_SIDE = 400;
/** Stops a small file that unpacks into an enormous image from exhausting memory. */
const MAX_PIXELS = 50_000_000;

export type ProcessedImage =
  { large: Buffer; small: Buffer; fingerprint: bigint | null } | { rejection: PhotoRejection };

/**
 * Rebuilds a photo from its pixels. Nothing else survives: no GPS position, camera details, embedded
 * preview, or data hidden after the image. Location is the reason this must run before anyone looks.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const image = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
  try {
    const { format, width, height } = await image.metadata();
    if (format !== 'jpeg') return { rejection: 'unreadable' };
    if (Math.min(width, height) < MIN_SIDE) return { rejection: 'too_small' };
    const [large, small, looks] = await Promise.all([
      render(image, 1440, 82),
      render(image, 480, 75),
      fingerprint(image),
    ]);
    return { large, small, fingerprint: looks };
  } catch {
    // The file is damaged or not really an image. Details could quote its contents.
    return { rejection: 'unreadable' };
  }
}

function render(image: Sharp, side: number, quality: number): Promise<Buffer> {
  return (
    image
      .clone()
      // Phones store sideways photos with a "turn me" note, which is about to be removed.
      .autoOrient()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer()
  );
}
