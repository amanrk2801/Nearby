import { createApp } from './app.js';
import { loadEnvFile, parseEnv } from './config/env.js';

loadEnvFile();
const env = parseEnv(process.env);
const app = await createApp(env);
await app.listen(env.PORT);
