import { Body, Controller, Delete, Ip, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { deletionRequestSchema, deletionSchema, otpRequestedSchema } from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { OtpService } from '../auth/otp.service.js';
import { UsersService } from '../users/users.service.js';
import { DeletionService } from './deletion.service.js';

@ApiTags('me')
@Controller('me/deletion')
export class DeletionController {
  constructor(
    private readonly deletion: DeletionService,
    private readonly otp: OtpService,
    private readonly users: UsersService,
  ) {}

  @Post('code')
  @ApiContract({
    summary: 'Send a code to my own number, to confirm deleting my account',
    access: 'signed-in',
    status: 202,
    response: otpRequestedSchema,
  })
  async sendCode(@CurrentAuth() auth: Auth, @Ip() ip: string) {
    return this.otp.request(await this.users.phone(auth.userId), ip, 'delete-account');
  }

  @Post()
  @ApiContract({
    summary: 'Delete my account after a grace period. Hides it and signs out at once',
    access: 'signed-in',
    status: 202,
    body: deletionRequestSchema,
    response: deletionSchema,
  })
  async request(
    @CurrentAuth() auth: Auth,
    @Body() body: z.infer<typeof deletionRequestSchema>,
    @Ip() ip: string,
  ) {
    const phone = await this.users.phone(auth.userId);
    await this.otp.verify(phone, body.code, ip, 'delete-account');
    return { deletionAt: (await this.deletion.request(auth.userId)).toISOString() };
  }

  @Delete()
  @ApiContract({
    summary: 'Keep my account after all',
    access: 'signed-in',
    status: 204,
    response: null,
  })
  async cancel(@CurrentAuth() auth: Auth) {
    await this.deletion.cancel(auth.userId);
  }
}
