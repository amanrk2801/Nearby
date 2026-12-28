import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from '../config/config.module.js';
import { loadEnvFile, parseEnv } from '../config/env.js';
import { DatabaseModule } from '../database/database.module.js';
import { AccountStatusService } from '../modules/users/account-status.service.js';
import { NotificationsModule } from '../modules/notifications/notifications.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { saveStaff } from '../staff/save-staff.js';
import { PhotoReviewService } from '../modules/media/photo-review.service.js';

// Approves every waiting photo without looking, so it works only on a developer's machine. The
// real way is the staff app.
loadEnvFile();
const env = parseEnv(process.env);
if (env.NODE_ENV !== 'development') throw new Error('This command is for local development only');

@Module({
  imports: [ConfigModule.forRoot(env), DatabaseModule, RedisModule, NotificationsModule],
  providers: [AccountStatusService, PhotoReviewService],
})
class ReviewModule {}

const app = await NestFactory.createApplicationContext(ReviewModule, { logger: ['error'] });
const ownerUrl = process.env.MIGRATION_DATABASE_URL;
if (!ownerUrl) throw new Error('MIGRATION_DATABASE_URL is not set');
const staffId = await saveStaff(ownerUrl, 'developer@example.com', 'moderator');

const review = app.get(PhotoReviewService);
let approved = 0;
for (const { id } of await review.waiting()) {
  if (await review.decide(id, 'approve', staffId)) approved++;
}
process.stdout.write(`Approved ${approved} photos\n`);
await app.close();
