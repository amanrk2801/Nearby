import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { notificationsSchema, type PushToken, pushTokenSchema } from '@nearby/contracts';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('notifications')
@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @ApiContract({
    summary: 'What happened lately',
    access: 'signed-in',
    response: notificationsSchema,
  })
  list(@CurrentAuth() auth: Auth) {
    return this.notifications.list(auth.userId);
  }

  @Post('notifications/read')
  @ApiContract({
    summary: 'Mark them all as read',
    access: 'signed-in',
    status: 204,
    response: null,
  })
  async read(@CurrentAuth() auth: Auth) {
    await this.notifications.markRead(auth.userId);
  }

  @Put('push-token')
  @ApiContract({
    summary: 'Where to send push messages for this device',
    access: 'signed-in',
    status: 204,
    body: pushTokenSchema,
    response: null,
  })
  async register(@CurrentAuth() auth: Auth, @Body() body: PushToken) {
    await this.notifications.register(auth.userId, auth.sessionId, body);
  }
}
