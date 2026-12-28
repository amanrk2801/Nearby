import { Inject, Injectable } from '@nestjs/common';
import type { AppNotification, NotificationType, PushToken } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { PushQueue } from './push-queue.js';

const SHOWN = 50;

/** The list of things that happened, and the devices that want to hear about them. */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly push: PushQueue,
  ) {}

  async add(userId: string, type: NotificationType, matchId: string | null = null): Promise<void> {
    await this.db.execute(sql`
      INSERT INTO notifications (user_id, type, payload)
      VALUES (${userId}, ${type}, ${JSON.stringify(matchId ? { matchId } : {})}::jsonb)`);
    await this.push.add({ userId, kind: type, matchId });
  }

  /** The latest, without those about a match that has ended. */
  async list(userId: string): Promise<{ items: AppNotification[]; unread: number }> {
    const { rows } = await this.db.execute<{
      id: string;
      type: NotificationType;
      match_id: string | null;
      at: string;
      read: boolean;
    }>(sql`
      SELECT n.id, n.type, n.payload->>'matchId' AS match_id, n.read_at IS NOT NULL AS read,
             to_json(n.created_at)#>>'{}' AS at
      FROM notifications n
      WHERE n.user_id = ${userId} AND (n.payload->>'matchId' IS NULL OR EXISTS (
        SELECT 1 FROM matches m WHERE m.id = (n.payload->>'matchId')::uuid AND m.ended_at IS NULL))
      ORDER BY n.id DESC LIMIT ${SHOWN}`);
    const items = rows.map((row) => ({
      id: row.id,
      type: row.type,
      matchId: row.match_id,
      createdAt: new Date(row.at).toISOString(),
      read: row.read,
    }));
    return { items, unread: items.filter((item) => !item.read).length };
  }

  async markRead(userId: string): Promise<void> {
    await this.db.execute(sql`
      UPDATE notifications SET read_at = now() WHERE user_id = ${userId} AND read_at IS NULL`);
  }

  /** One token per signed-in device. A phone that changed hands leaves its previous owner. */
  async register(userId: string, sessionId: string, input: PushToken): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM push_tokens WHERE fcm_token = ${input.token}
          AND auth_session_id <> ${sessionId}`);
      await tx.execute(sql`
        INSERT INTO push_tokens (auth_session_id, user_id, fcm_token, platform)
        VALUES (${sessionId}, ${userId}, ${input.token}, ${input.platform})
        ON CONFLICT (auth_session_id) DO UPDATE
        SET fcm_token = excluded.fcm_token, platform = excluded.platform, updated_at = now()`);
    });
  }
}
