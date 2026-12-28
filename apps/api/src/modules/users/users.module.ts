import { Module } from '@nestjs/common';
import { ConsentsController } from './consents.controller.js';
import { ConsentsService } from './consents.service.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [ConsentsController],
  providers: [UsersService, ConsentsService],
  exports: [UsersService, ConsentsService],
})
export class UsersModule {}
