import { Inject, Injectable } from '@nestjs/common';
import { INTERESTS_MIN, PHOTOS_MIN } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';

/**
 * Decides whether an account is `active`, which is what makes a person visible to others. Call
 * `refresh` after changing anything it looks at. Suspended, banned and deleted accounts are never
 * touched here.
 */
@Injectable()
export class AccountStatusService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async refresh(userId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Two changes at once: the second waits here, then sees what the first one saved.
      await tx.execute(sql`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`);
      await tx.execute(sql`
        WITH state AS (
          SELECT u.id, (
            u.birth_date IS NOT NULL
            AND EXISTS (SELECT 1 FROM consents c WHERE c.user_id = u.id
                        AND c.purpose = 'core_service' AND c.withdrawn_at IS NULL)
            AND EXISTS (SELECT 1 FROM user_profiles p WHERE p.user_id = u.id)
            AND EXISTS (SELECT 1 FROM user_preferences p WHERE p.user_id = u.id)
            AND (SELECT count(*) FROM user_interests i WHERE i.user_id = u.id) >= ${INTERESTS_MIN}
            AND (SELECT count(*) FROM user_photos p WHERE p.user_id = u.id
                 AND p.uploaded_at IS NOT NULL AND p.status <> 'rejected') >= ${PHOTOS_MIN}
            AND EXISTS (SELECT 1 FROM user_photos p WHERE p.user_id = u.id AND p.status = 'approved')
            AND u.review_hold_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM deletion_requests d WHERE d.user_id = u.id
                            AND d.cancelled_at IS NULL)
          ) AS complete
          FROM users u WHERE u.id = ${userId}
        )
        UPDATE users u
        SET status = (CASE WHEN state.complete THEN 'active' ELSE 'onboarding' END)::user_status,
            updated_at = now()
        FROM state
        WHERE u.id = state.id AND u.status IN ('onboarding', 'active')
          AND (u.status = 'active') <> state.complete`);
      // The badge is about the first photo others see. A new one there needs a new check.
      await tx.execute(sql`
        UPDATE user_profiles SET verified_at = NULL
        WHERE user_id = ${userId} AND verified_at IS NOT NULL AND NOT coalesce(
          (SELECT p.verified_at IS NOT NULL FROM user_photos p
           WHERE p.user_id = ${userId} AND p.status = 'approved' ORDER BY p.position LIMIT 1), false)`);
      // Nobody stays visible after losing the right to be.
      await tx.execute(sql`
        DELETE FROM active_sessions s USING users u
        WHERE s.user_id = ${userId} AND u.id = s.user_id AND u.status <> 'active'`);
    });
  }
}
