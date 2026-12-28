import type { Server as HttpServer } from 'node:http';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { REALTIME_PATH, typingSchema } from '@nearby/contracts';
import { Redis } from 'ioredis';
import { type DefaultEventsMap, Server, type Socket } from 'socket.io';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { TokenService } from '../auth/token.service.js';
import { ChatService } from '../chat/chat.service.js';
import { MatchesService } from '../matches/matches.service.js';
import { PresenceService } from './presence.service.js';
import { REALTIME_CHANNEL, type RealtimeNote, RealtimePublisher } from './realtime.publisher.js';

interface SocketData {
  userId: string;
  sessionId: string;
  expiresAt: number;
  typedAt: number;
}
type Client = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

const CHECK_EVERY_MS = 30_000;
/** A phone that loses its connection for a moment does not go offline for others. */
const OFFLINE_AFTER_MS = 10_000;
const CONNECTIONS_PER_MINUTE = 60;
const room = (userId: string) => `user:${userId}`;

/**
 * The sockets of the phones connected to this instance. They carry events to phones, and from
 * them only "typing". WebSocket only, so a load balancer needs no sticky sessions.
 */
@Injectable()
export class RealtimeServer implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RealtimeServer.name);
  private io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData> | undefined;
  private subscriber: Redis | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly http: HttpAdapterHost,
    private readonly tokens: TokenService,
    private readonly limiter: RateLimiter,
    private readonly presence: PresenceService,
    private readonly publisher: RealtimePublisher,
    private readonly matches: MatchesService,
    private readonly chat: ChatService,
  ) {}

  onApplicationBootstrap(): void {
    this.io = new Server(this.http.httpAdapter.getHttpServer() as HttpServer, {
      path: REALTIME_PATH,
      transports: ['websocket'],
      serveClient: false,
      maxHttpBufferSize: 2_000,
    });
    this.io.use((socket, next) => {
      this.admit(socket).then(
        () => {
          next();
        },
        (error: unknown) => {
          if (!(error instanceof AppError)) this.logger.error({ err: error }, 'Socket refused');
          next(new Error(error instanceof AppError ? error.code : 'UNAVAILABLE'));
        },
      );
    });
    this.io.on('connection', (socket) => {
      this.welcome(socket);
    });

    // Listening on a connection makes it useless for anything else.
    this.subscriber = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.subscriber.on('error', (error: Error) => {
      this.logger.error(error.message);
    });
    this.subscriber.on('message', (_channel, text) => {
      this.deliver(JSON.parse(text) as RealtimeNote);
    });
    // Not awaited: the API starts without Redis too, and this happens as soon as it is there.
    this.subscriber.subscribe(REALTIME_CHANNEL).catch((error: unknown) => {
      this.logger.warn({ err: error }, 'Not listening for realtime events');
    });
    this.timer = setInterval(() => {
      this.attempt(this.check([...this.clients()]));
    }, CHECK_EVERY_MS);
  }

  beforeApplicationShutdown(): void {
    clearInterval(this.timer);
    this.subscriber?.disconnect();
    // Not io.close(): Nest closes the HTTP server itself.
    this.io?.disconnectSockets(true);
    this.io?.engine.close();
  }

  private async admit(socket: Client): Promise<void> {
    const token: unknown = socket.handshake.auth.token;
    const auth = typeof token === 'string' ? await this.tokens.authenticate(token) : null;
    if (!auth) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (auth.status !== 'active') throw new AppError('FORBIDDEN', 'Finish your account first');
    await this.limiter.consume([
      { key: `socket:${auth.userId}`, max: CONNECTIONS_PER_MINUTE, windowSeconds: 60 },
    ]);
    const { userId, sessionId, expiresAt } = auth;
    socket.data = { userId, sessionId, expiresAt: expiresAt.getTime(), typedAt: 0 };
    await socket.join(room(userId));
  }

  private welcome(socket: Client): void {
    const { userId, expiresAt } = socket.data;
    // The phone connects again with a new token, as it would for a request.
    const expiry = setTimeout(() => socket.disconnect(true), expiresAt - Date.now());
    socket.on('typing', (raw: unknown) => {
      this.attempt(this.typing(socket, raw));
    });
    socket.on('disconnect', () => {
      clearTimeout(expiry);
      this.attempt(this.presence.leave(userId, socket.id));
      setTimeout(() => {
        this.attempt(this.announceOffline(userId));
      }, OFFLINE_AFTER_MS).unref();
    });
    this.attempt(this.arrive(socket));
  }

  private async arrive(socket: Client): Promise<void> {
    const { userId } = socket.data;
    const before = await this.presence.online([userId]);
    await this.presence.enter(userId, socket.id);
    // It may have closed while this was being written.
    if (!socket.connected) await this.presence.leave(userId, socket.id);
    else if (!before.has(userId)) await this.announce(userId, true);
  }

  private async announceOffline(userId: string): Promise<void> {
    // During a shutdown the other instances say so, if the phone does not come back.
    if (this.subscriber?.status !== 'ready') return;
    if (!(await this.presence.online([userId])).has(userId)) await this.announce(userId, false);
  }

  private async announce(userId: string, online: boolean): Promise<void> {
    const people = await this.matches.whoSeesPresence(userId);
    await this.publisher.publish(people, 'presence', { userId, online });
  }

  private async typing(socket: Client, raw: unknown): Promise<void> {
    const { data, success } = typingSchema.safeParse(raw);
    if (!success || Date.now() - socket.data.typedAt < 1_000) return;
    socket.data.typedAt = Date.now();
    const conversation = await this.chat.find(socket.data.userId, data.conversationId);
    if (conversation) await this.publisher.publish([conversation.otherId], 'typing', data);
  }

  private deliver(note: RealtimeNote): void {
    if ('recheck' in note) {
      this.attempt(
        this.check([...this.clients()].filter(({ data }) => data.userId === note.recheck)),
      );
      return;
    }
    this.io?.to(note.to.map(room)).emit(note.event, note.payload);
  }

  /** Closes sockets of sessions that ended and accounts that are no longer active. */
  private async check(sockets: Client[]): Promise<void> {
    if (sockets.length === 0) return;
    const live = await this.tokens.activeSessions([
      ...new Set(sockets.map((socket) => socket.data.sessionId)),
    ]);
    await Promise.all(
      sockets.map(async (socket) => {
        if (!live.has(socket.data.sessionId)) socket.disconnect(true);
        else await this.presence.enter(socket.data.userId, socket.id);
      }),
    );
  }

  private clients(): Iterable<Client> {
    return this.io?.sockets.sockets.values() ?? [];
  }

  private attempt(work: Promise<void>): void {
    work.catch((error: unknown) => {
      this.logger.error({ err: error }, 'Realtime problem');
    });
  }
}
