import { type DynamicModule, Module } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { loggingModule } from './common/logging/logging.module.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { PhotoProcessor } from './modules/media/photo-processor.js';
import { PhotoQueue } from './modules/media/photo-queue.js';
import { PhotoWorker } from './modules/media/photo-worker.js';
import { RedisModule } from './redis/redis.module.js';
import { StorageModule } from './storage/storage.module.js';

/** Background work. Shares the API's code but serves no requests. */
@Module({})
export class WorkerModule {
  static forRoot(env: Env, logStream?: DestinationStream): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        ConfigModule.forRoot(env),
        loggingModule(env, logStream),
        DatabaseModule,
        RedisModule,
        StorageModule,
      ],
      providers: [PhotoQueue, PhotoProcessor, PhotoWorker],
    };
  }
}
