# API Module Design

Status: approved 28 Dec 2026

## Building an endpoint
Every handler declares its contract once:

```ts
@Post()
@ApiContract({ summary: 'Like or pass', access: 'active', body: swipeRequestSchema, response: swipeResponseSchema })
create(@Body() body: SwipeRequest) { ... }
```
- `access` says who may call it: `public`, `signed-in` (any account that is not banned or deleted) or `active` (finished onboarding, not suspended). It is required, so an endpoint cannot be left open by accident.
- The request is validated against it. Input that is not declared is hidden from the handler.
- The response is filtered by it, so a private field returned by mistake is removed.
- The API documentation is generated from it (`/docs`, not served in production).
- An endpoint without a contract returns 500, so one cannot be forgotten.

Expected failures are thrown as `new AppError('NOT_FOUND', 'Profile not found')`. Everything else becomes `INTERNAL` with a generic message. `AppError` text reaches the client and the log, so it must not contain personal data.

## Conventions
- REST under `/v1`, JSON, bearer access token. OpenAPI is generated from `packages/contracts`.
- Errors: `{ "error": { "code": "NEARBY_INACTIVE", "message": "...", "requestId": "..." } }`, plus `fields` for validation problems. `retryAfterSeconds` is included when waiting helps. The app branches on `code`.
- Lists: `?cursor=&limit=` returning `{ items, nextCursor }`. Discovery uses the served deck instead.
- A profile that is blocked, deleted or not visible always returns the same `404`, so its state cannot be probed.
- Modules call each other's services, never each other's tables. Events such as `match.created` are emitted after commit.

## Modules
| Module | Owns | Depends on |
|---|---|---|
| auth | OTP, tokens, auth sessions | users |
| users | Account state, consent, deletion, export | – |
| profiles | `/me`, onboarding steps, profile, interests, preferences | users, media |
| media | Upload, processing, signed URLs, photo review | users |
| location | Cell validation, travel checks, later live sharing | – |
| discovery | Nearby sessions, deck, later venues | location, profiles, blocks |
| swipes | Like and pass | discovery, matches |
| matches | Match, unmatch | – |
| chat | Conversations, messages, socket gateway | matches |
| blocks / reports | Block, report | matches, chat |
| moderation | Queue, actions, verification results | reports, users |
| notifications | Push, in-app list | – |
| subscriptions | Entitlements (later) | – |

`EntitlementsService.can(user, feature)` exists from the start and allows everything, so adding payments later does not touch feature code.

## Endpoints
| Method and path | Purpose |
|---|---|
| `POST /v1/auth/otp/request` | Send code; same response whether or not the number has an account |
| `POST /v1/auth/otp/verify` | Exchange code for tokens |
| `POST /v1/auth/refresh` · `POST /v1/auth/logout` | Rotate · end session |
| `GET /v1/auth/sessions` · `DELETE /v1/auth/sessions/:id` | List devices · sign one out |
| `GET /v1/me` | Account state, and the onboarding steps still to do |
| `POST /v1/me/birth-date` | Set once; under-18s are refused |
| `GET /v1/me/profile` · `PUT /v1/me/profile` | Own profile · create or replace |
| `GET` and `PUT /v1/me/preferences` · `GET` and `PUT /v1/me/interests` | Who I want to meet · my interests |
| `GET /v1/me/photos` | Own photos with their state, and short-lived links |
| `POST /v1/me/photos/uploads` | Get a signed link to upload to |
| `POST /v1/me/photos/:id/complete` · `PUT /v1/me/photos/order` · `DELETE /v1/me/photos/:id` | Finish · reorder · remove |
| `GET /v1/consent-notice?purpose=` | The current notice and its version, per purpose |
| `GET /v1/me/consents` · `POST /v1/me/consents` · `DELETE /v1/me/consents/:purpose` | List · grant · withdraw |
| `POST /v1/me/verifications` | Start selfie check |
| `POST /v1/me/deletion/code` · `POST /v1/me/deletion` · `DELETE /v1/me/deletion` | Send a code · delete · cancel during grace period |
| `POST /v1/me/export` | Copy my data |
| `GET /v1/interests` | Interest catalogue |
| `PUT /v1/nearby/session` | Start or change Nearby Mode |
| `PATCH /v1/nearby/session/cell` | Update cell |
| `GET /v1/nearby/session` · `DELETE /v1/nearby/session` | Status · stop |
| `POST /v1/nearby/deck` | Next cards (POST because it records them as served) |
| `POST /v1/swipes` | `{ targetId, direction }` returning `{ match: Match or null }` |
| `GET /v1/matches` · `DELETE /v1/matches/:id` | List · unmatch |
| `GET /v1/conversations` | List with unread counts |
| `GET /v1/conversations/:id/messages?beforeSeq=&afterSeq=` | History · catch up after reconnect |
| `POST /v1/conversations/:id/messages` | Send without a socket |
| `POST /v1/blocks` · `DELETE /v1/blocks/:userId` · `GET /v1/blocks` | Block controls |
| `POST /v1/reports` | Report; can also block |
| `GET /v1/notifications` · `POST /v1/notifications/read` | In-app list |
| `PUT /v1/push-token` | Register device |
| `/v1/admin/*` | Staff only, separate login |

