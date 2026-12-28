import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { users } from '../../database/schema/index.js';

@Injectable()
export class UsersService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
  ) {}

  /** The account for a verified number, created on first sign-in. Safe when called twice at once. */
  async findOrCreate(phone: string) {
    const phoneHmac = createHmac('sha256', this.env.PHONE_HASH_KEY).update(phone).digest();
    await this.db.insert(users).values({ phoneE164: phone, phoneHmac }).onConflictDoNothing();
    const [user] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.phoneE164, phone));
    if (!user) throw new Error('Account was not created');
    return user;
  }
}
