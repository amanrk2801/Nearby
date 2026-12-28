import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserStatus } from '@nearby/contracts';
import type { Request } from 'express';
import { AppError } from '../../common/http/app-error.js';
import { CONTRACT, type Contract } from '../../common/http/contract.js';
import { type Staff, StaffAuthService } from './staff-auth.service.js';
import { TokenService } from './token.service.js';

export interface Auth {
  userId: string;
  sessionId: string;
  status: UserStatus;
}
type AuthedRequest = Request & { auth?: Auth; staff?: Staff };

/** Applies the access level in @ApiContract to every request. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly staff: StaffAuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const contract = this.reflector.get<Contract | undefined>(CONTRACT, context.getHandler());
    if (!contract) throw new Error(`${context.getHandler().name} has no @ApiContract`);
    if (contract.access === 'public') return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = bearer(request.headers.authorization);
    if (contract.access === 'staff') {
      const staff = token === null ? null : await this.staff.authenticate(token);
      if (!staff) throw new AppError('UNAUTHENTICATED', 'Sign in as staff to continue');
      request.staff = staff;
      return true;
    }
    const auth = token === null ? null : await this.tokens.authenticate(token);
    if (!auth) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (contract.access === 'active' && auth.status !== 'active') {
      throw new AppError('FORBIDDEN', 'Your account cannot do this yet');
    }
    request.auth = auth;
    return true;
  }
}

const bearer = (header: string | undefined) =>
  header?.startsWith('Bearer ') ? header.slice(7) : null;

/** The signed-in user. Only for endpoints whose access is not public. */
export const CurrentAuth = createParamDecorator((_: unknown, context: ExecutionContext): Auth => {
  const { auth } = context.switchToHttp().getRequest<AuthedRequest>();
  if (!auth) throw new Error('CurrentAuth used on a public endpoint');
  return auth;
});

/** The staff member. Only for endpoints whose access is `staff`. */
export const CurrentStaff = createParamDecorator((_: unknown, context: ExecutionContext): Staff => {
  const { staff } = context.switchToHttp().getRequest<AuthedRequest>();
  if (!staff) throw new Error('CurrentStaff used outside a staff endpoint');
  return staff;
});

/** Suspended accounts can read and remove their data, but not change what others would see. */
export function requireGoodStanding(auth: Auth): void {
  if (auth.status === 'suspended') {
    throw new AppError('FORBIDDEN', 'Your account is suspended, so you cannot change this');
  }
}
