import { type DynamicModule, Module } from '@nestjs/common';
import type { Env } from '../../config/env.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UsersModule } from '../users/users.module.js';
import { DevelopmentSelfieVerifier, NoSelfieVerifier, SelfieVerifier } from './selfie-verifier.js';
import { VerificationController } from './verification.controller.js';
import { VerificationService } from './verification.service.js';

@Module({})
export class VerificationModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: VerificationModule,
      imports: [UsersModule, NotificationsModule],
      controllers: [VerificationController],
      providers: [
        VerificationService,
        {
          provide: SelfieVerifier,
          useClass:
            env.SELFIE_VERIFIER === 'development' ? DevelopmentSelfieVerifier : NoSelfieVerifier,
        },
      ],
    };
  }
}
