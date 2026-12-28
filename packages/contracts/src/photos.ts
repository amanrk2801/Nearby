import { z } from 'zod';

export const PHOTOS_MIN = 2;
export const PHOTOS_MAX = 6;
/** The app shrinks photos before sending them, so this is generous. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** The app always sends JPEG. The file itself is checked again after upload. */
export const photoUploadRequestSchema = z.object({
  contentType: z.literal('image/jpeg'),
  bytes: z.number().int().min(1).max(PHOTO_MAX_BYTES, 'This photo is too large'),
});

/** Where to send the file, directly to storage. The link is short-lived and fits only this file. */
export const photoUploadSchema = z.object({
  photoId: z.uuid(),
  url: z.url(),
  headers: z.record(z.string(), z.string()),
});

/** Only `approved` photos are ever shown to other people. */
export const photoStateSchema = z.enum([
  'uploading',
  'processing',
  'in_review',
  'approved',
  'rejected',
]);
export type PhotoState = z.infer<typeof photoStateSchema>;

export const photoRejectionSchema = z.enum(['unreadable', 'too_small', 'against_rules']);
export type PhotoRejection = z.infer<typeof photoRejectionSchema>;

/** One of the signed-in user's own photos, in display order. */
export const myPhotoSchema = z.object({
  id: z.uuid(),
  state: photoStateSchema,
  rejection: photoRejectionSchema.nullable(),
  /** Short-lived links. Null until the photo has been processed. */
  url: z.url().nullable(),
  thumbnailUrl: z.url().nullable(),
});
export const myPhotosSchema = z.object({ items: z.array(myPhotoSchema) });
export type MyPhoto = z.infer<typeof myPhotoSchema>;

/** Every photo ID once, in the new order. */
export const photoOrderSchema = z.object({
  ids: z
    .array(z.uuid())
    .min(1)
    .max(PHOTOS_MAX)
    .refine((ids) => new Set(ids).size === ids.length, 'Each photo can appear only once'),
});
