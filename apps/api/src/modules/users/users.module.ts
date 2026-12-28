import { Module } from '@nestjs/common';
import { AccountStatusService } from './account-status.service.js';
import { ConsentsController } from './consents.controller.js';
import { ConsentsService } from './consents.service.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [ConsentsController],
  providers: [UsersService, ConsentsService, AccountStatusService],
  exports: [UsersService, ConsentsService, AccountStatusService],
})
export class UsersModule {}
