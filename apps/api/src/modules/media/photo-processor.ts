import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { PHOTO_MAX_BYTES, type PhotoRejection } from '@nearby/contracts';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { photoErasures, userPhotos } from '../../database/schema/index.js';
import { StorageService } from '../../storage/storage.service.js';
import { RiskService } from '../location/risk.service.js';
import { AccountStatusService } from '../users/account-status.service.js';
import { SAME_PICTURE_BITS } from './photo-fingerprint.js';
import { incomingKey, photoKeys } from './photo-keys.js';
import { PhotoQueue } from './photo-queue.js';
import { processImage } from './process-image.js';

const BATCH = 100;

/** The worker's side of photos: cleans uploads and erases files. Every step is safe to repeat. */
@Injectable()
export class PhotoProcessor {
  private readonly logger = new Logger(PhotoProcessor.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly queue: PhotoQueue,
    private readonly status: AccountStatusService,
    private readonly risk: RiskService,
  ) {}

  async process(photoId: string): Promise<void> {
    const storageKey = await this.claim(photoId);
    if (!storageKey) return;

    const input = await this.storage.read('incoming', incomingKey(photoId), PHOTO_MAX_BYTES);
    const result = input ? await processImage(input) : { rejection: 'unreadable' as const };
    if ('rejection' in result) {
      await this.reject(photoId, result.rejection);
    } else {
      const keys = photoKeys(storageKey);
      await Promise.all([
        this.storage.write('photos', keys.large, result.large, 'image/jpeg'),
        this.storage.write('photos', keys.small, result.small, 'image/jpeg'),
      ]);
      const saved = await this.db
        .update(userPhotos)
        .set({ processedAt: sql`now()`, fingerprint: result.fingerprint })
        .where(and(this.unprocessed(photoId), eq(userPhotos.storageKey, storageKey)))
        .returning({ userId: userPhotos.userId });
      // The photo was removed, or another run took over, while this one was working.
      const [photo] = saved;
      if (!photo) return this.storage.erase('photos', Object.values(keys));
      if (result.fingerprint !== null && (await this.isCopied(photo.userId, result.fingerprint))) {
        await this.risk.record(photo.userId, 'duplicate_photo');
      }
    }
    await this.storage.erase('incoming', [incomingKey(photoId)]);
  }

  /** Catches up on everything that did not happen on time. */
  async sweep(): Promise<void> {
    // Uploads that were started and never finished.
    await this.db
      .delete(userPhotos)
      .where(
        and(
          isNull(userPhotos.uploadedAt),
          lt(userPhotos.createdAt, sql`now() - interval '1 hour'`),
        ),
      );
    // Photos that fail for a whole day will not succeed.
    const failed = await this.db
      .update(userPhotos)
      .set({ status: 'rejected', rejectionReason: 'unreadable' })
      .where(and(this.unprocessed(), lt(userPhotos.uploadedAt, sql`now() - interval '1 day'`)))
      .returning({ userId: userPhotos.userId });
    for (const { userId } of failed) await this.status.refresh(userId);

    const late = await this.db
      .select({ id: userPhotos.id })
      .from(userPhotos)
      .where(and(this.unprocessed(), lt(userPhotos.uploadedAt, sql`now() - interval '2 minutes'`)))
      .limit(BATCH);
    for (const { id } of late) await this.queue.process(id);

    while ((await this.eraseBatch()) === BATCH);
  }

  /**
   * Gives this run its own place to write. An upload link works for some minutes, so a file could be
   * swapped while two runs overlap. With separate places, what was checked is what is kept.
   */
  private async claim(photoId: string): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      const [photo] = await tx
        .select({ storageKey: userPhotos.storageKey, uploadedAt: userPhotos.uploadedAt })
        .from(userPhotos)
        .where(this.unprocessed(photoId))
        .for('update');
      if (!photo?.uploadedAt) return null;
      const storageKey = randomUUID();
      // An earlier run may have stopped after writing its files.
      await tx.insert(photoErasures).values({ storageKey: photo.storageKey }).onConflictDoNothing();
      await tx.update(userPhotos).set({ storageKey }).where(eq(userPhotos.id, photoId));
      return storageKey;
    });
  }

  /** Whether another account uses the same picture. A moderator decides what that means. */
  private async isCopied(userId: string, fingerprint: bigint): Promise<boolean> {
    const { rows } = await this.db.execute(sql`
      SELECT 1 FROM user_photos WHERE user_id <> ${userId} AND fingerprint IS NOT NULL
        AND bit_count((fingerprint # ${fingerprint.toString()}::bigint)::bit(64)) <= ${SAME_PICTURE_BITS}
      LIMIT 1`);
    return rows.length > 0;
  }

  private async reject(photoId: string, reason: PhotoRejection): Promise<void> {
    const [photo] = await this.db
      .update(userPhotos)
      .set({ status: 'rejected', rejectionReason: reason })
      .where(this.unprocessed(photoId))
      .returning({ userId: userPhotos.userId });
    if (photo) await this.status.refresh(photo.userId);
    this.logger.log({ photoId, reason }, 'Photo rejected');
  }

  private eraseBatch(): Promise<number> {
    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ storageKey: photoErasures.storageKey, photoId: photoErasures.photoId })
        .from(photoErasures)
        .limit(BATCH)
        .for('update', { skipLocked: true });
      if (rows.length === 0) return 0;
      await this.storage.erase(
        'photos',
        rows.flatMap((row) => Object.values(photoKeys(row.storageKey))),
      );
      await this.storage.erase(
        'incoming',
        rows.flatMap((row) => (row.photoId ? [incomingKey(row.photoId)] : [])),
      );
      await tx.delete(photoErasures).where(
        inArray(
          photoErasures.storageKey,
          rows.map((row) => row.storageKey),
        ),
      );
      return rows.length;
    });
  }

  private unprocessed(photoId?: string) {
    return and(
      photoId === undefined ? undefined : eq(userPhotos.id, photoId),
      eq(userPhotos.status, 'pending'),
      isNull(userPhotos.processedAt),
    );
  }
}
