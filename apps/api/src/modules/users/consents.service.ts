import { Inject, Injectable } from '@nestjs/common';
import type { ConsentPurpose } from '@nearby/contracts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { activeSessions, consents } from '../../database/schema/index.js';
import { AccountStatusService } from './account-status.service.js';
import { CONSENT_NOTICES } from './consent-notice.js';

@Injectable()
export class ConsentsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly status: AccountStatusService,
  ) {}

  async list(userId: string) {
    const rows = await this.db
      .select({
        purpose: consents.purpose,
        noticeVersion: consents.noticeVersion,
        grantedAt: consents.grantedAt,
      })
      .from(consents)
      .where(and(eq(consents.userId, userId), isNull(consents.withdrawnAt)));
    return rows.map((row) => ({ ...row, grantedAt: row.grantedAt.toISOString() }));
  }

  /** Records agreement to the current notice. Repeating it keeps the first record. */
  async grant(userId: string, purpose: ConsentPurpose, noticeVersion: string): Promise<void> {
    if (noticeVersion !== CONSENT_NOTICES[purpose].version) {
      throw new AppError('CONFLICT', 'This notice has changed. Read the new one to continue');
    }
    await this.db.insert(consents).values({ userId, purpose, noticeVersion }).onConflictDoNothing();
    await this.status.refresh(userId);
  }

  /** The record stays, marked as withdrawn. Without it the account is hidden at once. */
  async withdraw(userId: string, purpose: ConsentPurpose): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Starting Nearby takes this lock too, so it cannot begin on an agreement that just ended.
      await tx.execute(sql`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`);
      await tx
        .update(consents)
        .set({ withdrawnAt: sql`now()` })
        .where(this.live(userId, purpose));
      if (purpose === 'location_discovery') {
        await tx.delete(activeSessions).where(eq(activeSessions.userId, userId));
      }
    });
    if (purpose === 'selfie_verification') {
      await this.db.execute(sql`DELETE FROM verifications WHERE user_id = ${userId}`);
      await this.db.execute(
        sql`UPDATE user_photos SET verified_at = NULL WHERE user_id = ${userId}`,
      );
    }
    await this.status.refresh(userId);
  }

  async has(userId: string, purpose: ConsentPurpose): Promise<boolean> {
    return (await this.db.$count(consents, this.live(userId, purpose))) > 0;
  }

  async require(userId: string, purpose: ConsentPurpose): Promise<void> {
    if (!(await this.has(userId, purpose))) {
      throw new AppError('CONSENT_REQUIRED', 'Read and accept how your information is used first');
    }
  }

  private live(userId: string, purpose: ConsentPurpose) {
    return and(
      eq(consents.userId, userId),
      eq(consents.purpose, purpose),
      isNull(consents.withdrawnAt),
    );
  }
}
