// Puts realistic load on one API process and prints how fast it answers. See README.md here.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API = fileURLToPath(new URL('../../../apps/api/', import.meta.url));
const dist = (path) => import(pathToFileURL(`${API}dist/${path}`).href);
const require = createRequire(`${API}package.json`);
const { Client } = require('pg');
const { Redis } = require('ioredis');

const RATES = (process.env.RATES ?? '50,100,200,300').split(',').map(Number);
const SECONDS = Number(process.env.SECONDS ?? 30);
const CALLERS = 3000;
const PORT = 3190;
const DATABASE = 'nearby_load';
const PG = process.env.TEST_PG_HOST ?? '127.0.0.1:5442';
const url = (user, database = DATABASE) => `postgresql://${user}:local-dev-only@${PG}/${database}`;
const ENV = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  PORT: String(PORT),
  AUTH_SECRET: 'load-auth-secret-0123456789abcdefghijkl',
  PHONE_HASH_KEY: 'load-phone-key-0123456789abcdefghijklmn',
  OTP_SENDER: 'development',
  S3_REGION: 'us-east-1',
  S3_INCOMING_BUCKET: 'load-incoming',
  S3_PHOTOS_BUCKET: 'load-photos',
  S3_ENDPOINT: 'http://127.0.0.1:7070',
  S3_ACCESS_KEY_ID: 'nearby',
  S3_SECRET_ACCESS_KEY: 'local-dev-only',
  DATABASE_URL: url('nearby_app'),
  // Not 0 to 4, which development and the tests use.
  REDIS_URL: `redis://:local-dev-only@${process.env.TEST_REDIS_HOST ?? '127.0.0.1:6389'}/9`,
};

async function sql(as, database, run) {
  const client = new Client({ connectionString: url(as, database) });
  await client.connect();
  try {
    return await run((text) => client.query(text));
  } finally {
    await client.end();
  }
}

async function prepare() {
  await sql('postgres', 'postgres', async (query) => {
    await query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
    await query(`CREATE DATABASE ${DATABASE} OWNER nearby_owner`);
  });
  await sql('postgres', DATABASE, (query) =>
    query(`CREATE EXTENSION postgis;
      ALTER SCHEMA public OWNER TO nearby_owner;
      ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nearby_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO nearby_app;`),
  );
  await (await dist('database/migrate.js')).runMigrations(url('nearby_owner'));
  return sql('postgres', DATABASE, async (query) => {
    for (const file of ['../discovery/seed.sql', 'seed.sql']) {
      await query(await readFile(new URL(file, import.meta.url), 'utf8'));
    }
    await query('VACUUM ANALYZE');
    const { rows } = await query(`SELECT b.user_id AS id,
        ARRAY(SELECT conversation_id FROM conversation_members m WHERE m.user_id = b.user_id LIMIT 5) AS chats
      FROM bench_ids b WHERE n <= ${CALLERS} ORDER BY n`);
    return rows;
  });
}

/** Signs everybody in the way the API does, without 3,000 codes. */
async function signIn(callers) {
  const app = await (await dist('app.js')).createApp((await dist('config/env.js')).parseEnv(ENV));
  await app.init();
  const tokens = app.get((await dist('modules/auth/token.service.js')).TokenService);
  for (const caller of callers) {
    caller.token = (await tokens.startSession(caller.id)).accessToken;
    caller.cards = [];
  }
  await app.close();
}

