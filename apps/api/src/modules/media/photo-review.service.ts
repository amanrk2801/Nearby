import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { moderationActions, userPhotos } from '../../database/schema/index.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AccountStatusService } from '../users/account-status.service.js';

/** Decisions about photos by staff. */
@Injectable()
export class PhotoReviewService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly status: AccountStatusService,
    private readonly notifications: NotificationsService,
  ) {}

  waiting() {
    return this.db
      .select({ id: userPhotos.id })
      .from(userPhotos)
      .where(and(eq(userPhotos.status, 'pending'), isNotNull(userPhotos.processedAt)))
      .orderBy(asc(userPhotos.processedAt));
  }

  /** False when the photo is gone, not processed yet, or already decided. */
  async decide(photoId: string, decision: 'approve' | 'reject', staffId: string): Promise<boolean> {
    const userId = await this.db.transaction(async (tx) => {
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
            // An approved photo can still turn out to be against the rules.
            inArray(
              userPhotos.status,
              decision === 'approve' ? ['pending'] : ['pending', 'approved'],
            ),
            isNotNull(userPhotos.processedAt),
          ),
        )
        .returning({ userId: userPhotos.userId });
      if (!photo) return null;
      await tx.insert(moderationActions).values({
        staffId,
        subjectId: photo.userId,
        action: `${decision}_photo`,
        reason: `photo ${photoId}`,
      });
      return photo.userId;
    });
    // The first approved photo is what makes a complete account visible.
    if (userId === null) return false;
    await this.status.refresh(userId);
    if (decision === 'reject') await this.notifications.add(userId, 'photo_rejected');
    return true;
  }
}
