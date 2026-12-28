import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { isIPv6 } from 'node:net';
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
export type SignedInPurpose = 'delete-account' | 'export-data';
type OtpPurpose = 'sign-in' | SignedInPurpose;

const EXPIRES_IN_SECONDS = 300;
const RESEND_AFTER_SECONDS = 30;
const TIMES = {
  resendAfterSeconds: RESEND_AFTER_SECONDS,
  expiresInSeconds: EXPIRES_IN_SECONDS,
};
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

/** An IPv4 address as it is, and the first 64 bits of an IPv6 address. */
export function networkOf(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return mapped;
  if (!isIPv6(ip)) return ip;
  const [head = '', tail] = ip.split('::');
  const start = head === '' ? [] : head.split(':');
  const end = tail === undefined || tail === '' ? [] : tail.split(':');
  const zeros = tail === undefined ? 0 : 8 - start.length - end.length;
  const groups = [...start, ...Array.from({ length: zeros }, () => '0'), ...end];
  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':');
}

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

  /**
   * Sends a sign-in code. Only whoever gets this challenge ID can use or guess it, so a stranger
   * cannot spoil somebody else's code. `known` numbers have a daily ceiling of their own: made-up
   * numbers can then use up the codes for new people, but not lock out everybody else.
   */
  async requestSignIn(phone: string, ip: string, known: boolean) {
    const challengeId = randomUUID();
    await this.limit(phone, ip, 'sign-in');
    try {
      await this.countForAll(known ? 'known' : 'new');
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'RATE_LIMITED') throw error;
      // The same answer as always. Another one would tell who has an account.
      this.logger.error({ known }, 'The daily number of codes is used up');
      return { ...TIMES, challengeId };
    }
    return {
      ...(await this.send(phone, this.codeKey(phone, 'sign-in', challengeId))),
      challengeId,
    };
  }

  /** Sends a code to somebody who is signed in. Requests by strangers do not count against it. */
  async request(phone: string, ip: string, purpose: SignedInPurpose) {
    await this.limit(phone, ip, purpose);
    await this.countForAll('known');
    return this.send(phone, this.codeKey(phone, purpose));
  }

  private limit(phone: string, ip: string, purpose: OtpPurpose): Promise<void> {
    const id = `${purpose}:${this.hash(phone)}`;
    return this.limiter.consume([
      { key: `otp:resend:${id}`, max: 1, windowSeconds: RESEND_AFTER_SECONDS },
      { key: `otp:phone:${id}`, max: this.env.OTP_MAX_PER_PHONE_PER_DAY, windowSeconds: DAY },
      { key: `otp:ip:${this.network(ip)}`, max: REQUESTS_PER_IP_PER_HOUR, windowSeconds: HOUR },
    ]);
  }

  private countForAll(whose: 'known' | 'new'): Promise<void> {
    return this.limiter.consume([
      { key: `otp:all:${whose}`, max: this.env.OTP_MAX_PER_DAY, windowSeconds: DAY },
    ]);
  }

  private async send(phone: string, key: string) {
    const code = String(randomInt(10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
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
    return TIMES;
  }

  /** Resolves when the code is right; throws otherwise. */
  verifySignIn(phone: string, code: string, ip: string, challengeId: string): Promise<void> {
    return this.check(phone, code, ip, this.codeKey(phone, 'sign-in', challengeId));
  }

  verify(phone: string, code: string, ip: string, purpose: SignedInPurpose): Promise<void> {
    return this.check(phone, code, ip, this.codeKey(phone, purpose));
  }

  private async check(phone: string, code: string, ip: string, key: string): Promise<void> {
    await this.limiter.consume([
      { key: `otp:try:${this.network(ip)}`, max: ATTEMPTS_PER_IP_PER_HOUR, windowSeconds: HOUR },
    ]);
    const result = await this.redis.eval(
      VERIFY_SCRIPT,
      1,
      key,
      this.hash(`${phone}:${code}`),
      MAX_ATTEMPTS,
    );
    if (result === 'ok') return;
    if (result === 'incorrect') throw new AppError('OTP_INCORRECT', 'That code is not right');
    throw new AppError('OTP_EXPIRED', 'That code has expired. Request a new one');
  }

  private codeKey(phone: string, purpose: OtpPurpose, challengeId = ''): string {
    return `otp:${purpose}:${this.hash(phone + challengeId)}`;
  }

  /** One IPv6 customer has at least a /64 to pick addresses from, so that counts as one. */
  private network(ip: string): string {
    return this.hash(networkOf(ip));
  }

  /** Redis holds only keyed hashes: never a phone number, IP address or code. */
  private hash(value: string): string {
    return createHmac('sha256', this.key).update(value).digest('base64url');
  }
}
