import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { PhotoQueue } from './photo-queue.js';
import { PhotosController } from './photos.controller.js';
import { PhotosService } from './photos.service.js';

@Module({
  imports: [UsersModule],
  controllers: [PhotosController],
  providers: [PhotosService, PhotoQueue],
  exports: [PhotosService],
})
export class MediaModule {}
