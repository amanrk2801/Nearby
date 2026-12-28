import { Inject, Injectable } from '@nestjs/common';
import type { Interest, Preferences, Settings } from '@nearby/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { interests, userInterests, userPreferences, users } from '../../database/schema/index.js';
import { AccountStatusService } from '../users/account-status.service.js';
import { ConsentsService } from '../users/consents.service.js';

/** Who someone wants to meet, and what they like. */
@Injectable()
export class PreferencesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly consents: ConsentsService,
    private readonly status: AccountStatusService,
  ) {}

  catalogue(): Promise<Interest[]> {
    return this.db
      .select({ id: interests.id, label: interests.label })
      .from(interests)
      .where(eq(interests.isActive, true))
      .orderBy(asc(interests.label));
  }

  interestsOf(userId: string): Promise<Interest[]> {
    return this.db
      .select({ id: interests.id, label: interests.label })
      .from(userInterests)
      .innerJoin(interests, eq(interests.id, userInterests.interestId))
      .where(eq(userInterests.userId, userId))
      .orderBy(asc(interests.label));
  }

  /** Replaces the whole set. A retired interest can be kept, but not newly added. */
  async setInterests(userId: string, ids: number[]): Promise<Interest[]> {
    await this.consents.require(userId, 'core_service');
    await this.db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const mine = and(eq(userInterests.userId, userId), inArray(userInterests.interestId, ids));
      const kept = await tx
        .select({ id: userInterests.interestId })
        .from(userInterests)
        .where(mine);
      const offered = await tx
        .select({ id: interests.id })
        .from(interests)
        .where(and(inArray(interests.id, ids), eq(interests.isActive, true)));
      const allowed = new Set([...kept, ...offered].map((row) => row.id));
      if (!ids.every((id) => allowed.has(id))) {
        throw new AppError('CONFLICT', 'The list of interests has changed. Choose again');
      }
      await tx.delete(userInterests).where(eq(userInterests.userId, userId));
      await tx.insert(userInterests).values(ids.map((interestId) => ({ userId, interestId })));
    });
    await this.status.refresh(userId);
    return this.interestsOf(userId);
  }

  async mine(userId: string): Promise<Preferences> {
    const [row] = await this.db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId));
    if (!row) throw new AppError('NOT_FOUND', 'No preferences yet');
    return row;
  }

  async save(userId: string, input: Preferences): Promise<Preferences> {
    await this.consents.require(userId, 'core_service');
    await this.db
      .insert(userPreferences)
      .values({ userId, ...input })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: { ...input, updatedAt: sql`now()` },
      });
    await this.status.refresh(userId);
    return this.mine(userId);
  }

  /** Kept in the same row as the preferences, which every active account has. */
  settings(userId: string): Promise<Settings> {
    return this.mine(userId) as Promise<Preferences & Settings>;
  }

  async changeSettings(userId: string, change: Partial<Settings>): Promise<Settings> {
    await this.db
      .update(userPreferences)
      .set({ ...change, updatedAt: sql`now()` })
      .where(eq(userPreferences.userId, userId));
    return this.settings(userId);
  }
}
