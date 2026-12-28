import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { AccountEraser } from '../modules/deletion/account-eraser.js';
import { REDIS } from '../redis/redis.module.js';
import { Housekeeping } from './housekeeping.js';

const QUEUE = 'maintenance';
const EVERY_MS = 60_000;

/**
 * Runs the regular tasks once a minute, on one worker at a time however many there are. Tasks find
 * their work in PostgreSQL, so a missed run only means a delay.
 */
@Injectable()
export class MaintenanceWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MaintenanceWorker.name);
  private readonly tasks: Record<string, { run(): Promise<void> }>;
  private queue: Queue | undefined;
  private worker: Worker | undefined;
  private connection: Redis | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    accountEraser: AccountEraser,
    housekeeping: Housekeeping,
  ) {
    this.tasks = { accountEraser, housekeeping };
  }

  async onApplicationBootstrap(): Promise<void> {
    this.queue = new Queue(QUEUE, { connection: this.redis });
    // A worker waits on Redis for long periods, so it needs a connection without time limits.
    this.connection = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.worker = new Worker(QUEUE, () => this.runAll(), { connection: this.connection });
    const report = (error: Error) => {
      this.logger.error({ err: error }, 'Maintenance connection problem');
    };
    this.queue.on('error', report);
    this.connection.on('error', report);
    this.worker.on('error', report);
    await this.queue.upsertJobScheduler(
      'every-minute',
      { every: EVERY_MS },
      { name: 'run', opts: { removeOnComplete: true, removeOnFail: true } },
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    this.connection?.disconnect();
  }

  /** One failing task does not stop the others. */
  async runAll(): Promise<void> {
    for (const [name, task] of Object.entries(this.tasks)) {
      try {
        await task.run();
      } catch (error) {
        this.logger.error({ err: error, task: name }, 'Maintenance task failed');
      }
    }
  }
}
