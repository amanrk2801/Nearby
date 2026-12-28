import { loadEnvFile, parseEnv } from './config/env.js';
import { startWorker } from './start-worker.js';

loadEnvFile();
await startWorker(parseEnv(process.env));
