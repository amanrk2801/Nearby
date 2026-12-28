import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  messageSchema,
  type MessagesQuery,
  messagesQuerySchema,
  messagesSchema,
  readRequestSchema,
  type SendMessage,
  sendMessageSchema,
} from '@nearby/contracts';
import { z } from 'zod';
import { ApiContract } from '../../common/http/contract.js';
import { type Auth, CurrentAuth } from '../auth/auth.guard.js';
import { ChatService } from './chat.service.js';

const conversationParams = z.object({ id: z.uuid() });
type ConversationParams = z.infer<typeof conversationParams>;

@ApiTags('chat')
@Controller('conversations/:id')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('messages')
  @ApiContract({
    summary: 'Messages: the latest, older ones, or those after a known one',
    access: 'active',
    params: conversationParams,
    query: messagesQuerySchema,
    response: messagesSchema,
  })
  messages(
    @CurrentAuth() auth: Auth,
    @Param() params: ConversationParams,
    @Query() query: MessagesQuery,
  ) {
    return this.chat.messages(auth.userId, params.id, query);
  }

  @Post('messages')
  @ApiContract({
    summary: 'Send a message. Safe to repeat with the same clientMessageId',
    access: 'active',
    params: conversationParams,
    body: sendMessageSchema,
    response: messageSchema,
  })
  send(@CurrentAuth() auth: Auth, @Param() params: ConversationParams, @Body() body: SendMessage) {
    return this.chat.send(auth.userId, params.id, body);
  }

  @Post('read')
  @ApiContract({
    summary: 'Mark as read up to a message',
    access: 'active',
    status: 204,
    params: conversationParams,
    body: readRequestSchema,
    response: null,
  })
  async read(
    @CurrentAuth() auth: Auth,
    @Param() params: ConversationParams,
    @Body() body: z.infer<typeof readRequestSchema>,
  ) {
    await this.chat.read(auth.userId, params.id, body.seq);
  }
}
