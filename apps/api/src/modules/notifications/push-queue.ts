import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { NotificationType } from '@nearby/contracts';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';

export const PUSH_QUEUE = 'push';
export type PushKind = NotificationType | 'message' | 'nearby_ending';
/** Ids only. What to write, and whether to send at all, is decided when it is sent. */
export interface PushJob {
  userId: string;
  kind: PushKind;
  matchId?: string | null;
  seq?: number;
}

@Injectable()
export class PushQueue implements OnApplicationShutdown {
  private readonly logger = new Logger(PushQueue.name);
  private readonly queue: Queue<PushJob>;

  constructor(@Inject(REDIS) redis: Redis) {
    this.queue = new Queue<PushJob>(PUSH_QUEUE, {
      connection: redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
    this.queue.on('error', (error) => {
      this.logger.error({ err: error }, 'Push queue connection problem');
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }

  /** Never fails: what the push is about is already saved, and shows when the app is opened. */
  async add(job: PushJob): Promise<void> {
    try {
      await this.queue.add(job.kind, job);
    } catch (error) {
      this.logger.warn({ err: error }, 'A push was not queued');
    }
  }
}
