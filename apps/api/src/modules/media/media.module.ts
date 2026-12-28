import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UsersModule } from '../users/users.module.js';
import { PhotoQueue } from './photo-queue.js';
import { PhotoReviewService } from './photo-review.service.js';
import { PhotosController } from './photos.controller.js';
import { PhotosService } from './photos.service.js';

@Module({
  imports: [UsersModule, NotificationsModule],
  controllers: [PhotosController],
  providers: [PhotosService, PhotoQueue, PhotoReviewService],
  exports: [PhotosService, PhotoReviewService],
})
export class MediaModule {}
