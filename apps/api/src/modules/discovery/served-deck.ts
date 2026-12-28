import { Inject, Injectable } from '@nestjs/common';
import type { Intent } from '@nearby/contracts';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';

const KEPT_SECONDS = 4 * 3_600;

/**
 * Whose cards someone has been shown, and what the two have in common. Only these people can be
 * liked, passed or looked up, so knowing an account ID is not enough.
 */
@Injectable()
export class ServedDeck {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async add(viewerId: string, cards: { id: string; sharedIntents: Intent[] }[]): Promise<void> {
    if (cards.length === 0) return;
    const key = this.key(viewerId);
    await this.redis
      .multi()
      .hset(key, Object.fromEntries(cards.map((c) => [c.id, c.sharedIntents.join(',')])))
      .expire(key, KEPT_SECONDS)
      .exec();
  }

  /** The intents they share, or null when this person was not served. */
  async find(viewerId: string, personId: string): Promise<Intent[] | null> {
    const intents = await this.redis.hget(this.key(viewerId), personId);
    return intents === null ? null : (intents.split(',') as Intent[]);
  }

  async clear(viewerId: string): Promise<void> {
    await this.redis.del(this.key(viewerId));
  }

  private key(viewerId: string): string {
    return `served:${viewerId}`;
  }
}
