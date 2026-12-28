import { Inject, Injectable, Logger } from '@nestjs/common';
import type { RealtimeEvent, RealtimePayload } from '@nearby/contracts';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';

export const REALTIME_CHANNEL = 'realtime';
export type RealtimeNote =
  | { to: string[]; event: RealtimeEvent; payload: unknown }
  /** Look again at whether this person's sockets may stay open. */
  | { recheck: string };

/**
 * Sends events to phones, whichever API instance they are connected to, and also from the worker.
 * Call it after the change is saved. An event that gets lost only means the phone finds out the
 * next time it asks, so failures are logged and never undo the change.
 */
@Injectable()
export class RealtimePublisher {
  private readonly logger = new Logger(RealtimePublisher.name);

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async publish<E extends RealtimeEvent>(
    to: string[],
    event: E,
    payload: RealtimePayload<E>,
  ): Promise<void> {
    if (to.length > 0) await this.send({ to, event, payload });
  }

  async recheck(userId: string): Promise<void> {
    await this.send({ recheck: userId });
  }

  private async send(note: RealtimeNote): Promise<void> {
    try {
      await this.redis.publish(REALTIME_CHANNEL, JSON.stringify(note));
    } catch (error) {
      this.logger.warn({ err: error }, 'A realtime event was not sent');
    }
  }
}
