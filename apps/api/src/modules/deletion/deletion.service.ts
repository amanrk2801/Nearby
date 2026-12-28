import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { authSessions, deletionRequests } from '../../database/schema/index.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { AccountStatusService } from '../users/account-status.service.js';

/** Asking for deletion and changing one's mind. The worker does the erasing: AccountEraser. */
@Injectable()
export class DeletionService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
    private readonly status: AccountStatusService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /** Hides the account and signs out every device at once. Repeating it changes nothing. */
  async request(userId: string): Promise<Date> {
    const executeAfter = await this.db.transaction(async (tx) => {
      await tx
        .insert(deletionRequests)
        .values({
          userId,
          executeAfter: sql`now() + make_interval(days => ${this.env.DELETION_GRACE_DAYS})`,
        })
        .onConflictDoNothing();
      await tx
        .update(authSessions)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
      const [request] = await tx
        .select({ executeAfter: deletionRequests.executeAfter })
        .from(deletionRequests)
        .where(this.open(userId));
      if (!request) throw new Error('Deletion was not recorded');
      return request.executeAfter;
    });
    await this.status.refresh(userId);
    await this.realtime.recheck(userId);
    return executeAfter;
  }

  async scheduledFor(userId: string): Promise<Date | null> {
    const [request] = await this.db
      .select({ executeAfter: deletionRequests.executeAfter })
      .from(deletionRequests)
      .where(this.open(userId));
    return request?.executeAfter ?? null;
  }

  async cancel(userId: string): Promise<void> {
    const cancelled = await this.db
      .update(deletionRequests)
      .set({ cancelledAt: sql`now()` })
      // Once erasing has begun there is nothing complete to go back to.
      .where(and(this.open(userId), isNull(deletionRequests.retentionHandledAt)))
      .returning({ id: deletionRequests.id });
    if (cancelled.length === 0) throw new AppError('CONFLICT', 'There is no deletion to cancel');
    await this.status.refresh(userId);
  }

  private open(userId: string) {
    return and(
      eq(deletionRequests.userId, userId),
      isNull(deletionRequests.cancelledAt),
      isNull(deletionRequests.personalDataErasedAt),
    );
  }
}
