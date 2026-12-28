import { Global, Module } from '@nestjs/common';
import { PresenceService } from './presence.service.js';
import { RealtimePublisher } from './realtime.publisher.js';

/** For everything that has something to tell a phone. The sockets themselves: RealtimeServer. */
@Global()
@Module({
  providers: [RealtimePublisher, PresenceService],
  exports: [RealtimePublisher, PresenceService],
})
export class RealtimeModule {}
