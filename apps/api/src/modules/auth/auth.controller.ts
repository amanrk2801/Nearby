import { Body, Controller, Delete, Get, Ip, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  authSessionsSchema,
  otpRequestSchema,
  otpVerifySchema,
  refreshSchema,
  signInCodeSchema,
  tokensSchema,
} from '@nearby/contracts';
import { z } from 'zod';
import { AppError } from '../../common/http/app-error.js';
import { ApiContract } from '../../common/http/contract.js';
import { UsersService } from '../users/users.service.js';
import { type Auth, CurrentAuth } from './auth.guard.js';
import { OtpService } from './otp.service.js';
import { TokenService } from './token.service.js';

const sessionParams = z.object({ id: z.uuid() });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
  ) {}

  @Post('otp/request')
  @ApiContract({
    summary: 'Send a sign-in code',
    access: 'public',
    status: 202,
    body: otpRequestSchema,
    response: signInCodeSchema,
  })
  async requestCode(@Body() body: z.infer<typeof otpRequestSchema>, @Ip() ip: string) {
    return this.otp.requestSignIn(body.phone, ip, await this.users.isKnown(body.phone));
  }

  @Post('otp/verify')
  @ApiContract({
    summary: 'Sign in with a code. Creates the account on first use',
    access: 'public',
    body: otpVerifySchema,
    response: tokensSchema,
  })
  async verifyCode(@Body() body: z.infer<typeof otpVerifySchema>, @Ip() ip: string) {
    await this.otp.verifySignIn(body.phone, body.code, ip, body.challengeId);
    const user = await this.users.findOrCreate(body.phone);
    // Only the owner of the number gets this far, so this does not reveal accounts to others.
    if (user.status === 'banned') {
      throw new AppError('ACCOUNT_BANNED', 'This account has been closed for breaking our rules');
    }
    return this.tokens.startSession(user.id, body.deviceLabel);
  }

  @Post('refresh')
  @ApiContract({
    summary: 'Exchange a refresh token for a new pair',
    access: 'public',
    body: refreshSchema,
    response: tokensSchema,
  })
  refresh(@Body() body: z.infer<typeof refreshSchema>) {
    return this.tokens.refresh(body.refreshToken);
  }

  @Post('logout')
  @ApiContract({ summary: 'Sign out', access: 'signed-in', status: 204, response: null })
  async logout(@CurrentAuth() auth: Auth) {
    await this.tokens.endSession(auth.userId, auth.sessionId);
  }

  @Get('sessions')
  @ApiContract({
    summary: 'Devices signed in to my account',
    access: 'signed-in',
    response: authSessionsSchema,
  })
  async sessions(@CurrentAuth() auth: Auth) {
    const sessions = await this.tokens.listSessions(auth.userId);
    return {
      items: sessions.map((session) => ({
        ...session,
        createdAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        current: session.id === auth.sessionId,
      })),
    };
  }

  @Delete('sessions/:id')
  @ApiContract({
    summary: 'Sign out another device',
    access: 'signed-in',
    status: 204,
    params: sessionParams,
    response: null,
  })
  async endSession(@CurrentAuth() auth: Auth, @Param() params: z.infer<typeof sessionParams>) {
    if (!(await this.tokens.endSession(auth.userId, params.id))) {
      throw new AppError('NOT_FOUND', 'Not found');
    }
  }
}
