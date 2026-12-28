import { Inject, Injectable } from '@nestjs/common';
import { ageOn, type Person, todayInIndia } from '@nearby/contracts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import {
  interests,
  userInterests,
  userPhotos,
  userProfiles,
  users,
} from '../../database/schema/index.js';
import { StorageService } from '../../storage/storage.service.js';
import { photoKeys } from '../media/photo-keys.js';

/**
 * How one person appears to another. Callers decide first whether the viewer may see them: served
 * in a deck, or matched.
 */
@Injectable()
export class PeopleService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
  ) {}

  /** Three queries however many people there are. Accounts that are not active are left out. */
  async describe(viewerId: string, ids: string[]): Promise<Map<string, Person>> {
    if (ids.length === 0) return new Map();
    const [profiles, photos, likes] = await Promise.all([
      this.db
        .select({ profile: userProfiles, birthDate: users.birthDate })
        .from(userProfiles)
        .innerJoin(users, eq(users.id, userProfiles.userId))
        .where(and(inArray(userProfiles.userId, ids), eq(users.status, 'active'))),
      this.db
        .select({
          id: userPhotos.id,
          userId: userPhotos.userId,
          storageKey: userPhotos.storageKey,
        })
        .from(userPhotos)
        .where(and(inArray(userPhotos.userId, ids), eq(userPhotos.status, 'approved')))
        .orderBy(asc(userPhotos.position)),
      this.db
        .select({ userId: userInterests.userId, label: interests.label })
        .from(userInterests)
        .innerJoin(interests, eq(interests.id, userInterests.interestId))
        .where(inArray(userInterests.userId, [viewerId, ...ids]))
        .orderBy(asc(interests.label)),
    ]);
    const today = todayInIndia();
    const mine = new Set(likes.filter((l) => l.userId === viewerId).map((l) => l.label));
    const people = await Promise.all(
      profiles.map(async ({ profile, birthDate }): Promise<Person | null> => {
        if (!birthDate) return null;
        return {
          id: profile.userId,
          displayName: profile.displayName,
          age: ageOn(birthDate, today),
          bio: profile.bio,
          occupation: profile.showOccupation ? profile.occupation : null,
          verified: profile.verifiedAt !== null,
          photos: await Promise.all(
            photos
              .filter((photo) => photo.userId === profile.userId)
              .map(async (photo) => ({
                id: photo.id,
                url: await this.storage.viewLink('photos', photoKeys(photo.storageKey).large),
              })),
          ),
          sharedInterests: likes
            .filter((l) => l.userId === profile.userId && mine.has(l.label))
            .map((l) => l.label),
        };
      }),
    );
    return new Map(people.flatMap((person) => (person ? [[person.id, person]] : [])));
  }
}
