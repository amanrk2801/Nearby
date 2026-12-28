import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';

export const PHOTO_QUEUE = 'photos';
export type PhotoJob = { type: 'process'; photoId: string } | { type: 'sweep' };

/**
 * Tells the worker there is something to do. PostgreSQL holds the actual state and the worker also
 * looks there every minute, so a lost message only causes a delay.
 */
@Injectable()
export class PhotoQueue implements OnApplicationShutdown {
  private readonly logger = new Logger(PhotoQueue.name);
  private readonly queue: Queue<PhotoJob>;

  constructor(@Inject(REDIS) redis: Redis) {
    this.queue = new Queue<PhotoJob>(PHOTO_QUEUE, {
      connection: redis,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
    this.queue.on('error', (error) => {
      this.logger.error({ err: error }, 'Photo queue connection problem');
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }

  async process(photoId: string): Promise<void> {
    // The same ID twice while waiting is one job.
    await this.add({ type: 'process', photoId }, `process-${photoId}`);
  }

  async sweepSoon(): Promise<void> {
    await this.add({ type: 'sweep' });
  }

  async sweepEvery(milliseconds: number): Promise<void> {
    await this.queue.upsertJobScheduler(
      'sweep',
      { every: milliseconds },
      { name: 'sweep', data: { type: 'sweep' } },
    );
  }

  private async add(job: PhotoJob, jobId?: string): Promise<void> {
    try {
      await this.queue.add(job.type, job, jobId ? { jobId } : {});
    } catch (error) {
      this.logger.warn({ err: error }, 'Could not notify the worker; the next sweep will catch up');
    }
  }
}
