import { Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { verificationSchema, verificationStartSchema } from '@nearby/contracts';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { VerificationService } from './verification.service.js';

@ApiTags('me')
@Controller('me/verification')
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  @ApiContract({
    summary: 'My verified badge, asking the provider if a check is running',
    access: 'active',
    response: verificationSchema,
  })
  get(@CurrentAuth() auth: Auth) {
    return this.verification.state(auth.userId);
  }

  @Post()
  @ApiContract({
    summary: 'Start a selfie check',
    access: 'active',
    status: 201,
    response: verificationStartSchema,
  })
  start(@CurrentAuth() auth: Auth) {
    return this.verification.start(auth.userId);
  }
}
