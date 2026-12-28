import { Inject, Injectable } from '@nestjs/common';
import type { Intent, Match, Matches, MatchProfile, Person } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { lockPair, pair, type Transaction } from '../../database/pair-lock.js';
import { PresenceService } from '../realtime/presence.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { PeopleService } from '../profiles/people.service.js';
import { type MessageRow, toMessage } from './message-row.js';

const PAGE = 30;
export type EndReason = 'unmatched' | 'blocked' | 'account_closed' | 'moderation';

/** Where a page ended: the time as PostgreSQL wrote it, which is finer than a JavaScript date. */
const cursorSchema = z.tuple([z.string().regex(/^[\d\-: .+]{20,40}$/), z.uuid()]);

type Row = {
  id: string;
  conversation_id: string;
  created_at: string;
  sort_at: string;
  shared_intents: Intent[];
  other_id: string;
  shows_online: boolean;
  unread: number;
  message: MessageRow | null;
};

@Injectable()
export class MatchesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly people: PeopleService,
    private readonly presence: PresenceService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /** Live matches with people who are still here, latest activity first. */
  async list(userId: string, cursor?: string): Promise<Matches> {
    const after = cursor === undefined ? null : readCursor(cursor);
    const rows = await this.rows(
      userId,
      after
        ? sql`AND (coalesce(c.last_message_at, m.created_at), m.id)
                  < (${after[0]}::timestamptz, ${after[1]}::uuid)`
        : sql``,
    );
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      items: await this.present(userId, page),
      nextCursor: rows.length > PAGE && last ? writeCursor([last.sort_at, last.id]) : null,
    };
  }

  /** One live match of this user, or null. */
  async find(userId: string, matchId: string): Promise<Match | null> {
    const rows = await this.rows(userId, sql`AND m.id = ${matchId}`);
    return (await this.present(userId, rows))[0] ?? null;
  }

  async profile(userId: string, matchId: string): Promise<MatchProfile> {
    const [row] = await this.rows(userId, sql`AND m.id = ${matchId}`);
    const person = row && (await this.people.describe(userId, [row.other_id])).get(row.other_id);
    if (!person) throw notFound();
    return { ...person, sharedIntents: row.shared_intents };
  }

  /** Ends the match and closes the chat for both. */
  async unmatch(userId: string, matchId: string): Promise<void> {
    const [row] = await this.rows(userId, sql`AND m.id = ${matchId}`);
    if (!row) throw notFound();
    await this.db.transaction(async (tx) => {
      await lockPair(tx, userId, row.other_id);
      await this.end(tx, userId, row.other_id, 'unmatched', userId);
    });
    await this.realtime.publish([userId, row.other_id], 'match:ended', { matchId });
  }

  /** The people who may see whether this user is online: matches where both show it. */
  async whoSeesPresence(userId: string): Promise<string[]> {
    const { rows } = await this.db.execute<{ id: string }>(sql`
      SELECT op.user_id AS id FROM matches m
      JOIN user_preferences p ON p.user_id = ${userId} AND p.show_online_status
      JOIN user_preferences op ON op.show_online_status
        AND op.user_id = CASE WHEN m.user_a = ${userId} THEN m.user_b ELSE m.user_a END
      WHERE (m.user_a = ${userId} OR m.user_b = ${userId}) AND m.ended_at IS NULL`);
    return rows.map((row) => row.id);
  }

  /**
   * Creates the match with its conversation. Call only while holding the pair lock. Returns its id,
   * or null if there already was one.
   */
  async create(tx: Transaction, a: string, b: string, intents: Intent[]): Promise<string | null> {
    const [low, high] = pair(a, b);
    const { rows } = await tx.execute<{ id: string }>(sql`
      WITH m AS (
        INSERT INTO matches (user_a, user_b, shared_intents)
        VALUES (${low}, ${high}, ${`{${intents.join(',')}}`}::intent[])
        ON CONFLICT DO NOTHING RETURNING id
      ), c AS (INSERT INTO conversations (match_id) SELECT id FROM m RETURNING id),
      members AS (
        INSERT INTO conversation_members (conversation_id, user_id)
        SELECT c.id, member FROM c CROSS JOIN unnest(ARRAY[${low}, ${high}]::uuid[]) member
      )
      SELECT id FROM m`);
    return rows[0]?.id ?? null;
  }

  /** The live match between two people, if any. */
  async between(a: string, b: string): Promise<string | null> {
    const [low, high] = pair(a, b);
    const { rows } = await this.db.execute<{ id: string }>(sql`
      SELECT id FROM matches WHERE user_a = ${low} AND user_b = ${high} AND ended_at IS NULL`);
    return rows[0]?.id ?? null;
  }

  /** Call only while holding the pair lock. Returns the match that ended, if there was one. */
  async end(
    tx: Transaction,
    a: string,
    b: string,
    reason: EndReason,
    endedBy: string | null,
  ): Promise<string | null> {
    const [low, high] = pair(a, b);
    const { rows } = await tx.execute<{ id: string }>(sql`
      UPDATE matches SET ended_at = now(), end_reason = ${reason}, ended_by = ${endedBy}
      WHERE user_a = ${low} AND user_b = ${high} AND ended_at IS NULL RETURNING id`);
    const [match] = rows;
    if (!match) return null;
    // Sending a message needs an open conversation, so nothing can slip in after this.
    await tx.execute(sql`
      UPDATE conversations SET closed_at = now() WHERE match_id = ${match.id} AND closed_at IS NULL`);
    return match.id;
  }

  private async rows(userId: string, filter: ReturnType<typeof sql>): Promise<Row[]> {
    const { rows } = await this.db.execute<Row>(sql`
      SELECT m.id, c.id AS conversation_id, m.shared_intents::text[] AS shared_intents,
             to_json(m.created_at)#>>'{}' AS created_at,
             coalesce(c.last_message_at, m.created_at)::text AS sort_at, u.id AS other_id,
             (p.show_online_status AND op.show_online_status) AS shows_online,
             (SELECT count(*)::int FROM (
                SELECT 1 FROM messages t WHERE t.conversation_id = c.id
                  AND t.seq > me.last_read_seq AND t.sender_id IS DISTINCT FROM ${userId}
                LIMIT 100) unread) AS unread,
             (SELECT to_json(t) FROM messages t
              WHERE t.conversation_id = c.id AND t.seq = c.last_seq) AS message
      FROM matches m
      JOIN conversations c ON c.match_id = m.id
      JOIN conversation_members me ON me.conversation_id = c.id AND me.user_id = ${userId}
      JOIN users u ON u.id = CASE WHEN m.user_a = ${userId} THEN m.user_b ELSE m.user_a END
      JOIN user_preferences p ON p.user_id = ${userId}
      JOIN user_preferences op ON op.user_id = u.id
      WHERE (m.user_a = ${userId} OR m.user_b = ${userId}) AND m.ended_at IS NULL
        AND u.status = 'active' ${filter}
      ORDER BY coalesce(c.last_message_at, m.created_at) DESC, m.id DESC
      LIMIT ${PAGE + 1}`);
    return rows;
  }

  private async present(userId: string, rows: Row[]): Promise<Match[]> {
    const [people, online] = await Promise.all([
      this.people.describe(
        userId,
        rows.map((row) => row.other_id),
      ),
      this.presence.online(rows.filter((row) => row.shows_online).map((row) => row.other_id)),
    ]);
    return rows.flatMap((row) => {
      const person = people.get(row.other_id);
      return person ? [describe(row, person, online.has(row.other_id))] : [];
    });
  }
}

export const notFound = () => new AppError('NOT_FOUND', 'This match has ended');

const describe = (row: Row, person: Person, online: boolean): Match => ({
  id: row.id,
  conversationId: row.conversation_id,
  createdAt: new Date(row.created_at).toISOString(),
  sharedIntents: row.shared_intents,
  person: {
    id: person.id,
    displayName: person.displayName,
    age: person.age,
    verified: person.verified,
    photo: person.photos[0] ?? null,
    online: row.shows_online ? online : null,
  },
  lastMessage: row.message && toMessage(row.message),
  unread: row.unread,
});

const writeCursor = (cursor: z.infer<typeof cursorSchema>) =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url');

function readCursor(text: string): z.infer<typeof cursorSchema> {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(text, 'base64url').toString()));
  } catch {
    throw new AppError('MALFORMED_REQUEST', 'This list position is not valid');
  }
}
