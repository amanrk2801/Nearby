import { createHmac, randomInt } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { OTP_LENGTH } from '@nearby/contracts';
import type { Redis } from 'ioredis';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { REDIS } from '../../redis/redis.module.js';
import { deriveKey } from './keys.js';
import { OtpSender } from './otp-sender.js';

/** A code sent for one purpose is useless for another. */
export type OtpPurpose = 'sign-in' | 'delete-account' | 'export-data';

const EXPIRES_IN_SECONDS = 300;
const RESEND_AFTER_SECONDS = 30;
const MAX_ATTEMPTS = 5;
const DAY = 86_400;
const HOUR = 3_600;
// Generous, because Indian mobile networks put many customers behind one address.
const REQUESTS_PER_IP_PER_HOUR = 60;
const ATTEMPTS_PER_IP_PER_HOUR = 200;

// Checks and uses up a code in one step, so parallel guesses cannot exceed the limit
// and a correct code works once.
const VERIFY_SCRIPT = `
local expected = redis.call('HGET', KEYS[1], 'hash')
if not expected then return 'expired' end
if redis.call('HINCRBY', KEYS[1], 'attempts', 1) > tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  return 'expired'
end
if expected == ARGV[1] then
  redis.call('DEL', KEYS[1])
  return 'ok'
end
return 'incorrect'`;

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);
  private readonly key: Buffer;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly limiter: RateLimiter,
    private readonly sender: OtpSender,
  ) {
    this.key = deriveKey(env.AUTH_SECRET, 'otp');
  }

  async request(phone: string, ip: string, purpose: OtpPurpose = 'sign-in') {
    const id = this.hash(phone);
    await this.limiter.consume([
      { key: `otp:resend:${id}`, max: 1, windowSeconds: RESEND_AFTER_SECONDS },
      { key: `otp:phone:${id}`, max: this.env.OTP_MAX_PER_PHONE_PER_DAY, windowSeconds: DAY },
      { key: `otp:ip:${this.hash(ip)}`, max: REQUESTS_PER_IP_PER_HOUR, windowSeconds: HOUR },
      { key: 'otp:all', max: this.env.OTP_MAX_PER_DAY, windowSeconds: DAY },
    ]);

    const code = String(randomInt(10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
    const key = this.codeKey(phone, purpose);
    // Replaces any earlier code and its attempt count.
    await this.redis
      .multi()
      .del(key)
      .hset(key, { hash: this.hash(`${phone}:${code}`), attempts: 0 })
      .expire(key, EXPIRES_IN_SECONDS)
      .exec();
    try {
      await this.sender.send(phone, code);
    } catch (error) {
      await this.redis.del(key);
      this.logger.error({ err: error }, 'Sign-in code could not be sent');
      throw new AppError('UNAVAILABLE', 'We could not send the code. Try again shortly');
    }
    return { resendAfterSeconds: RESEND_AFTER_SECONDS, expiresInSeconds: EXPIRES_IN_SECONDS };
  }

  /** Resolves when the code is right; throws otherwise. */
  async verify(
    phone: string,
    code: string,
    ip: string,
    purpose: OtpPurpose = 'sign-in',
  ): Promise<void> {
    await this.limiter.consume([
      { key: `otp:try:${this.hash(ip)}`, max: ATTEMPTS_PER_IP_PER_HOUR, windowSeconds: HOUR },
    ]);
    const result = await this.redis.eval(
      VERIFY_SCRIPT,
      1,
      this.codeKey(phone, purpose),
      this.hash(`${phone}:${code}`),
      MAX_ATTEMPTS,
    );
    if (result === 'ok') return;
    if (result === 'incorrect') throw new AppError('OTP_INCORRECT', 'That code is not right');
    throw new AppError('OTP_EXPIRED', 'That code has expired. Request a new one');
  }

  private codeKey(phone: string, purpose: OtpPurpose): string {
    return purpose === 'sign-in' ? `otp:${this.hash(phone)}` : `otp:${purpose}:${this.hash(phone)}`;
  }

  /** Redis holds only keyed hashes: never a phone number, IP address or code. */
  private hash(value: string): string {
    return createHmac('sha256', this.key).update(value).digest('base64url');
  }
}
