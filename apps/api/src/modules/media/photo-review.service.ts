import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { moderationActions, userPhotos } from '../../database/schema/index.js';

/** Decisions about photos by staff. The review screen that uses this arrives in milestone 6.1. */
@Injectable()
export class PhotoReviewService {
  constructor(@Inject(DB) private readonly db: Database) {}

  waiting() {
    return this.db
      .select({ id: userPhotos.id })
      .from(userPhotos)
      .where(and(eq(userPhotos.status, 'pending'), isNotNull(userPhotos.processedAt)))
      .orderBy(asc(userPhotos.processedAt));
  }

  /** False when the photo is gone, not processed yet, or already decided. */
  decide(photoId: string, decision: 'approve' | 'reject', staffId: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [photo] = await tx
        .update(userPhotos)
        .set(
          decision === 'approve'
            ? { status: 'approved' }
            : { status: 'rejected', rejectionReason: 'against_rules' },
        )
        .where(
          and(
            eq(userPhotos.id, photoId),
            eq(userPhotos.status, 'pending'),
            isNotNull(userPhotos.processedAt),
          ),
        )
        .returning({ userId: userPhotos.userId });
      if (!photo) return false;
      await tx.insert(moderationActions).values({
        staffId,
        subjectId: photo.userId,
        action: `${decision}_photo`,
        reason: sql`${`photo ${photoId}`}`,
      });
      return true;
    });
  }
}
