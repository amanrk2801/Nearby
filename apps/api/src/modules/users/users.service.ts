import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ageOn, MIN_AGE, todayInIndia } from '@nearby/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { users } from '../../database/schema/index.js';

@Injectable()
export class UsersService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
  ) {}

  /** The account for a verified number, created on first sign-in. Safe when called twice at once. */
  async findOrCreate(phone: string) {
    const phoneHmac = createHmac('sha256', this.env.PHONE_HASH_KEY).update(phone).digest();
    // A hash kept by a deleted account means that something still applies to this number.
    const left = await this.db
      .select({
        status: users.returnStatus,
        reviewHoldAt: users.reviewHoldAt,
        ageRefusedAt: users.ageRefusedAt,
      })
      .from(users)
      .where(and(eq(users.phoneHmac, phoneHmac), eq(users.status, 'deleted')))
      .orderBy(desc(users.deletedAt));
    await this.db
      .insert(users)
      .values({
        phoneE164: phone,
        phoneHmac,
        ...(left.some(({ status }) => status === 'suspended') && { status: 'suspended' as const }),
        reviewHoldAt: left.find((before) => before.reviewHoldAt)?.reviewHoldAt ?? null,
        ageRefusedAt: left.find((before) => before.ageRefusedAt)?.ageRefusedAt ?? null,
      })
      .onConflictDoNothing();
    const [user] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.phoneE164, phone));
    if (!user) throw new Error('Account was not created');
    return user;
  }

  /** Only for choosing a budget. The answer must never reach whoever asked. */
  async isKnown(phone: string): Promise<boolean> {
    return (await this.db.$count(users, eq(users.phoneE164, phone))) > 0;
  }

  async phone(userId: string): Promise<string> {
    const [user] = await this.db
      .select({ phone: users.phoneE164 })
      .from(users)
      .where(eq(users.id, userId));
    if (!user?.phone) throw new Error('Account has no number');
    return user.phone;
  }

  async birthDate(userId: string): Promise<string | null> {
    const [user] = await this.db
      .select({ birthDate: users.birthDate })
      .from(users)
      .where(eq(users.id, userId));
    return user?.birthDate ?? null;
  }

  /**
   * Sets the birth date once. An age under 18 is refused and remembered without the date, so that
   * trying older dates one after another does not work.
   */
  async setBirthDate(userId: string, birthDate: string): Promise<void> {
    const outcome = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .select({ birthDate: users.birthDate, refusedAt: users.ageRefusedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      if (!user) throw new Error('Account not found');
      // The same date again is a retry after a lost response.
      if (user.birthDate !== null) return user.birthDate === birthDate ? 'ok' : 'locked';

      const retryAfter = this.env.AGE_RETRY_DAYS * 86_400_000;
      if (user.refusedAt && Date.now() - user.refusedAt.getTime() < retryAfter) return 'underage';

      if (ageOn(birthDate, todayInIndia()) < MIN_AGE) {
        await tx
          .update(users)
          .set({ ageRefusedAt: sql`now()`, updatedAt: sql`now()` })
          .where(eq(users.id, userId));
        return 'underage';
      }
      await tx
        .update(users)
        .set({ birthDate, ageRefusedAt: null, updatedAt: sql`now()` })
        .where(eq(users.id, userId));
      return 'ok';
    });
    // Thrown out here, because throwing inside would undo the record of the refusal.
    if (outcome === 'locked') {
      throw new AppError('CONFLICT', 'Your date of birth is already set and cannot be changed');
    }
    if (outcome === 'underage') {
      throw new AppError('UNDERAGE', `You must be ${MIN_AGE} or older to use Nearby`);
    }
  }
}
