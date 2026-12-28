import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LocationModule } from '../location/location.module.js';
import { MatchesModule } from '../matches/matches.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RealtimeServer } from '../realtime/realtime.server.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { MessageChecks } from './message-checks.js';

@Module({
  imports: [AuthModule, LocationModule, MatchesModule, NotificationsModule],
  controllers: [ChatController],
  providers: [ChatService, MessageChecks, RealtimeServer],
})
export class ChatModule {}
