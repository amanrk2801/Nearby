import { Inject, Injectable } from '@nestjs/common';
import {
  ageOn,
  INTERESTS_MIN,
  type MyProfile,
  type OnboardingStep,
  PHOTOS_MIN,
  type ProfileInput,
  todayInIndia,
} from '@nearby/contracts';
import { eq, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { userInterests, userPreferences, userProfiles } from '../../database/schema/index.js';
import { PhotosService } from '../media/photos.service.js';
import { AccountStatusService } from '../users/account-status.service.js';
import { ConsentsService } from '../users/consents.service.js';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class ProfilesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly users: UsersService,
    private readonly consents: ConsentsService,
    private readonly photos: PhotosService,
    private readonly status: AccountStatusService,
  ) {}

  /** The steps still to do. The app shows the first one. */
  async onboarding(userId: string): Promise<OnboardingStep[]> {
    const [consent, birthDate, profiles, photos, interests, preferences] = await Promise.all([
      this.consents.has(userId, 'core_service'),
      this.users.birthDate(userId),
      this.db.$count(userProfiles, eq(userProfiles.userId, userId)),
      this.photos.countUsable(userId),
      this.db.$count(userInterests, eq(userInterests.userId, userId)),
      this.db.$count(userPreferences, eq(userPreferences.userId, userId)),
    ]);
    const steps: OnboardingStep[] = [];
    if (!consent) steps.push('consent');
    if (birthDate === null) steps.push('birth_date');
    if (profiles === 0) steps.push('profile');
    if (photos < PHOTOS_MIN) steps.push('photos');
    if (interests < INTERESTS_MIN) steps.push('interests');
    if (preferences === 0) steps.push('preferences');
    return steps;
  }

  async setBirthDate(userId: string, birthDate: string): Promise<void> {
    await this.consents.require(userId, 'core_service');
    await this.users.setBirthDate(userId, birthDate);
  }

  async mine(userId: string): Promise<MyProfile> {
    const [[profile], birthDate] = await Promise.all([
      this.db.select().from(userProfiles).where(eq(userProfiles.userId, userId)),
      this.users.birthDate(userId),
    ]);
    if (!profile || birthDate === null) throw new AppError('NOT_FOUND', 'No profile yet');
    return { ...profile, age: ageOn(birthDate, todayInIndia()) };
  }

  /** Creates or replaces the profile. */
  async save(userId: string, input: ProfileInput): Promise<MyProfile> {
    await this.consents.require(userId, 'core_service');
    if ((await this.users.birthDate(userId)) === null) {
      throw new AppError('CONFLICT', 'Enter your date of birth first');
    }
    await this.db
      .insert(userProfiles)
      .values({ userId, ...input })
      .onConflictDoUpdate({
        target: userProfiles.userId,
        set: { ...input, updatedAt: sql`now()` },
      });
    await this.status.refresh(userId);
    return this.mine(userId);
  }
}
