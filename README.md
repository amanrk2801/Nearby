# Nearby

Real-time nearby social discovery for adults: dating, friendship and conversation. Design and decisions are in [docs/](docs/README.md).

**State:** all milestones that need no outside partner. You can sign in, complete a profile, switch Nearby Mode on, like people close by, match, chat, get verified, and block or report someone. Staff handle reports and photos in their own web app. **It cannot launch yet:** SMS, pushes, selfie checks, hosting, legal texts and an outside penetration test are still missing. See the [launch checklist](docs/operations/launch.md).

## Set up
You need Node.js 24, [pnpm](https://pnpm.io/installation) 11 and Docker.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/mobile/.env.example apps/mobile/.env
pnpm infra:up      # PostgreSQL + PostGIS, Redis and photo storage in Docker
pnpm db:migrate
pnpm dev           # API on http://localhost:3000
```
Check it: `curl http://localhost:3000/health/ready` returns `"status":"ok"`. API documentation is at http://localhost:3000/docs.

In a second terminal, run `pnpm mobile` and open the app in an iOS simulator, Android emulator or Expo Go. On Android or a real phone, first set `EXPO_PUBLIC_API_URL` to your computer's Wi-Fi address, as described in `apps/mobile/.env.example`.

**To sign in,** enter any valid Indian mobile number. No SMS is sent: the API terminal prints `Sign-in code for number ending 3210: 123456`. "Connection check" on the welcome screen shows whether the app can reach the API.

**Photos** go from the phone straight to storage. On Android or a real phone, set `S3_PUBLIC_ENDPOINT` in `apps/api/.env` to your computer's Wi-Fi address with port 7070. Storage is therefore open to your Wi-Fi network, with the password in this repository: use test photos only. New photos stay "In review" until you approve them in the staff app or run `pnpm photos:approve`.

**Staff app.** `pnpm staff:add you@example.com admin` makes a staff account and prints a token for 12 hours, on a developer's machine only. Then run `pnpm admin`, open http://localhost:5180 and paste the token. How to decide reports is in [docs/operations/moderation.md](docs/operations/moderation.md).

**After pulling changes,** run `pnpm install`, `pnpm infra:up` and `pnpm db:migrate`, then compare `apps/api/.env` with `.env.example`. The API names any missing setting when it starts.

## Commands
| Command | Does |
|---|---|
| `pnpm check` | Everything CI's first job runs: lint, types, unit tests, build, formatting |
| `pnpm test:integration` | Tests against real PostGIS and Redis. Recreates the `nearby_test_1` to `_4` databases, never `nearby` |
| `pnpm photos:approve` | Approve all waiting photos. Local development only |
| `pnpm admin` | Staff app on http://localhost:5180. Needs `pnpm dev` running |
| `pnpm staff:add <email> <moderator or admin>` | Add a staff account or change its role |
| `node infrastructure/benchmarks/journey/run.mjs` | [Load test](infrastructure/benchmarks/journey/README.md) |
| `pnpm format` | Format all files |
| `pnpm infra:down` | Stop the containers and keep the data |

## Layout
| Path | Contents |
|---|---|
| `apps/api` | NestJS API and SQL migrations |
| `apps/mobile` | Expo app: routes in `app/`, everything else in `src/` |
| `apps/admin` | Staff web app: reports, photos, flagged accounts |
| `packages/geo` | Grid that hides exact positions, shared by API and app |
| `packages/contracts` | Zod schemas shared by API and app |
| `packages/config` | Shared TypeScript and ESLint settings |
| `infrastructure` | Docker files and benchmarks |

## Branches
| Branch | Purpose | Receives |
|---|---|---|
| `main` | Production | Pull requests from `qa` |
| `qa` | Testing before release | Pull requests from `dev` |
| `dev` | Finished work, integrated | Pull requests from feature branches |

Start work from `dev` on a branch such as `milestone-2.1-profile`. Changes move `dev` → `qa` → `main`, and CI must pass at each step. Use merge commits between these three branches, not squash, so their histories stay aligned. Nothing deploys automatically yet.

An urgent production fix branches from `main`, then is merged back into `qa` and `dev`.

## Database changes
1. `pnpm --filter @nearby/api db:new --name add_something` creates an empty SQL file in `apps/api/migrations`.
2. Write the SQL by hand, then update `apps/api/src/database/schema` if the API uses those columns.
3. `pnpm test:integration` applies all migrations from zero and compares both.

Never edit a migration that has been merged. Add a new one.

## Rules
- Secrets never go in the repository. `EXPO_PUBLIC_` values are visible to anyone with the app.
- The API validates its settings at start-up and refuses local passwords in production.
- Shared tool versions live in the `catalog` in `pnpm-workspace.yaml`. For Expo packages use `npx expo install`, which picks compatible versions.
- TypeScript stays on 6.0 until typescript-eslint and Expo support 7.

## Troubleshooting
| Problem | Fix |
|---|---|
| App says "Cannot reach the API" | Check that `pnpm dev` is running, that `EXPO_PUBLIC_API_URL` has your current Wi-Fi address, and that a phone is on the same Wi-Fi. Windows Firewall may need to allow Node.js. Then restart `pnpm mobile` |
| Photos cannot be sent | Check `S3_PUBLIC_ENDPOINT` in `apps/api/.env`, restart `pnpm dev`, and allow port 7070 in Windows Firewall |
| Port already in use | Set `NEARBY_PG_PORT`, `NEARBY_REDIS_PORT` or `NEARBY_S3_PORT` before `pnpm infra:up`, and update `apps/api/.env` |
| Changes to `infrastructure/docker/postgres` have no effect | They run only for a new volume. `docker compose -f infrastructure/docker/compose.yaml down -v` recreates it and **erases local data** |
| Editor cannot find `@nearby/contracts` | `pnpm --filter @nearby/contracts build` |
