import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Worker } from 'bullmq';
import { type SQL, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { PresenceService } from '../realtime/presence.service.js';
import { PUSH_QUEUE, type PushJob, type PushKind } from './push-queue.js';
import { PushSender } from './push-sender.js';

const TEXT: Record<PushKind, string> = {
  message: 'New message',
  match: 'You have a new match',
  nearby_ending: 'Nearby switches off in a few minutes',
  photo_rejected: 'One of your photos can’t be shown',
  verified: 'Your photo is verified',
  warning: 'A message from our team',
  report_handled: 'We looked at something you reported',
};
/** The setting that switches each kind off. */
const WANTED: Record<PushKind, SQL> = {
  message: sql`p.notify_messages`,
  match: sql`p.notify_matches`,
  nearby_ending: sql`p.notify_session_expiry`,
  photo_rejected: sql`true`,
  verified: sql`true`,
  warning: sql`true`,
  report_handled: sql`true`,
};

/** Decides at the last moment whether a push is still wanted, and sends it. Worker only. */
@Injectable()
export class PushWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PushWorker.name);
  private worker: Worker<PushJob> | undefined;
  private connection: Redis | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
    private readonly presence: PresenceService,
    private readonly sender: PushSender,
  ) {}

  onApplicationBootstrap(): void {
    // A worker waits on Redis for long periods, so it needs a connection without time limits.
    this.connection = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.connection.on('error', (error: Error) => {
      this.logger.error(error.message);
    });
    this.worker = new Worker<PushJob>(PUSH_QUEUE, ({ data }) => this.handle(data), {
      connection: this.connection,
      concurrency: 10,
    });
    this.worker.on('error', (error) => {
      this.logger.error({ err: error }, 'Worker problem');
    });
    this.worker.on('failed', (job, error) => {
      this.logger.error({ err: error, job: job?.name, attempt: job?.attemptsMade }, 'Push failed');
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    this.connection?.disconnect();
  }

  async handle(job: PushJob): Promise<void> {
    // With the app open, the socket has already shown it.
    if ((await this.presence.online([job.userId])).has(job.userId)) return;
    for (const { token, platform } of await this.devices(job)) {
      const inUse = await this.sender.send({
        token,
        platform,
        text: TEXT[job.kind],
        data: { kind: job.kind, ...(job.matchId && { matchId: job.matchId }) },
      });
      if (!inUse) await this.db.execute(sql`DELETE FROM push_tokens WHERE fcm_token = ${token}`);
    }
  }

  /** Where to send it: nowhere if it was read, switched off, or the match ended meanwhile. */
  private async devices(job: PushJob) {
    const stillMatched = job.matchId
      ? sql`AND EXISTS (SELECT 1 FROM matches m WHERE m.id = ${job.matchId} AND m.ended_at IS NULL)`
      : sql``;
    const unread =
      job.matchId && job.seq !== undefined
        ? sql`AND EXISTS (SELECT 1 FROM conversations c
                          JOIN conversation_members cm ON cm.conversation_id = c.id
                          WHERE c.match_id = ${job.matchId} AND cm.user_id = ${job.userId}
                            AND cm.last_read_seq < ${job.seq})`
        : sql``;
    const { rows } = await this.db.execute<{ token: string; platform: 'ios' | 'android' }>(sql`
      SELECT t.fcm_token AS token, t.platform FROM push_tokens t
      JOIN auth_sessions s ON s.id = t.auth_session_id
        AND s.revoked_at IS NULL AND s.expires_at > now()
      JOIN users u ON u.id = t.user_id AND u.status IN ('active', 'onboarding')
      LEFT JOIN user_preferences p ON p.user_id = t.user_id
      WHERE t.user_id = ${job.userId} AND coalesce(${WANTED[job.kind]}, true)
      ${stillMatched} ${unread}`);
    return rows;
  }
}
