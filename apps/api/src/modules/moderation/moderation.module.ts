import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module.js';
import { MediaModule } from '../media/media.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UsersModule } from '../users/users.module.js';
import { AccountConsequences } from './account-consequences.js';
import { AdminController } from './admin.controller.js';
import { ModerationService } from './moderation.service.js';

@Module({
  imports: [UsersModule, MediaModule, MatchesModule, NotificationsModule],
  controllers: [AdminController],
  providers: [ModerationService, AccountConsequences],
})
export class ModerationModule {}
