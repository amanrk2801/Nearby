import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { MeController } from './me.controller.js';
import { ProfilesService } from './profiles.service.js';

@Module({
  imports: [UsersModule],
  controllers: [MeController],
  providers: [ProfilesService],
})
export class ProfilesModule {}
