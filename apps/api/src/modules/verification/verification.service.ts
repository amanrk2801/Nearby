import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Verification } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { StorageService } from '../../storage/storage.service.js';
import { photoKeys } from '../media/photo-keys.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AccountStatusService } from '../users/account-status.service.js';
import { ConsentsService } from '../users/consents.service.js';
import { type SelfieResult, SelfieVerifier } from './selfie-verifier.js';

const PER_DAY = 5;

/**
 * The verified badge. It belongs to the photos that were compared: AccountStatusService takes it
 * away when a different photo becomes the first one others see.
 */
@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly limiter: RateLimiter,
    private readonly consents: ConsentsService,
    private readonly status: AccountStatusService,
    private readonly notifications: NotificationsService,
    private readonly verifier: SelfieVerifier,
  ) {}

  async state(userId: string): Promise<Verification> {
    const { available } = this.verifier;
    const latest = await this.latest(userId);
    if (latest?.status === 'pending' && latest.ref !== null) await this.ask(userId, latest);
    const { rows } = await this.db.execute<{ verified: boolean }>(sql`
      SELECT verified_at IS NOT NULL AS verified FROM user_profiles WHERE user_id = ${userId}`);
    if (rows[0]?.verified) return { available, state: 'verified' };
    const status = (await this.latest(userId))?.status;
    // Approved without a badge means the photo has changed since.
    return { available, state: status === 'pending' || status === 'rejected' ? status : 'none' };
  }

  async start(userId: string): Promise<{ url: string | null }> {
    if (!this.verifier.available) {
      throw new AppError('UNAVAILABLE', 'Photo checks are not available yet');
    }
    await this.consents.require(userId, 'selfie_verification');
    await this.limiter.consume([{ key: `selfie:${userId}`, max: PER_DAY, windowSeconds: 86_400 }]);
    const { rows: photos } = await this.db.execute<{ id: string; key: string }>(sql`
      SELECT id, storage_key AS key FROM user_photos
      WHERE user_id = ${userId} AND status = 'approved' ORDER BY position`);
    if (photos.length === 0)
      throw new AppError('CONFLICT', 'Our team has to approve a photo first');
    const { ref, url } = await this.verifier.start(
      await Promise.all(
        photos.map(({ key }) => this.storage.viewLink('photos', photoKeys(key).large)),
      ),
    );
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE verifications SET status = 'expired', decided_at = now()
        WHERE user_id = ${userId} AND status = 'pending'`);
      await tx.execute(sql`
        INSERT INTO verifications (user_id, kind, provider_ref, photo_ids)
        VALUES (${userId}, 'selfie', ${ref}, ${`{${photos.map(({ id }) => id).join(',')}}`}::uuid[])`);
    });
    return { url };
  }

  private async latest(userId: string) {
    const { rows } = await this.db.execute<{ id: string; status: string; ref: string | null }>(sql`
      SELECT id, status, provider_ref AS ref FROM verifications
      WHERE user_id = ${userId} AND kind = 'selfie' ORDER BY created_at DESC LIMIT 1`);
    return rows[0];
  }

  private async ask(userId: string, check: { id: string; ref: string | null }): Promise<void> {
    let result: SelfieResult;
    try {
      result = await this.verifier.result(check.ref ?? '');
    } catch (error) {
      this.logger.error({ err: error }, 'The selfie provider did not answer');
      return;
    }
    if (result === 'pending') return;
    const decided = await this.db.transaction(async (tx) => {
      const { rows } = await tx.execute(sql`
        UPDATE verifications SET status = ${result}, decided_at = now()
        WHERE id = ${check.id} AND status = 'pending' RETURNING id`);
      if (rows.length === 0) return false;
      if (result === 'approved') {
        // Only the photos that were compared.
        await tx.execute(sql`
          UPDATE user_photos p SET verified_at = now() FROM verifications v
          WHERE v.id = ${check.id} AND p.user_id = ${userId} AND p.id = ANY (v.photo_ids)`);
        await tx.execute(
          sql`UPDATE user_profiles SET verified_at = now() WHERE user_id = ${userId}`,
        );
      }
      return true;
    });
    if (!decided || result !== 'approved') return;
    await this.status.refresh(userId);
    await this.notifications.add(userId, 'verified');
  }
}
