import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  birthDateRequestSchema,
  type Me,
  meSchema,
  myProfileSchema,
  type ProfileInput,
  profileInputSchema,
} from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth, requireGoodStanding } from '../auth/auth.guard.js';
import { DeletionService } from '../deletion/deletion.service.js';
import { ProfilesService } from './profiles.service.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly deletion: DeletionService,
  ) {}

  @Get()
  @ApiContract({
    summary: 'My account, and what is left to complete',
    access: 'signed-in',
    response: meSchema,
  })
  async get(@CurrentAuth() auth: Auth): Promise<Me> {
    const [onboarding, deletionAt] = await Promise.all([
      this.profiles.onboarding(auth.userId),
      this.deletion.scheduledFor(auth.userId),
    ]);
    return {
      id: auth.userId,
      status: auth.status,
      onboarding,
      deletionAt: deletionAt?.toISOString() ?? null,
    };
  }

  @Post('birth-date')
  @ApiContract({
    summary: 'Set my date of birth. Only possible once',
    access: 'signed-in',
    status: 204,
    body: birthDateRequestSchema,
    response: null,
  })
  async setBirthDate(
    @CurrentAuth() auth: Auth,
    @Body() body: z.infer<typeof birthDateRequestSchema>,
  ) {
    await this.profiles.setBirthDate(auth.userId, body.birthDate);
  }

  @Get('profile')
  @ApiContract({ summary: 'My profile', access: 'signed-in', response: myProfileSchema })
  profile(@CurrentAuth() auth: Auth) {
    return this.profiles.mine(auth.userId);
  }

  @Put('profile')
  @ApiContract({
    summary: 'Create or replace my profile',
    access: 'signed-in',
    body: profileInputSchema,
    response: myProfileSchema,
  })
  save(@CurrentAuth() auth: Auth, @Body() body: ProfileInput) {
    requireGoodStanding(auth);
    return this.profiles.save(auth.userId, body);
  }
}
