import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { RETENTION_POLICY } from '../../config/policies.js';
import { DB, type Database } from '../../database/database.module.js';

const BATCH = 50;
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Erases accounts whose grace period is over, in the three stages described in
 * docs/architecture/security-privacy.md. Each stage is saved on its own, so a failure continues
 * where it stopped.
 */
@Injectable()
export class AccountEraser {
  private readonly logger = new Logger(AccountEraser.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async run(): Promise<void> {
    const { rows } = await this.db.execute<{ id: string }>(sql`
      SELECT id FROM deletion_requests
      WHERE cancelled_at IS NULL AND personal_data_erased_at IS NULL AND execute_after <= now()
      ORDER BY execute_after LIMIT ${BATCH}`);
    for (const { id } of rows) {
      try {
        await this.stage(id, 'retention_handled_at', () => Promise.resolve());
        await this.stage(id, 'content_erased_at', eraseContent);
        await this.stage(id, 'personal_data_erased_at', (tx, userId) =>
          erasePersonalData(tx, userId, this.env.AGE_RETRY_DAYS),
        );
        this.logger.log({ deletionId: id }, 'Account erased');
      } catch (error) {
        // One account that fails must not hold up the others.
        this.logger.error({ err: error, deletionId: id }, 'Account could not be erased');
      }
    }
  }

  private async stage(
    id: string,
    column: 'retention_handled_at' | 'content_erased_at' | 'personal_data_erased_at',
    erase: (tx: Transaction, userId: string) => Promise<void>,
  ): Promise<void> {
    const done = sql.identifier(column);
    await this.db.transaction(async (tx) => {
      // The lock decides between erasing and cancelling at the same moment.
      const { rows } = await tx.execute<{ user_id: string }>(sql`
        SELECT user_id FROM deletion_requests
        WHERE id = ${id} AND cancelled_at IS NULL AND ${done} IS NULL FOR UPDATE`);
      const [request] = rows;
      if (!request) return;
      await erase(tx, request.user_id);
      await tx.execute(sql`
        UPDATE deletion_requests SET ${done} = now(), policy_version = ${RETENTION_POLICY.version}
        WHERE id = ${id}`);
    });
  }
}

/** Photos, messages, swipes, matches, interests and notifications. */
async function eraseContent(tx: Transaction, userId: string): Promise<void> {
  // A trigger queues the photo files. Conversations and their messages go with the matches.
  await tx.execute(sql`DELETE FROM user_photos WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM matches WHERE user_a = ${userId} OR user_b = ${userId}`);
  await tx.execute(sql`DELETE FROM swipes WHERE swiper_id = ${userId} OR target_id = ${userId}`);
  await tx.execute(sql`DELETE FROM user_interests WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM notifications WHERE user_id = ${userId}`);
}

/**
 * Everything else that says who the person was. The empty row stays for references to it. Deleting
 * must not be a way around a suspension, a report nobody has decided, or the age limit: only for
 * those the number's keyed hash stays.
 */
async function erasePersonalData(
  tx: Transaction,
  userId: string,
  ageRetryDays: number,
): Promise<void> {
  await tx.execute(sql`DELETE FROM active_sessions WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM blocks WHERE blocker_id = ${userId} OR blocked_id = ${userId}`);
  await tx.execute(sql`DELETE FROM risk_signals WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM verifications WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM user_preferences WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM user_profiles WHERE user_id = ${userId}`);
  await tx.execute(sql`DELETE FROM auth_sessions WHERE user_id = ${userId}`);
  await tx.execute(sql`
    UPDATE consents SET withdrawn_at = now() WHERE user_id = ${userId} AND withdrawn_at IS NULL`);
  const suspended = sql`status IN ('suspended', 'banned')`;
  const undecided = sql`(review_hold_at IS NOT NULL OR EXISTS (
    SELECT 1 FROM reports r WHERE r.reported_id = users.id AND r.status IN ('open', 'in_review')))`;
  const refused = sql`coalesce(age_refused_at > now() - make_interval(days => ${ageRetryDays}), false)`;
  await tx.execute(sql`
    UPDATE users SET
      phone_hmac = CASE WHEN ${suspended} OR ${undecided} OR ${refused} THEN phone_hmac END,
      return_status = CASE WHEN ${suspended} THEN 'suspended'::user_status END,
      review_hold_at = CASE WHEN ${undecided} THEN coalesce(review_hold_at, now()) END,
      age_refused_at = CASE WHEN ${refused} THEN age_refused_at END,
      phone_e164 = NULL, birth_date = NULL,
      status = 'deleted', deleted_at = now(), updated_at = now()
    WHERE id = ${userId}`);
}
