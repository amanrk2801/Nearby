import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserStatus } from '@nearby/contracts';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { AppError } from '../../common/http/app-error.js';
import { CONTRACT, type Contract } from '../../common/http/contract.js';
import { DB, type Database } from '../../database/database.module.js';
import { authSessions, users } from '../../database/schema/index.js';
import { TokenService } from './token.service.js';

export interface Auth {
  userId: string;
  sessionId: string;
  status: UserStatus;
}
type AuthedRequest = Request & { auth?: Auth };

/**
 * Applies the access level in @ApiContract to every request. The session and account are read from
 * the database each time, so signing out, suspension and bans take effect on the next request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    @Inject(DB) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const contract = this.reflector.get<Contract | undefined>(CONTRACT, context.getHandler());
    if (!contract) throw new Error(`${context.getHandler().name} has no @ApiContract`);
    if (contract.access === 'public') return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const auth = await this.authenticate(request.headers.authorization);
    if (!auth) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (contract.access === 'active' && auth.status !== 'active') {
      throw new AppError('FORBIDDEN', 'Your account cannot do this yet');
    }
    request.auth = auth;
    return true;
  }

  private async authenticate(header: string | undefined): Promise<Auth | null> {
    if (!header?.startsWith('Bearer ')) return null;
    const claims = await this.tokens.readAccessToken(header.slice(7));
    if (!claims) return null;
    const [row] = await this.db
      .select({ status: users.status })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(
        and(
          eq(authSessions.id, claims.sessionId),
          eq(authSessions.userId, claims.userId),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, sql`now()`),
        ),
      );
    if (!row || row.status === 'banned' || row.status === 'deleted') return null;
    return { ...claims, status: row.status };
  }
}

/** The signed-in user. Only for endpoints whose access is not public. */
export const CurrentAuth = createParamDecorator((_: unknown, context: ExecutionContext): Auth => {
  const { auth } = context.switchToHttp().getRequest<AuthedRequest>();
  if (!auth) throw new Error('CurrentAuth used on a public endpoint');
  return auth;
});

/** Suspended accounts can read and remove their data, but not change what others would see. */
export function requireGoodStanding(auth: Auth): void {
  if (auth.status === 'suspended') {
    throw new AppError('FORBIDDEN', 'Your account is suspended, so you cannot change this');
  }
}
