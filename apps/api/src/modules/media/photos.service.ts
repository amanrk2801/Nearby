import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type MyPhoto, type PhotoRejection, PHOTOS_MAX, type PhotoState } from '@nearby/contracts';
import { and, asc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { userPhotos, users } from '../../database/schema/index.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { StorageService } from '../../storage/storage.service.js';
import { AccountStatusService } from '../users/account-status.service.js';
import { ConsentsService } from '../users/consents.service.js';
import { UsersService } from '../users/users.service.js';
import { PhotoQueue } from './photo-queue.js';
import { incomingKey, photoKeys } from './photo-keys.js';

const UPLOADS_PER_DAY = 40;
type Photo = typeof userPhotos.$inferSelect;
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** A person's own photos. Nothing here may be used to show a photo to someone else. */
@Injectable()
export class PhotosService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly queue: PhotoQueue,
    private readonly limiter: RateLimiter,
    private readonly consents: ConsentsService,
    private readonly users: UsersService,
    private readonly status: AccountStatusService,
  ) {}

  async list(userId: string): Promise<MyPhoto[]> {
    const photos = await this.db
      .select()
      .from(userPhotos)
      .where(eq(userPhotos.userId, userId))
      .orderBy(asc(userPhotos.position));
    return Promise.all(photos.map((photo) => this.describe(photo)));
  }

  /** Photos that count towards the minimum: sent, and not rejected. */
  countUsable(userId: string): Promise<number> {
    return this.db.$count(
      userPhotos,
      and(
        eq(userPhotos.userId, userId),
        isNotNull(userPhotos.uploadedAt),
        ne(userPhotos.status, 'rejected'),
      ),
    );
  }

  /** Reserves a place and returns a link to send the file to. */
  async startUpload(userId: string, contentType: string, bytes: number) {
    await this.consents.require(userId, 'core_service');
    if ((await this.users.birthDate(userId)) === null) {
      throw new AppError('CONFLICT', 'Enter your date of birth first');
    }
    await this.limiter.consume([
      { key: `photo:upload:${userId}`, max: UPLOADS_PER_DAY, windowSeconds: 86_400 },
    ]);
    const photoId = await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const taken = await tx
        .select({ position: userPhotos.position })
        .from(userPhotos)
        .where(eq(userPhotos.userId, userId));
      const used = new Set(taken.map((photo) => photo.position));
      const position = Array.from({ length: PHOTOS_MAX }, (_, i) => i).find((i) => !used.has(i));
      if (position === undefined) {
        throw new AppError('CONFLICT', `You can have up to ${PHOTOS_MAX} photos`);
      }
      const [photo] = await tx
        .insert(userPhotos)
        .values({ userId, position, storageKey: randomUUID() })
        .returning({ id: userPhotos.id });
      if (!photo) throw new Error('Photo was not created');
      return photo.id;
    });
    const link = await this.storage.uploadLink(
      'incoming',
      incomingKey(photoId),
      contentType,
      bytes,
    );
    return { photoId, ...link };
  }

  /** The app says the file has been sent. Safe to repeat. */
  async finishUpload(userId: string, photoId: string): Promise<void> {
    const mine = and(eq(userPhotos.id, photoId), eq(userPhotos.userId, userId));
    const [photo] = await this.db.select().from(userPhotos).where(mine);
    if (!photo) throw new AppError('NOT_FOUND', 'Photo not found');
    if (photo.uploadedAt) return;
    if ((await this.storage.size('incoming', incomingKey(photoId))) === null) {
      throw new AppError('CONFLICT', 'The photo has not arrived. Send it again');
    }
    await this.db
      .update(userPhotos)
      .set({ uploadedAt: sql`now()` })
      .where(and(mine, isNull(userPhotos.uploadedAt)));
    await this.queue.process(photoId);
    await this.status.refresh(userId);
  }

  async reorder(userId: string, ids: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const photos = await tx
        .select({ id: userPhotos.id })
        .from(userPhotos)
        .where(eq(userPhotos.userId, userId));
      const mine = new Set(photos.map((photo) => photo.id));
      if (ids.length !== mine.size || !ids.every((id) => mine.has(id))) {
        throw new AppError('CONFLICT', 'Your photos have changed. Reload and try again');
      }
      await tx.execute(sql`SET CONSTRAINTS ALL DEFERRED`);
      for (const [position, id] of ids.entries()) {
        await tx.update(userPhotos).set({ position }).where(eq(userPhotos.id, id));
      }
    });
    // The first photo decides about the verified badge.
    await this.status.refresh(userId);
  }

  /** The row goes now. A database trigger queues the files, which the worker then erases. */
  async remove(userId: string, photoId: string): Promise<void> {
    const removed = await this.db
      .delete(userPhotos)
      .where(and(eq(userPhotos.id, photoId), eq(userPhotos.userId, userId)))
      .returning({ id: userPhotos.id });
    if (removed.length === 0) throw new AppError('NOT_FOUND', 'Photo not found');
    await this.status.refresh(userId);
    await this.queue.sweepSoon();
  }

  /** Makes changes to one person's set of photos happen one after another. */
  private async lock(tx: Transaction, userId: string): Promise<void> {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
  }

  private async describe(photo: Photo): Promise<MyPhoto> {
    const state = stateOf(photo);
    const visible = state === 'in_review' || state === 'approved';
    const keys = photoKeys(photo.storageKey);
    const [url, thumbnailUrl] = visible
      ? await Promise.all([
          this.storage.viewLink('photos', keys.large),
          this.storage.viewLink('photos', keys.small),
        ])
      : [null, null];
    return {
      id: photo.id,
      state,
      rejection: photo.rejectionReason as PhotoRejection | null,
      url,
      thumbnailUrl,
    };
  }
}

function stateOf(photo: Photo): PhotoState {
  if (photo.status !== 'pending') return photo.status;
  if (photo.processedAt) return 'in_review';
  return photo.uploadedAt ? 'processing' : 'uploading';
}
