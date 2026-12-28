# System Architecture and Project Structure

Status: approved 28 Dec 2026

## System
```mermaid
flowchart LR
  M["Mobile app<br/>Expo + React Native"]
  AD["Admin app<br/>moderation"]
  subgraph AWS["AWS ap-south-1 (Mumbai)"]
    ALB["ALB + WAF"]
    API["API container<br/>NestJS REST + Socket.IO"]
    W["Worker container<br/>same code, BullMQ"]
    PG[("PostgreSQL + PostGIS<br/>source of truth")]
    R[("Redis<br/>presence, limits, queues")]
    S3Q["S3 quarantine"]
    S3P["S3 approved photos"]
    CF["CloudFront<br/>signed URLs"]
  end
  FCM["FCM / APNs"]
  SMS["SMS OTP provider"]
  VER["Selfie and photo checks"]
  M -->|HTTPS + WSS| ALB
  AD -->|HTTPS + SSO| ALB
  ALB --> API
  API --> PG
  API --> R
  R --> W
  W --> PG
  M -->|presigned upload| S3Q
  S3Q --> W
  W --> S3P
  S3P --> CF --> M
  W --> FCM --> M
  API --> SMS
  W --> VER
```
One codebase, two process types. The worker handles photos, push, expiry and deletion so slow jobs cannot delay requests. Both scale by adding containers.

## Who owns which state
| State | Home | If lost |
|---|---|---|
| Accounts, swipes, matches, messages, reports | PostgreSQL (logged, backed up) | Unacceptable |
| Active Nearby sessions | PostgreSQL **unlogged** table | Users switch Nearby on again |
| Online presence, rate limits, served deck, OTP challenges | Redis with TTL | Rebuilt or retried |
| Jobs | BullMQ on Redis, recreated from PostgreSQL state by a sweeper | Delayed |

The brief lists active sessions under both PostgreSQL and Redis. We keep one copy, in PostgreSQL, because eligibility needs joins to blocks, swipes and preferences. A second copy could show someone after they switched off. Expiry is enforced by `expires_at > now()` in the query, so it does not depend on a timer or cleanup job.

## Technology decisions
Versions checked on npm, 28 Dec 2026.

| Area | Choice | Why |
|---|---|---|
| Mobile | Expo SDK 58, React Native 0.88.2, Reanimated 4.7.1 | Versions set by the SDK 58 template; install with `npx expo install`, not npm latest |
| Language | TypeScript 6.0.x | npm latest is 7.1, but typescript-eslint supports only `<6.1` and Expo 58 pins 6.0 |
| API | NestJS 12 (ESM) | Current major |
| Validation | Zod 4 with our own small Nest pipe | `nestjs-zod` 5.6 supports Nest 10–11 only. OpenAPI schemas come from Zod's `z.toJSONSchema` |
| **ORM** | **Drizzle 0.45.x** | See below |
| Realtime | Plain `socket.io` | Sockets only deliver events, so the Nest gateway layer adds nothing |
| Queue | BullMQ with `@nestjs/bullmq` | Uses the Redis we already need |
| Push | `@react-native-firebase/messaging` + `firebase-admin` | One FCM path for both platforms. Needs a development build, not Expo Go |
| Hosting | ECS Fargate, RDS, ElastiCache | No servers or Kubernetes to run |

### Drizzle or Prisma
| | Drizzle 0.45 | Prisma 8 |
|---|---|---|
| Metre-based `geography` | Via `customType` | PostGIS extension documents `geometry` only |
| Index-backed radius in metres | Direct SQL | Docs say `stDistanceSphere` cannot use the GiST index; needs a degree-based prefilter |
| Locks, CTEs, partial indexes | Close to plain SQL | More often drops to raw SQL |
| Main risk | 1.0 is in release candidate; an upgrade is coming | New major version, new contract model |

