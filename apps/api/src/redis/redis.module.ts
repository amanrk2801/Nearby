import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { RateLimiter } from './rate-limiter.js';
import { REDIS } from './redis.token.js';

export { REDIS };

@Global()
@Module({
  providers: [
    RateLimiter,
    {
      provide: REDIS,
      inject: [ENV],
      useFactory: (env: Env) => {
        // Fail commands quickly when Redis is down; reconnection continues in the background.
        const redis = new Redis(env.REDIS_URL, {
          connectTimeout: 3_000,
          commandTimeout: 2_000,
          maxRetriesPerRequest: 1,
        });
        redis.on('error', (error: Error) => {
          new Logger('Redis').error(error.message);
        });
        return redis;
      },
    },
  ],
  exports: [REDIS, RateLimiter],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  onApplicationShutdown(): void {
    this.redis.disconnect();
  }
}
