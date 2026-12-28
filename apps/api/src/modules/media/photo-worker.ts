import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { PhotoProcessor } from './photo-processor.js';
import { PHOTO_QUEUE, type PhotoJob, PhotoQueue } from './photo-queue.js';

/** Runs photo jobs. Belongs to the worker process only. */
@Injectable()
export class PhotoWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PhotoWorker.name);
  private worker: Worker<PhotoJob> | undefined;
  private connection: Redis | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly processor: PhotoProcessor,
    private readonly queue: PhotoQueue,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // A worker waits on Redis for long periods, so it needs a connection without time limits.
    this.connection = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.connection.on('error', (error: Error) => {
      this.logger.error(error.message);
    });
    this.worker = new Worker<PhotoJob>(
      PHOTO_QUEUE,
      ({ data }) =>
        data.type === 'process' ? this.processor.process(data.photoId) : this.processor.sweep(),
      { connection: this.connection, concurrency: 2 },
    );
    this.worker.on('error', (error) => {
      this.logger.error({ err: error }, 'Worker problem');
    });
    this.worker.on('failed', (job, error) => {
      this.logger.error({ err: error, job: job?.name, attempt: job?.attemptsMade }, 'Job failed');
    });
    await this.queue.sweepEvery(60_000);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    this.connection?.disconnect();
  }
}
