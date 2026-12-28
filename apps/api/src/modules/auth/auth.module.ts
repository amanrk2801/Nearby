import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { DevelopmentOtpSender, OtpSender } from './otp-sender.js';
import { OtpService } from './otp.service.js';
import { StaffAuthService } from './staff-auth.service.js';
import { TokenService } from './token.service.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [
    OtpService,
    TokenService,
    StaffAuthService,
    { provide: OtpSender, useClass: DevelopmentOtpSender },
  ],
  exports: [TokenService, OtpService, StaffAuthService],
})
export class AuthModule {}
