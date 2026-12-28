import { createApp } from './app.js';
import { loadEnvFile, parseEnv } from './config/env.js';
import { startWorker } from './start-worker.js';

loadEnvFile();
const env = parseEnv(process.env);
const app = await createApp(env);
await app.listen(env.PORT);
// Elsewhere the worker is a process of its own: dist/worker.js.
if (env.NODE_ENV === 'development') await startWorker(env);
