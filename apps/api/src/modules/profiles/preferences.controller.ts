import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  interestsInputSchema,
  interestsSchema,
  type Preferences,
  preferencesSchema,
} from '@nearby/contracts';
import type { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth, requireGoodStanding } from '../auth/auth.guard.js';
import { PreferencesService } from './preferences.service.js';

@ApiTags('me')
@Controller()
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get('interests')
  @ApiContract({
    summary: 'Interests to choose from',
    access: 'signed-in',
    response: interestsSchema,
  })
  async catalogue() {
    return { items: await this.preferences.catalogue() };
  }

  @Get('me/interests')
  @ApiContract({ summary: 'My interests', access: 'signed-in', response: interestsSchema })
  async interests(@CurrentAuth() auth: Auth) {
    return { items: await this.preferences.interestsOf(auth.userId) };
  }

  @Put('me/interests')
  @ApiContract({
    summary: 'Replace my interests',
    access: 'signed-in',
    body: interestsInputSchema,
    response: interestsSchema,
  })
  async setInterests(
    @CurrentAuth() auth: Auth,
    @Body() body: z.infer<typeof interestsInputSchema>,
  ) {
    requireGoodStanding(auth);
    return { items: await this.preferences.setInterests(auth.userId, body.ids) };
  }

  @Get('me/preferences')
  @ApiContract({
    summary: 'Who I want to meet',
    access: 'signed-in',
    response: preferencesSchema,
  })
  mine(@CurrentAuth() auth: Auth) {
    return this.preferences.mine(auth.userId);
  }

  @Put('me/preferences')
  @ApiContract({
    summary: 'Set who I want to meet',
    access: 'signed-in',
    body: preferencesSchema,
    response: preferencesSchema,
  })
  save(@CurrentAuth() auth: Auth, @Body() body: Preferences) {
    requireGoodStanding(auth);
    return this.preferences.save(auth.userId, body);
  }
}