async function call(name, caller, method, path, body) {
  const started = performance.now();
  const response = await fetch(`http://127.0.0.1:${PORT}/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${caller.token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const answer = response.status === 204 ? null : await response.json();
  results.push({ name, ms: performance.now() - started, status: response.status });
  return response.ok ? answer : null;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
/** What people do, by how often. */
const ACTIONS = [
  [
    45,
    async (caller) => {
      // A phone asks for more cards now and then, not at every swipe when nobody is left.
      const targetId = caller.cards.pop() ?? caller.seen;
      if (!targetId || Math.random() < 0.05) return deck(caller);
      caller.seen = targetId;
      const direction = Math.random() < 0.3 ? 'like' : 'pass';
      return call('swipe', caller, 'POST', '/swipes', { targetId, direction });
    },
  ],
  [15, (caller) => call('matches', caller, 'GET', '/matches')],
  [
    10,
    (caller) => call('open chat', caller, 'GET', `/conversations/${pick(caller.chats)}/messages`),
  ],
  [
    15,
    (caller) =>
      call('send message', caller, 'POST', `/conversations/${pick(caller.chats)}/messages`, {
        clientMessageId: randomUUID(),
        body: 'See you at six near the station then?',
      }),
  ],
  [15, (caller) => call('nearby status', caller, 'GET', '/nearby/session')],
];
async function deck(caller) {
  const answer = await call('deck', caller, 'POST', '/nearby/deck', { exclude: [] });
  caller.cards = answer?.items.map(({ id }) => id) ?? [];
}
function choose() {
  let left = Math.random() * 100;
  return ACTIONS.find(([weight]) => (left -= weight) < 0)?.[1] ?? ACTIONS[0][1];
}

let results = [];
/** New requests keep coming at this rate, however slow the answers are, as real people do. */
async function stage(callers, rate) {
  results = [];
  const waiting = new Set();
  const started = performance.now();
  for (let sent = 0; sent < rate * SECONDS;) {
    const due = ((performance.now() - started) / 1000) * rate;
    for (; sent < due && sent < rate * SECONDS; sent++) {
      const job = choose()(pick(callers))
        .catch(() => results.push({ name: 'no answer', ms: 0, status: 0 }))
        .finally(() => waiting.delete(job));
      waiting.add(job);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const behind = waiting.size;
  await Promise.all(waiting);
  const seconds = (performance.now() - started) / 1000;
  console.log(
    `\n${rate}/s asked, ${(results.length / seconds).toFixed(0)}/s answered, ${behind} waiting at the end`,
  );
  const names = [...new Set(results.map(({ name }) => name))].sort();
  for (const name of ['all', ...names]) {
    const some = results.filter((result) => name === 'all' || result.name === name);
    const ms = some.map((result) => result.ms).sort((a, b) => a - b);
    const at = (share) =>
      `${ms[Math.min(ms.length - 1, Math.floor(ms.length * share))].toFixed(0)} ms`.padStart(8);
    const refused = Object.entries(
      Object.groupBy(
        some.filter(({ status }) => status >= 400 || !status),
        ({ status }) => status,
      ),
    )
      .map(([status, list]) => `${list.length}x ${status}`)
      .join(', ');
    console.log(
      `  ${name.padEnd(14)} n=${String(ms.length).padEnd(6)} p50 ${at(0.5)}  p95 ${at(0.95)}  p99 ${at(0.99)}  ${refused}`,
    );
  }
}

console.log('Preparing about 100,000 accounts. This takes a minute or two.');
const callers = (await prepare()).filter(({ chats }) => chats.length > 0);
await signIn(callers);
const api = spawn(process.execPath, ['dist/main.js'], {
  cwd: API,
  env: { ...process.env, ...ENV },
  stdio: ['ignore', 'inherit', 'inherit'],
});
try {
  for (let i = 0; ; i++) {
    if ((await fetch(`http://127.0.0.1:${PORT}/health/ready`).catch(() => null))?.ok) break;
    if (i > 60) throw new Error('The API did not start');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  // Everybody already has cards, as in the middle of an evening. Otherwise decks would be most of it.
  for (let i = 0; i < callers.length; i += 10)
    await Promise.all(callers.slice(i, i + 10).map(deck));
  const swiping = callers.filter(({ cards }) => cards.length > 0);
  console.log(`${swiping.length} of ${callers.length} people have somebody near them`);
  for (const rate of RATES) await stage(swiping, rate);
} finally {
  api.kill();
  await new Promise((resolve) => api.once('exit', resolve));
  const redis = new Redis(ENV.REDIS_URL);
  await redis.flushdb();
  await redis.quit();
  if (!process.env.KEEP) {
    await sql('postgres', 'postgres', (query) => query(`DROP DATABASE ${DATABASE} WITH (FORCE)`));
  }
}
