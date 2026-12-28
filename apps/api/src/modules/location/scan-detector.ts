import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Position } from '@nearby/geo';
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { REDIS } from '../../redis/redis.module.js';
import { deriveKey } from '../auth/keys.js';
import { type RiskKind, RiskService } from './risk.service.js';

const DAY = 86_400;
/** Checked when someone reaches this many cells in a day. */
const MANY_CELLS = [15, 25, 35];
const FEW_SWIPES = 5;
/** This many moves within this few cells is somebody walking along a border. */
const MANY_MOVES = 24;
const FEW_CELLS = 4;
/** Seeing one person from this many different cells in a day, without answering their card. */
const FOLLOWED_CELLS = 5;

/**
 * Looks for the patterns of working out where someone is that stay under every single limit. Redis
 * holds keyed hashes that differ per person and day, never cells. What it finds slows an account
 * down and is shown to moderators. It never punishes by itself.
 */
@Injectable()
export class ScanDetector {
  private readonly key: Buffer;

  constructor(
    @Inject(ENV) env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DB) private readonly db: Database,
    private readonly risk: RiskService,
  ) {
    this.key = deriveKey(env.AUTH_SECRET, 'cell-budget');
  }

  /** Counts a cell. Returns how many different ones there were today, and a way to undo it. */
  async count(userId: string, cell: Position) {
    const key = `cells:${userId}:${today()}`;
    const hash = this.hash(userId, cell);
    const results = await this.redis.multi().sadd(key, hash).scard(key).expire(key, DAY).exec();
    const isNew = results?.[0]?.[1] === 1;
    return {
      cells: Number(results?.[1]?.[1] ?? 0),
      isNew,
      forget: async () => {
        if (isNew) await this.redis.srem(key, hash);
      },
    };
  }

  /** When the person was last in a cell other than this one today, or null. */
  async leftAt(userId: string, cell: Position): Promise<Date | null> {
    const last = await this.redis.hgetall(`cell:last:${userId}:${today()}`);
    if (!last.hash || last.hash === this.hash(userId, cell)) return null;
    return new Date(Number(last.at));
  }

  /** The time stays the same while the cell does. */
  async remember(userId: string, cell: Position): Promise<void> {
    const key = `cell:last:${userId}:${today()}`;
    const hash = this.hash(userId, cell);
    if ((await this.redis.hget(key, 'hash')) === hash) return;
    await this.redis.multi().hset(key, { hash, at: Date.now() }).expire(key, DAY).exec();
  }

  /** After an accepted move to another cell. */
  async moved(userId: string, cells: number, isNew: boolean): Promise<void> {
    const key = `moves:${userId}:${today()}`;
    const results = await this.redis.multi().incr(key).expire(key, DAY).exec();
    const moves = Number(results?.[0]?.[1] ?? 0);
    if (moves > 0 && moves % MANY_MOVES === 0 && cells <= FEW_CELLS) {
      await this.risk.record(userId, 'edge_crossing');
    }
    if (isNew && MANY_CELLS.includes(cells) && (await this.swipesToday(userId)) < FEW_SWIPES) {
      await this.risk.record(userId, 'scanning');
    }
  }

  /** After showing cards to someone who is in this cell. */
  async showed(userId: string, cell: Position, people: string[]): Promise<void> {
    if (people.length === 0) return;
    const hash = this.hash(userId, cell);
    const pipeline = this.redis.pipeline();
    for (const id of people) {
      const key = `seen:${userId}:${today()}:${id}`;
      pipeline.sadd(key, hash).scard(key).expire(key, DAY);
    }
    const results = (await pipeline.exec()) ?? [];
    const followed = people.some(
      (_, i) => results[i * 3]?.[1] === 1 && results[i * 3 + 1]?.[1] === FOLLOWED_CELLS,
    );
    if (followed) await this.risk.record(userId, 'following' satisfies RiskKind);
  }

  private async swipesToday(userId: string): Promise<number> {
    const { rows } = await this.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM swipes
      WHERE swiper_id = ${userId} AND created_at > now() - interval '24 hours'`);
    return rows[0]?.n ?? 0;
  }

  private hash(userId: string, cell: Position): string {
    return createHmac('sha256', this.key)
      .update(`${userId}:${today()}:${cell.lat}:${cell.lng}`)
      .digest('base64url');
  }
}

const today = () => new Date().toISOString().slice(0, 10);
