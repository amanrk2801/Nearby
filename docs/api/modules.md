# API Module Design

Status: approved 28 Dec 2026

## Building an endpoint
Every handler declares its contract once:

```ts
@Post()
@ApiContract({ summary: 'Like or pass', access: 'active', body: swipeRequestSchema, response: swipeResponseSchema })
create(@Body() body: SwipeRequest) { ... }
```
- `access` says who may call it: `public`, `signed-in` (any account that is not banned or deleted), `active` (finished onboarding, not suspended) or `staff` (a staff account, which is separate from app accounts). It is required, so an endpoint cannot be left open by accident.
- The request is validated against it. Input that is not declared is hidden from the handler.
- The response is filtered by it, so a private field returned by mistake is removed.
- The API documentation is generated from it (`/docs`, not served in production).
- An endpoint without a contract returns 500, so one cannot be forgotten.

Expected failures are thrown as `new AppError('NOT_FOUND', 'Profile not found')`. Everything else becomes `INTERNAL` with a generic message. When no database connection is free in time the answer is `503 UNAVAILABLE` with `Retry-After`. `AppError` text reaches the client and the log, so it must not contain personal data.

## Conventions
- REST under `/v1`, JSON, bearer access token. OpenAPI is generated from `packages/contracts`.
- Errors: `{ "error": { "code": "NEARBY_INACTIVE", "message": "...", "requestId": "..." } }`, plus `fields` for validation problems. `retryAfterSeconds` is included when waiting helps. The app branches on `code`.
- Lists: `?cursor=&limit=` returning `{ items, nextCursor }`. Discovery uses the served deck instead.
- A profile that is blocked, deleted or not visible always returns the same `404`, so its state cannot be probed.
- Answers are never cached: `Cache-Control: no-store` on everything, because phones and browsers may otherwise keep them on disk.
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
| chat | Conversations, messages | matches |
| realtime | Socket, presence, events between containers | auth, matches |
| verification | Selfie check, badge | users, media |
| export | Everything kept about one person | all of them, read only |
| safety | Block, report, evidence | matches, chat |
| moderation | Staff queue, decisions, what follows from them | reports, users |
| notifications | Push, in-app list | – |
| subscriptions | Entitlements (later) | – |

`EntitlementsService.can(user, feature)` exists from the start and allows everything, so adding payments later does not touch feature code.

## Endpoints
| Method and path | Purpose |
|---|---|
| `POST /v1/auth/otp/request` | Send code and return a challenge ID, needed to verify; same response whether or not the number has an account |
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
| `GET` and `PATCH /v1/me/settings` | Online status, read receipts, which pushes to get, whether only verified people see me |
| `GET /v1/consent-notice?purpose=` | The current notice and its version, per purpose |
| `GET /v1/me/consents` · `POST /v1/me/consents` · `DELETE /v1/me/consents/:purpose` | List · grant · withdraw |
| `GET` and `POST /v1/me/verification` | State of my badge · start a selfie check |
| `POST /v1/me/deletion/code` · `POST /v1/me/deletion` · `DELETE /v1/me/deletion` | Send a code · delete · cancel during grace period |
| `POST /v1/me/export/code` · `POST /v1/me/export` | Send a code · everything kept about me |
| `GET /v1/interests` | Interest catalogue |
| `PUT /v1/nearby/session` | Start or change Nearby Mode |
| `PATCH /v1/nearby/session/cell` | Update cell |
| `GET /v1/nearby/session` · `DELETE /v1/nearby/session` | Status · stop |
| `POST /v1/nearby/deck` | Next cards (POST because it records them as served) |
| `POST /v1/swipes` | `{ targetId, direction }` returning `{ match: Match or null }` |
| `GET /v1/matches` · `GET /v1/matches/:id` | List with last message and unread count · one match |
| `GET /v1/matches/:id/profile` · `DELETE /v1/matches/:id` | Full profile · unmatch |
| `GET /v1/conversations/:id/messages?beforeSeq=&afterSeq=` | History · catch up after reconnect |
| `POST /v1/conversations/:id/messages` | Send |
| `POST /v1/conversations/:id/read` | Mark read up to `seq` |
| `POST /v1/blocks` · `DELETE /v1/blocks/:userId` · `GET /v1/blocks` | Block controls |
| `POST /v1/reports` | Report; can also block |
| `GET /v1/notifications` · `POST /v1/notifications/read` | In-app list |
| `PUT /v1/push-token` | Register device |
| `GET /v1/admin/me` | Who I am. Everything under `/v1/admin` is for staff only |
| `GET /v1/admin/reports?skip=` · `GET /v1/admin/reports/:id` | Queue, frequent reporters last · one report with its evidence; opening it is recorded |
| `POST /v1/admin/reports/:id/decision` | `dismiss`, `warn`, `suspend` or `ban`, with a reason |
| `GET /v1/admin/accounts/flagged` · `GET /v1/admin/accounts/:id` | What automatic checks noticed · one account; opening it is recorded |
| `POST /v1/admin/accounts/:id/actions` | As above, and `release` or `unsuspend` |
| `GET /v1/admin/photos` · `POST /v1/admin/photos/:id/decision` | Photos to check, with copies · `approve` or `reject`; an approved one can still be rejected |

