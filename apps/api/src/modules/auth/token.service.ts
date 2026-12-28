import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Tokens } from '@nearby/contracts';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { authSessions, users } from '../../database/schema/index.js';
import { deriveKey } from './keys.js';

const ACCESS_SECONDS = 600;
const REFRESH_DAYS = 60;
/** How long the previous refresh token may be repeated by an app that lost the response. */
const RETRY_SECONDS = 60;
const ISSUER = 'nearby';

const claimsSchema = z.object({ sub: z.uuid(), sid: z.uuid() });
const refreshTokenSchema = z
  .string()
  .regex(/^[0-9a-f-]{36}\.[\w-]{43}$/)
  .transform((token) => ({ sessionId: token.slice(0, 36), secret: token.slice(37) }))
  .pipe(z.object({ sessionId: z.uuid(), secret: z.string() }));

const sha256 = (value: string) => createHash('sha256').update(value).digest();
const same = (a: Buffer, b: Buffer | null) =>
  b !== null && a.length === b.length && timingSafeEqual(a, b);
const refreshExpiry = () => new Date(Date.now() + REFRESH_DAYS * 86_400_000);
const signInAgain = () => new AppError('UNAUTHENTICATED', 'Sign in to continue');

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly accessKey: Buffer;
  private readonly refreshKey: Buffer;

  constructor(
    @Inject(ENV) env: Env,
    @Inject(DB) private readonly db: Database,
  ) {
    this.accessKey = deriveKey(env.AUTH_SECRET, 'access-token');
    this.refreshKey = deriveKey(env.AUTH_SECRET, 'refresh-token');
  }

  async startSession(userId: string, deviceLabel?: string): Promise<Tokens> {
    const secret = randomBytes(32).toString('base64url');
    const [session] = await this.db
      .insert(authSessions)
      .values({ userId, deviceLabel, refreshHash: sha256(secret), expiresAt: refreshExpiry() })
      .returning({ id: authSessions.id });
    if (!session) throw new Error('Session was not created');
    return this.tokens(userId, session.id, secret);
  }

  /**
   * Exchanges a refresh token for a new pair. Each token's successor is derived from it, so an app
   * that lost the response can ask again and get the same answer. Any other reuse means two parties
   * hold the token, and the session ends for both.
   */
  async refresh(token: string): Promise<Tokens> {
    const parsed = refreshTokenSchema.safeParse(token);
    if (!parsed.success) throw signInAgain();
    const { sessionId, secret } = parsed.data;
    const presented = sha256(secret);
    const successor = createHmac('sha256', this.refreshKey).update(secret).digest('base64url');

    const userId = await this.db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.id, sessionId))
        .for('update');
      if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;

      const [user] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, session.userId));
      if (!user || user.status === 'banned' || user.status === 'deleted') return null;

      if (same(presented, session.refreshHash)) {
        await tx
          .update(authSessions)
          .set({
            refreshHash: sha256(successor),
            prevRefreshHash: presented,
            rotatedAt: sql`now()`,
            lastUsedAt: sql`now()`,
            expiresAt: refreshExpiry(),
          })
          .where(eq(authSessions.id, sessionId));
        return session.userId;
      }

      const isRetry =
        same(presented, session.prevRefreshHash) &&
        same(sha256(successor), session.refreshHash) &&
        session.rotatedAt !== null &&
        Date.now() - session.rotatedAt.getTime() < RETRY_SECONDS * 1000;
      if (isRetry) return session.userId;

      await tx
        .update(authSessions)
        .set({ revokedAt: sql`now()` })
        .where(eq(authSessions.id, sessionId));
      this.logger.warn({ sessionId }, 'Refresh token reused: session ended');
      return null;
    });

    if (!userId) throw signInAgain();
    return this.tokens(userId, sessionId, successor);
  }

  /** The user and session in a valid access token, or null. */
  async readAccessToken(token: string): Promise<{ userId: string; sessionId: string } | null> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, {
        issuer: ISSUER,
        algorithms: ['HS256'],
        requiredClaims: ['exp'],
      });
      const claims = claimsSchema.parse(payload);
      return { userId: claims.sub, sessionId: claims.sid };
    } catch {
      return null;
    }
  }

  async listSessions(userId: string) {
    return this.db
      .select({
        id: authSessions.id,
        deviceLabel: authSessions.deviceLabel,
        createdAt: authSessions.createdAt,
        lastUsedAt: authSessions.lastUsedAt,
      })
      .from(authSessions)
      .where(this.liveSessionsOf(userId))
      .orderBy(desc(authSessions.lastUsedAt));
  }

  /** Ends one of the user's own sessions. False if there is no such session. */
  async endSession(userId: string, sessionId: string): Promise<boolean> {
    const ended = await this.db
      .update(authSessions)
      .set({ revokedAt: sql`now()` })
      .where(and(this.liveSessionsOf(userId), eq(authSessions.id, sessionId)))
      .returning({ id: authSessions.id });
    return ended.length > 0;
  }

  private liveSessionsOf(userId: string) {
    return and(
      eq(authSessions.userId, userId),
      isNull(authSessions.revokedAt),
      gt(authSessions.expiresAt, sql`now()`),
    );
  }

  private async tokens(userId: string, sessionId: string, secret: string): Promise<Tokens> {
    const accessToken = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_SECONDS}s`)
      .sign(this.accessKey);
    return { accessToken, refreshToken: `${sessionId}.${secret}` };
  }
}
