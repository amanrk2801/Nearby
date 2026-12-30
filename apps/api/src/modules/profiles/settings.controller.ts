import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type Settings, settingsChangeSchema, settingsSchema } from '@nearby/contracts';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { PreferencesService } from './preferences.service.js';

@ApiTags('me')
@Controller('me/settings')
export class SettingsController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get()
  @ApiContract({
    summary: 'My privacy and notification settings',
    access: 'signed-in',
    response: settingsSchema,
  })
  get(@CurrentAuth() auth: Auth) {
    return this.preferences.settings(auth.userId);
  }

  @Patch()
  @ApiContract({
    summary: 'Change some of them',
    access: 'signed-in',
    body: settingsChangeSchema,
    response: settingsSchema,
  })
  change(@CurrentAuth() auth: Auth, @Body() body: Partial<Settings>) {
    return this.preferences.changeSettings(auth.userId, body);
  }
}
