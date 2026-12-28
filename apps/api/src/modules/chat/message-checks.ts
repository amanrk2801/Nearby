import { createHmac } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EARLY_MESSAGES, type Message, riskyText } from '@nearby/contracts';
import type { Redis } from 'ioredis';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { REDIS } from '../../redis/redis.module.js';
import { deriveKey } from '../auth/keys.js';
import { type RiskKind, RiskService } from '../location/risk.service.js';

const DAY = 86_400;
/** Shorter texts, like "Hi, how are you?", are the same for everyone. */
const LONG_ENOUGH = 30;
const SAME_TEXT_TO = 5;
const RISKY_IN = 3;

/**
 * Notices accounts that write to many people like a scammer does. It counts conversations and keeps
 * no text: moderators learn that it happened, and read messages only in a report.
 */
@Injectable()
export class MessageChecks {
  private readonly logger = new Logger(MessageChecks.name);
  private readonly key: Buffer;

  constructor(
    @Inject(ENV) env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly risk: RiskService,
  ) {
    this.key = deriveKey(env.AUTH_SECRET, 'spam');
  }

  /** Never fails and never holds a message back. */
  async look(userId: string, { conversationId, seq, body }: Message): Promise<void> {
    try {
      const kind = seq <= EARLY_MESSAGES ? riskyText(body) : null;
      if (kind === 'payment' || kind === 'link') {
        await this.count(`risky:${userId}`, conversationId, RISKY_IN, userId, 'risky_messages');
      }
      const text = body.toLowerCase().replace(/\s+/g, ' ');
      if (text.length >= LONG_ENOUGH) {
        const hash = createHmac('sha256', this.key).update(`${userId}:${text}`).digest('base64url');
        const key = `same:${userId}:${hash}`;
        await this.count(key, conversationId, SAME_TEXT_TO, userId, 'repeated_message');
      }
    } catch (error) {
      this.logger.warn({ err: error }, 'A message was not checked');
    }
  }

  private async count(key: string, member: string, limit: number, userId: string, kind: RiskKind) {
    const results = await this.redis.multi().sadd(key, member).scard(key).expire(key, DAY).exec();
    if (results?.[0]?.[1] === 1 && results[1]?.[1] === limit) await this.risk.record(userId, kind);
  }
}
