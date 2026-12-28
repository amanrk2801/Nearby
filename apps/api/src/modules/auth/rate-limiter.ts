import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { AppError } from '../../common/http/app-error.js';
import { REDIS } from '../../redis/redis.module.js';

export interface Limit {
  key: string;
  max: number;
  windowSeconds: number;
}

// Checks every limit before counting any, so a refused attempt does not use up the others.
// Returns 0 when allowed, otherwise the seconds to wait.
const SCRIPT = `
local wait = 0
for i, key in ipairs(KEYS) do
  if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[i * 2 - 1]) then
    wait = math.max(wait, redis.call('TTL', key), 1)
  end
end
if wait > 0 then return wait end
for i, key in ipairs(KEYS) do
  if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[i * 2]) end
end
return 0`;

@Injectable()
export class RateLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /** Counts one attempt against all limits, or throws RATE_LIMITED. */
  async consume(limits: Limit[]): Promise<void> {
    const wait = await this.redis.eval(
      SCRIPT,
      limits.length,
      ...limits.map((limit) => `limit:${limit.key}`),
      ...limits.flatMap((limit) => [limit.max, limit.windowSeconds]),
    );
    if (typeof wait === 'number' && wait > 0) {
      throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later', {
        retryAfterSeconds: wait,
      });
    }
  }
}