### Example: start Nearby Mode
```http
PUT /v1/nearby/session
{ "cell": { "lat": 18.536274, "lng": 73.894479 }, "radiusM": 500, "intents": ["friendship"], "durationMinutes": 120 }

200 { "radiusM": 500, "intents": ["friendship"], "startedAt": "...", "expiresAt": "..." }
422 INVALID_CELL · 422 LOCATION_REJECTED · 403 FORBIDDEN (account not active) · 403 CONSENT_REQUIRED · 429 RATE_LIMITED
```
The coordinates above are illustrative. The response never repeats the cell.

## Realtime (Socket.IO)
The phone writes everything over REST. The socket brings events to phones; the only thing a phone sends over it is "I am typing". One way to write means one place for rate limits, checks and retries.

Path `/v1/realtime`, WebSocket transport only, which removes the need for sticky sessions. The access token is checked at connection. The socket closes when the token expires, at once on sign-out or deletion, and within 30 seconds for any other change to the account.

| Direction | Event | Payload |
|---|---|---|
| to server | `typing` | `conversationId` |
| to client | `message:new` | message |
| to client | `conversation:read` | `conversationId, userId, seq` |
| to client | `typing` | `conversationId` |
| to client | `presence` | `userId, online` (matches only) |
| to client | `match:new` · `match:ended` | `matchId` |
| to client | `nearby:expired` | – |

```mermaid
sequenceDiagram
  participant A as Asha's phone
  participant API
  participant DB as PostgreSQL
  participant W as Worker
  participant B as Ravi's phone
  A->>API: POST messages (clientMessageId)
  API->>DB: check match is live, take next seq, insert
  DB-->>API: committed, seq 42
  API-->>A: 201, seq 42
  API-->>B: message:new seq 42, if connected
  API->>W: queue a push
  W-->>B: "New message", unless online, already read or switched off
  Note over B: On reconnect or a gap in seq, fetch afterSeq = last seen
```
- **PostgreSQL is the record** and the socket is only a fast path, so a dropped connection never loses a message. `seq` has no gaps in a conversation, so the phone notices anything it missed.
- **Sending again is safe.** A repeated `clientMessageId` returns the first result. Unsent messages are kept in the app's memory and go out when the connection returns; closing the app drops them.
- **Several API containers** share events over one Redis channel, `realtime`. We use this instead of the Socket.IO Redis adapter because the worker and plain services publish too.
- **Online and read receipts work both ways.** Someone who hides theirs does not see other people's.
- **Pushes never contain names or message text.** The worker decides whether to send at the last moment. Until Firebase is set up (D4, D5), `PUSH_SENDER` is `none`, or `development` to write them to the log.

**Calls later:** a `call` message type plus a hosted WebRTC provider, using the same match check and socket for ringing.

## Initial rate limits
To be tuned in beta.

| Action | Limit |
|---|---|
| OTP request | 1 per 30 s and 5 per day per number; 60 per hour per IP; 1,000 per day in total for known numbers, and as many for new ones |
| OTP attempts | 5 per code; 200 per hour per IP |
| Changing cell | Once per 5 minutes, 40 cells per day |
| Photo uploads | 40 per day |
| Deck | 30 per 10 minutes; 5 for an account that looks like it is scanning |
| Likes | 100 per day |
| Messages | 30 per minute; 5 in a row to someone who has never replied |
| Selfie checks | 5 per day |
| Reports | 20 per day; excess is queued, never dropped |
