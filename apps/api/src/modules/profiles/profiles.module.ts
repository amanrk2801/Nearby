import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module.js';
import { DeletionModule } from '../deletion/deletion.module.js';
import { UsersModule } from '../users/users.module.js';
import { MeController } from './me.controller.js';
import { PeopleService } from './people.service.js';
import { PreferencesController } from './preferences.controller.js';
import { PreferencesService } from './preferences.service.js';
import { ProfilesService } from './profiles.service.js';
import { SettingsController } from './settings.controller.js';

@Module({
  imports: [UsersModule, MediaModule, DeletionModule],
  controllers: [MeController, PreferencesController, SettingsController],
  providers: [ProfilesService, PreferencesService, PeopleService],
  exports: [PeopleService],
})
export class ProfilesModule {}
