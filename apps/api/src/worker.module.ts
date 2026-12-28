import { type DynamicModule, Module } from '@nestjs/common';
import type { DestinationStream } from 'pino';
import { loggingModule } from './common/logging/logging.module.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { Housekeeping } from './maintenance/housekeeping.js';
import { MaintenanceWorker } from './maintenance/maintenance-worker.js';
import { AccountEraser } from './modules/deletion/account-eraser.js';
import { PhotoProcessor } from './modules/media/photo-processor.js';
import { PhotoQueue } from './modules/media/photo-queue.js';
import { PhotoWorker } from './modules/media/photo-worker.js';
import { RiskService } from './modules/location/risk.service.js';
import { PushQueue } from './modules/notifications/push-queue.js';
import {
  DevelopmentPushSender,
  NoPushSender,
  PushSender,
} from './modules/notifications/push-sender.js';
import { PushWorker } from './modules/notifications/push-worker.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { AccountStatusService } from './modules/users/account-status.service.js';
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
        RealtimeModule,
      ],
      providers: [
        AccountStatusService,
        RiskService,
        PhotoQueue,
        PhotoProcessor,
        PhotoWorker,
        PushQueue,
        PushWorker,
        {
          provide: PushSender,
          useClass: env.PUSH_SENDER === 'development' ? DevelopmentPushSender : NoPushSender,
        },
        AccountEraser,
        Housekeeping,
        MaintenanceWorker,
      ],
    };
  }
}
