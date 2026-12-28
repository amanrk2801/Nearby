import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '../config/config.module.js';
import { loadEnvFile, parseEnv } from '../config/env.js';
import { DB, type Database, DatabaseModule } from '../database/database.module.js';
import { staffUsers } from '../database/schema/index.js';
import { AccountStatusService } from '../modules/users/account-status.service.js';
import { NotificationsModule } from '../modules/notifications/notifications.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { PhotoReviewService } from '../modules/media/photo-review.service.js';

// Stands in for the moderator's screen until milestone 6.1. Approves every waiting photo, so it
// works only on a developer's machine.
loadEnvFile();
const env = parseEnv(process.env);
if (env.NODE_ENV !== 'development') throw new Error('This command is for local development only');

@Module({
  imports: [ConfigModule.forRoot(env), DatabaseModule, RedisModule, NotificationsModule],
  providers: [AccountStatusService, PhotoReviewService],
})
class ReviewModule {}

const app = await NestFactory.createApplicationContext(ReviewModule, { logger: ['error'] });
const email = 'developer@localhost';
const [staff] = await app
  .get<Database>(DB)
  .insert(staffUsers)
  .values({ email, role: 'moderator' })
  .onConflictDoUpdate({ target: staffUsers.email, set: { email } })
  .returning({ id: staffUsers.id });
if (!staff) throw new Error('No reviewer');

const review = app.get(PhotoReviewService);
let approved = 0;
for (const { id } of await review.waiting()) {
  if (await review.decide(id, 'approve', staff.id)) approved++;
}
process.stdout.write(`Approved ${approved} photos\n`);
await app.close();
