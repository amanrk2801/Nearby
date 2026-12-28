import { Inject, Injectable } from '@nestjs/common';
import {
  type Message,
  type Messages,
  type MessagesQuery,
  type SendMessage,
  UNANSWERED_MAX,
} from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { notFound } from '../matches/matches.service.js';
import { type MessageRow, toMessage } from '../matches/message-row.js';
import { MessageChecks } from './message-checks.js';
import { PushQueue } from '../notifications/push-queue.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';

const PAGE = 50;
const PER_MINUTE = 30;

interface Conversation {
  matchId: string;
  otherId: string;
  /** How far the other has read, or null when either of the two hides read receipts. */
  otherReadSeq: number | null;
}

@Injectable()
export class ChatService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly limiter: RateLimiter,
    private readonly realtime: RealtimePublisher,
    private readonly push: PushQueue,
    private readonly checks: MessageChecks,
  ) {}

  /** An open conversation of this user, or null. */
  async find(userId: string, conversationId: string): Promise<Conversation | null> {
    const { rows } = await this.db.execute<{
      match_id: string;
      other_id: string;
      read_seq: string | null;
    }>(sql`
      SELECT m.id AS match_id, o.user_id AS other_id,
             CASE WHEN p.send_read_receipts AND op.send_read_receipts THEN o.last_read_seq END
               AS read_seq
      FROM conversations c
      JOIN matches m ON m.id = c.match_id AND m.ended_at IS NULL
      JOIN conversation_members me ON me.conversation_id = c.id AND me.user_id = ${userId}
      JOIN conversation_members o ON o.conversation_id = c.id AND o.user_id <> ${userId}
      JOIN users u ON u.id = o.user_id AND u.status = 'active'
      JOIN user_preferences p ON p.user_id = me.user_id
      JOIN user_preferences op ON op.user_id = o.user_id
      WHERE c.id = ${conversationId} AND c.closed_at IS NULL`);
    const [row] = rows;
    if (!row) return null;
    return {
      matchId: row.match_id,
      otherId: row.other_id,
      otherReadSeq: row.read_seq === null ? null : Number(row.read_seq),
    };
  }

  async messages(userId: string, conversationId: string, query: MessagesQuery): Promise<Messages> {
    const conversation = await this.find(userId, conversationId);
    if (!conversation) throw notFound();
    const forward = query.afterSeq !== undefined;
    const range = forward
      ? sql`AND seq > ${query.afterSeq}`
      : query.beforeSeq !== undefined
        ? sql`AND seq < ${query.beforeSeq}`
        : sql``;
    const { rows } = await this.db.execute<MessageRow>(sql`
      SELECT conversation_id, seq, sender_id, client_message_id, body,
             to_json(created_at)#>>'{}' AS created_at
      FROM messages WHERE conversation_id = ${conversationId} ${range}
      ORDER BY seq ${forward ? sql`ASC` : sql`DESC`} LIMIT ${PAGE + 1}`);
    const items = rows.slice(0, PAGE).map(toMessage);
    return {
      items: forward ? items : items.reverse(),
      hasMore: rows.length > PAGE,
      otherReadSeq: conversation.otherReadSeq,
    };
  }

  /** Saves a message, then tells the other person. Sending the same one again changes nothing. */
  async send(userId: string, conversationId: string, input: SendMessage): Promise<Message> {
    await this.limiter.consume([{ key: `message:${userId}`, max: PER_MINUTE, windowSeconds: 60 }]);
    const { message, otherId, matchId } = await this.db.transaction(async (tx) => {
      // Messages in one conversation are saved one after another, so numbers have no gaps.
      await tx.execute(sql`SELECT 1 FROM conversations WHERE id = ${conversationId} FOR UPDATE`);
      const { rows: earlier } = await tx.execute<MessageRow>(sql`
        SELECT conversation_id, seq, sender_id, client_message_id, body,
               to_json(created_at)#>>'{}' AS created_at
        FROM messages WHERE conversation_id = ${conversationId} AND sender_id = ${userId}
          AND client_message_id = ${input.clientMessageId}`);
      if (earlier[0]) return { message: toMessage(earlier[0]), otherId: null, matchId: null };

      // closed_at is set in the transaction that unmatches or blocks, so nothing slips in after.
      const { rows: opened } = await tx.execute<{
        seq: string;
        match_id: string;
        other_id: string;
        waiting: string;
      }>(sql`
        UPDATE conversations c SET last_seq = c.last_seq + 1, last_message_at = now()
        FROM conversation_members me, conversation_members o, users u
        WHERE c.id = ${conversationId} AND c.closed_at IS NULL
          AND me.conversation_id = c.id AND me.user_id = ${userId}
          AND o.conversation_id = c.id AND o.user_id <> ${userId}
          AND u.id = o.user_id AND u.status = 'active'
        RETURNING c.last_seq AS seq, c.match_id, o.user_id AS other_id,
          CASE WHEN EXISTS (SELECT 1 FROM messages t WHERE t.conversation_id = c.id
                            AND t.sender_id = o.user_id) THEN 0
               ELSE (SELECT count(*) FROM messages t WHERE t.conversation_id = c.id
                     AND t.sender_id = ${userId}) END AS waiting`);
      const [open] = opened;
      if (!open) throw notFound();
      if (Number(open.waiting) >= UNANSWERED_MAX) {
        throw new AppError('WAITING_FOR_REPLY', 'You can write more once they reply');
      }
      const { rows: saved } = await tx.execute<MessageRow>(sql`
        INSERT INTO messages (conversation_id, seq, sender_id, client_message_id, body)
        VALUES (${conversationId}, ${open.seq}, ${userId}, ${input.clientMessageId}, ${input.body})
        RETURNING conversation_id, seq, sender_id, client_message_id, body,
                  to_json(created_at)#>>'{}' AS created_at`);
      if (!saved[0]) throw new Error('Message was not saved');
      return { message: toMessage(saved[0]), otherId: open.other_id, matchId: open.match_id };
    });
    if (otherId !== null) {
      // The sender's other devices show it too.
      await this.realtime.publish([userId, otherId], 'message:new', message);
      await this.push.add({ userId: otherId, kind: 'message', matchId, seq: message.seq });
      await this.checks.look(userId, message);
    }
    return message;
  }

  /** Remembers how far this user has read. It never goes back. */
  async read(userId: string, conversationId: string, seq: number): Promise<void> {
    const conversation = await this.find(userId, conversationId);
    if (!conversation) throw notFound();
    const { rows } = await this.db.execute<{ seq: string }>(sql`
      UPDATE conversation_members me SET last_read_seq = least(${seq}::bigint, c.last_seq)
      FROM conversations c
      WHERE c.id = ${conversationId} AND me.conversation_id = c.id AND me.user_id = ${userId}
        AND least(${seq}::bigint, c.last_seq) > me.last_read_seq
      RETURNING me.last_read_seq AS seq`);
    const [moved] = rows;
    if (!moved) return;
    await this.realtime.publish(
      conversation.otherReadSeq === null ? [userId] : [userId, conversation.otherId],
      'conversation:read',
      { conversationId, userId, seq: Number(moved.seq) },
    );
  }
}
