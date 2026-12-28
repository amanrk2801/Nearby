import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { PushQueue } from './push-queue.js';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, PushQueue],
  exports: [NotificationsService, PushQueue],
})
export class NotificationsModule {}
