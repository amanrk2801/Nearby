import { Body, Controller, Ip, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { exportRequestSchema, exportSchema, otpRequestedSchema } from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { OtpService } from '../auth/otp.service.js';
import { UsersService } from '../users/users.service.js';
import { ExportService } from './export.service.js';

@ApiTags('me')
@Controller('me/export')
export class ExportController {
  constructor(
    private readonly exports: ExportService,
    private readonly otp: OtpService,
    private readonly users: UsersService,
  ) {}

  @Post('code')
  @ApiContract({
    summary: 'Send a code to my own number, to confirm copying my data',
    access: 'signed-in',
    status: 202,
    response: otpRequestedSchema,
  })
  async sendCode(@CurrentAuth() auth: Auth, @Ip() ip: string) {
    return this.otp.request(await this.users.phone(auth.userId), ip, 'export-data');
  }

  @Post()
  @ApiContract({
    summary: 'Everything kept about me',
    access: 'signed-in',
    body: exportRequestSchema,
    response: exportSchema,
  })
  async make(
    @CurrentAuth() auth: Auth,
    @Body() body: z.infer<typeof exportRequestSchema>,
    @Ip() ip: string,
  ) {
    await this.otp.verify(await this.users.phone(auth.userId), body.code, ip, 'export-data');
    return this.exports.make(auth.userId);
  }
}
