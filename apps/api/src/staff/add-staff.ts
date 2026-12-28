import { loadEnvFile, parseEnv } from '../config/env.js';
import { developmentStaffToken } from '../modules/auth/staff-token.js';
import { saveStaff } from './save-staff.js';

// Usage: add-staff <email> <moderator|admin>
loadEnvFile();
const [email, role = 'moderator'] = process.argv.slice(2);
const ownerUrl = process.env.MIGRATION_DATABASE_URL;
if (!email) throw new Error('Give an email address, and moderator or admin');
if (!ownerUrl) throw new Error('MIGRATION_DATABASE_URL is not set');
await saveStaff(ownerUrl, email, role);
process.stdout.write(`${email} is now ${role}\n`);
if (process.env.NODE_ENV === 'development') {
  const token = await developmentStaffToken(parseEnv(process.env), email.toLowerCase());
  process.stdout.write(`Sign in to the staff app with this, for 12 hours:\n${token}\n`);
}
