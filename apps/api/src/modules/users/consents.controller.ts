import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  consentNoticeSchema,
  consentPurposeSchema,
  consentRequestSchema,
  consentsSchema,
} from '@nearby/contracts';
import { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { CONSENT_NOTICE } from './consent-notice.js';
import { ConsentsService } from './consents.service.js';

const purposeParams = z.object({ purpose: consentPurposeSchema });

@ApiTags('consent')
@Controller()
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  @Get('consent-notice')
  @ApiContract({
    summary: 'The current notice to read and accept',
    access: 'public',
    response: consentNoticeSchema,
  })
  notice() {
    return CONSENT_NOTICE;
  }

  @Get('me/consents')
  @ApiContract({ summary: 'What I agreed to', access: 'signed-in', response: consentsSchema })
  async list(@CurrentAuth() auth: Auth) {
    return { items: await this.consents.list(auth.userId) };
  }

  @Post('me/consents')
  @ApiContract({
    summary: 'Agree to the current notice',
    access: 'signed-in',
    status: 204,
    body: consentRequestSchema,
    response: null,
  })
  async grant(@CurrentAuth() auth: Auth, @Body() body: z.infer<typeof consentRequestSchema>) {
    await this.consents.grant(auth.userId, body.purpose, body.noticeVersion);
  }

  @Delete('me/consents/:purpose')
  @ApiContract({
    summary: 'Withdraw agreement',
    access: 'signed-in',
    status: 204,
    params: purposeParams,
    response: null,
  })
  async withdraw(@CurrentAuth() auth: Auth, @Param() params: z.infer<typeof purposeParams>) {
    await this.consents.withdraw(auth.userId, params.purpose);
  }
}
