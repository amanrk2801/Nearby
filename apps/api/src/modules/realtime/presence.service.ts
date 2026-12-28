import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';

/** A socket counts for this long after the last sign of life, in case its server crashed. */
export const PRESENCE_SECONDS = 90;
const key = (userId: string) => `online:${userId}`;

/** Who has the app open. Kept only in Redis, and only for as long as it is true. */
@Injectable()
export class PresenceService {
  private readonly logger = new Logger(PresenceService.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Call on connecting and regularly after that. */
  async enter(userId: string, socketId: string): Promise<void> {
    await this.redis
      .multi()
      .zremrangebyscore(key(userId), 0, Date.now())
      .zadd(key(userId), Date.now() + PRESENCE_SECONDS * 1000, socketId)
      .expire(key(userId), PRESENCE_SECONDS)
      .exec();
  }

  async leave(userId: string, socketId: string): Promise<void> {
    await this.redis.zrem(key(userId), socketId);
  }

  /** The people among these who are online. Nobody, when Redis cannot say. */
  async online(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    try {
      const pipeline = this.redis.pipeline();
      for (const id of userIds) pipeline.zcount(key(id), Date.now(), '+inf');
      const counts = (await pipeline.exec()) ?? [];
      return new Set(userIds.filter((_, i) => Number(counts[i]?.[1] ?? 0) > 0));
    } catch (error) {
      this.logger.warn({ err: error }, 'Presence is unavailable');
      return new Set();
    }
  }
}
