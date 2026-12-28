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
import { AppError } from '../../common/http/app-error.js';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { ProfilesService } from './profiles.service.js';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  @ApiContract({
    summary: 'My account, and what is left to complete',
    access: 'signed-in',
    response: meSchema,
  })
  async get(@CurrentAuth() auth: Auth): Promise<Me> {
    return {
      id: auth.userId,
      status: auth.status,
      onboarding: await this.profiles.onboarding(auth.userId),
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
    if (auth.status === 'suspended') {
      throw new AppError('FORBIDDEN', 'Your account is suspended, so your profile is locked');
    }
    return this.profiles.save(auth.userId, body);
  }
}