### Example: start Nearby Mode
```http
PUT /v1/nearby/session
{ "cell": { "lat": 18.536274, "lng": 73.894479 }, "radiusM": 500, "intents": ["friendship"], "durationMinutes": 120 }

200 { "radiusM": 500, "intents": ["friendship"], "startedAt": "...", "expiresAt": "..." }
422 INVALID_CELL · 422 LOCATION_REJECTED · 403 FORBIDDEN (account not active) · 403 CONSENT_REQUIRED · 429 RATE_LIMITED
```
The coordinates above are illustrative. The response never repeats the cell.

## Realtime (Socket.IO)
WebSocket transport only, which removes the need for sticky sessions. The access token is checked at connection and the socket is dropped when it expires or the account is suspended.

| Direction | Event | Payload |
|---|---|---|
| to server | `message:send` | `conversationId, clientMessageId, body`; acknowledged with `seq, createdAt` |
| to server | `conversation:read` | `conversationId, seq` |
| to server | `typing` | `conversationId` |
| to client | `message:new` | message |
| to client | `conversation:read` | `conversationId, seq` |
| to client | `match:new` / `match:ended` | match / `matchId` |
| to client | `presence` | `matchId, online` (matches only, if enabled) |
| to client | `nearby:expired` | – |

```mermaid
sequenceDiagram
  participant A as Asha's phone
  participant API
  participant DB as PostgreSQL
  participant B as Ravi's phone
  A->>API: message:send (clientMessageId)
  API->>DB: check match is live, take next seq, insert
  DB-->>API: committed, seq 42
  API-->>A: ack seq 42
  alt Ravi is connected
    API->>B: message:new seq 42
  else offline
    API->>B: push "New message" via FCM
  end
  Note over B: On reconnect, fetch afterSeq = last seen
```
PostgreSQL is the record and the socket is only a fast path, so a dropped connection never loses a message. A repeated `clientMessageId` returns the original result. The Redis adapter relays events between API containers.

**Calls later:** a `call` message type plus a hosted WebRTC provider, using the same match check and socket for ringing.

## Initial rate limits
To be tuned in beta.

| Action | Limit |
|---|---|
| OTP request | 1 per 30 s and 5 per day per number; 60 per hour per IP; 1,000 per day in total |
| OTP attempts | 5 per code; 200 per hour per IP |
| Photo uploads | 40 per day |
| Deck | 30 per 10 minutes |
| Likes | 100 per day |
| Messages | 30 per minute; 5 in a row to someone who has never replied |
| Reports | 20 per day; excess is queued, never dropped |