**Drizzle.** Our two most important operations (discovery and match creation) are SQL-first. We write reviewed SQL migrations and confine Drizzle to repository classes, which limits the cost of the 1.0 upgrade.

**To confirm in Phase 1:** RDS Mumbai offers PostgreSQL 18 with PostGIS 3.6. If not, use 17 and generate UUIDv7 in the application; nothing else in the schema needs 18.

## Monorepo
Your structure, with these changes: a `worker` entry point, `media` and `moderation` modules, and `contracts` merged with `validation`, since Zod schemas are the contracts.

```text
nearby-social/
├── apps/
│   ├── mobile/
│   │   ├── app/                 # Expo Router routes only
│   │   │   ├── (auth)/          # welcome, phone, code
│   │   │   ├── (onboarding)/    # profile, photos, interests, intent, consent
│   │   │   ├── (tabs)/          # nearby, matches, profile
│   │   │   ├── chat/[id].tsx
│   │   │   └── settings/        # privacy, notifications, safety, account
│   │   └── src/                 # features, components, services, store, theme
│   ├── api/
│   │   ├── src/
│   │   │   ├── main.ts          # HTTP + sockets
│   │   │   ├── worker.ts        # queues + schedules
│   │   │   ├── modules/         # see docs/api/modules.md
│   │   │   ├── common/          # guards, pipes, error filter, logging
│   │   │   ├── config/          # env parsed by Zod; refuses to boot if invalid
│   │   │   └── database/        # Drizzle schema, client
│   │   ├── migrations/
│   │   └── test/
│   └── admin/                   # minimal moderation queue, before beta
├── packages/                    # api-client, geo and constants are added when first needed
│   ├── contracts/               # Zod request/response/socket schemas + types
│   ├── api-client/              # typed client built from contracts
│   ├── geo/                     # grid snapping, shared and tested
│   ├── constants/
│   └── config/                  # tsconfig, eslint, prettier
├── infrastructure/{docker,deployment}/
└── docs/{architecture,database,api,product}/
```
Rules: `contracts` never imports from `api`, so database models cannot reach the app. Responses are parsed through their contract before sending, which strips unlisted fields. Server data lives in TanStack Query; Zustand holds only local UI state. The API client lives in `apps/mobile/src/services` until the admin app needs it too.

## Mobile design direction
- Three tabs: **Nearby**, **Matches**, **Profile**. Notifications and settings sit under Profile.
- Nearby has three states: *off* (one large switch, duration, radius, intent), *on* (card deck with a countdown and an always-visible off switch), and *empty*. Empty is designed first because early users will see it often. It says plainly that nobody eligible is nearby and offers a wider radius.
- Cards lead with the photo, then name and age, shared intents, distance band, verified badge and shared interests.
- Deep indigo surfaces with marigold as the only accent, used for the one main action or a live state; light and dark themes follow the phone. Headings use Baloo 2 and text uses Mukta: both include Devanagari, so Marathi and Hindi need no new fonts.
- The welcome grid shows the idea behind the app: people appear as lit cells, never as pins. It stays still when the phone asks for reduced motion.
- The app icon and splash image are provisional.
- Block and report are always at most two taps away.

## Operations
- Environments: local (Docker Compose), staging, production, in separate AWS accounts. Seed scripts refuse to run in production.
- Secrets in AWS Secrets Manager; GitHub Actions deploys with OIDC, with no stored AWS keys.
- CI: lint, types, unit tests, integration tests on real PostGIS and Redis, migration check, image build.
- JSON logs. Request lines hold only ID, method, path, status and duration: no headers, bodies, query strings or IP addresses.
- Database, JSON and validation errors are logged without their text, because it quotes user data. Drizzle, for example, puts query parameters in its messages.
- As a backstop, known secret field names are redacted and text that looks like a phone number, email, token or coordinate pair is masked. This catches slips; it does not make logging personal data acceptable. Names and message text cannot be recognised by pattern.
