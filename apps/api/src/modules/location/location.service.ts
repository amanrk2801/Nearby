import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { distanceM, isCellCentre, type Position } from '@nearby/geo';
import type { Redis } from 'ioredis';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { REDIS } from '../../redis/redis.module.js';
import { deriveKey } from '../auth/keys.js';
import { type RiskKind, RiskService } from './risk.service.js';

/** 160 km/h: faster than any road or train journey here, slower than teleporting. */
const MAX_METRES_PER_SECOND = 45;
/** Two centres are up to this much further apart than the people really moved. */
const CELL_SLACK_M = 360;
/** A day of moving around a city on foot and by vehicle, with room to spare. */
const CELLS_PER_DAY = 40;

export interface LastCell {
  cell: Position;
  at: Date;
}

/** Decides whether a reported cell is believable. Remembers no positions of its own. */
@Injectable()
export class LocationService {
  private readonly key: Buffer;

  constructor(
    @Inject(ENV) env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly risk: RiskService,
  ) {
    this.key = deriveKey(env.AUTH_SECRET, 'cell-budget');
  }

  async check(userId: string, cell: Position, mocked: boolean, last: LastCell | null) {
    if (!isCellCentre(cell)) {
      // A precise position here means the app is broken or not ours. The value is not logged.
      throw new AppError('INVALID_CELL', 'Send the centre of a grid cell');
    }
    if (mocked) {
      await this.refuse(userId, 'mock_location', 'Turn off the app that sets your location');
    }
    if (last) {
      const seconds = (Date.now() - last.at.getTime()) / 1000;
      const metres = distanceM(last.cell, cell) - CELL_SLACK_M;
      if (metres > seconds * MAX_METRES_PER_SECOND) {
        await this.refuse(userId, 'implausible_travel', 'We could not confirm where you are');
      }
    }
    await this.countCell(userId, cell);
  }

  private async refuse(userId: string, kind: RiskKind, message: string): Promise<never> {
    await this.risk.record(userId, kind);
    throw new AppError('LOCATION_REJECTED', message);
  }

  /**
   * Limits how many different cells an account can appear in, which makes scanning a city slow.
   * Redis holds keyed hashes that differ per person and day, not cells.
   */
  private async countCell(userId: string, cell: Position): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const key = `cells:${userId}:${day}`;
    const hash = createHmac('sha256', this.key)
      .update(`${userId}:${day}:${cell.lat}:${cell.lng}`)
      .digest('base64url');
    const results = await this.redis.multi().sadd(key, hash).scard(key).expire(key, 86_400).exec();
    const count = Number(results?.[1]?.[1] ?? 0);
    if (count <= CELLS_PER_DAY) return;
    if (results?.[0]?.[1] === 1) await this.redis.srem(key, hash);
    await this.refuse(userId, 'too_many_cells', 'You have been in too many places today');
  }
}
