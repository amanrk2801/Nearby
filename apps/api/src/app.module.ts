import { type DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import type { DestinationStream } from 'pino';
import { ContractInterceptor } from './common/http/contract.interceptor.js';
import { ErrorFilter } from './common/http/error.filter.js';
import { loggingModule } from './common/logging/logging.module.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { DeletionModule } from './modules/deletion/deletion.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { MatchesModule } from './modules/matches/matches.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { ExportModule } from './modules/export/export.module.js';
import { ModerationModule } from './modules/moderation/moderation.module.js';
import { ProfilesModule } from './modules/profiles/profiles.module.js';
import { SafetyModule } from './modules/safety/safety.module.js';
import { SwipesModule } from './modules/swipes/swipes.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { VerificationModule } from './modules/verification/verification.module.js';
import { RedisModule } from './redis/redis.module.js';
import { StorageModule } from './storage/storage.module.js';

export interface AppOverrides {
  /** Receives log lines instead of stdout. */
  logStream?: DestinationStream;
  /** Extra modules, used by tests to add endpoints. */
  imports?: NonNullable<ModuleMetadata['imports']>;
}

@Module({})
export class AppModule {
  static forRoot(env: Env, overrides: AppOverrides = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        loggingModule(env, overrides.logStream),
        DatabaseModule,
        RedisModule,
        StorageModule,
        RealtimeModule,
        AuthModule,
        UsersModule,
        ProfilesModule,
        MediaModule,
        DeletionModule,
        DiscoveryModule,
        MatchesModule,
        SwipesModule,
        SafetyModule,
        ChatModule,
        NotificationsModule,
        ModerationModule,
        VerificationModule.forRoot(env),
        ExportModule,
        ...(overrides.imports ?? []),
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: ContractInterceptor },
      ],
    };
  }
}
