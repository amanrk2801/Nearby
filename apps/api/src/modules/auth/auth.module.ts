import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { DevelopmentOtpSender, OtpSender } from './otp-sender.js';
import { OtpService } from './otp.service.js';
import { RateLimiter } from './rate-limiter.js';
import { TokenService } from './token.service.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [
    OtpService,
    RateLimiter,
    TokenService,
    { provide: OtpSender, useClass: DevelopmentOtpSender },
  ],
  exports: [TokenService],
})
export class AuthModule {}
