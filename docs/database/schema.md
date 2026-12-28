# Database Architecture and ER Diagram

Status: approved 28 Dec 2026 · Live schema: [apps/api/migrations](../../apps/api/migrations) · Later features: [deferred-schema.sql](deferred-schema.sql)

Migrations are hand-written SQL and are the source of truth. Integration tests run them from an empty database on every change, check the integrity rules below, and fail if a Drizzle table definition disagrees with the database.

## ER diagram (MVP)
Key columns only.

```mermaid
erDiagram
  users ||--o| user_profiles : has
  users ||--o| user_preferences : has
  users ||--o{ user_photos : has
  users ||--o{ user_interests : picks
  interests ||--o{ user_interests : in
  users ||--o{ auth_sessions : "signs in"
  auth_sessions ||--o| push_tokens : has
  users ||--o{ consents : grants
  users ||--o{ verifications : attempts
  users ||--o| active_sessions : "is nearby via"
  users ||--o{ swipes : makes
  users ||--o{ matches : "user_a / user_b"
  matches ||--|| conversations : opens
  conversations ||--|{ conversation_members : has
  conversations ||--o{ messages : contains
  users ||--o{ blocks : makes
  users ||--o{ reports : files
  reports ||--o{ report_events : "history of"
  reports ||--o{ moderation_actions : leads_to
  users ||--o{ deletion_requests : makes
  staff_users ||--o{ moderation_actions : takes
  users ||--o{ notifications : receives

  users { uuid id PK
    text phone_e164 UK
    date birth_date
    user_status status }
  active_sessions { uuid user_id PK
    geography cell_center
    int radius_m
    intent_array intents
    timestamptz expires_at }
  swipes { uuid swiper_id PK
    uuid target_id PK
    swipe_direction direction }
  matches { uuid id PK
    uuid user_a FK
    uuid user_b FK
    timestamptz ended_at }
  messages { uuid conversation_id PK
    bigint seq PK
    uuid sender_id FK
    uuid client_message_id
    text body }
  reports { uuid id PK
    uuid reporter_id FK
    uuid reported_id FK
    jsonb evidence
    timestamptz due_at }
```
Deferred, in [deferred-schema.sql](deferred-schema.sql): `venues`, `venue_sessions`, `subscriptions`, `payments`.

## Decisions
- **Private and public data are separate.** `users` holds phone and birth date and is never serialised to others. `user_profiles` holds what may be shown.
- **`active_sessions` is unlogged, one row per user.** Its contents stay out of WAL archives and replicas. Ending a session deletes the row, so there is no location history to leak. Disk-level snapshots may still contain its pages, so they are encrypted and short-lived.
- **`geography`, not `geometry`.** Radii are in metres and stay correct as we add cities. GiST-indexed.
- **One `matches` row per pair**, in fixed order (`user_a < user_b`). It stays after unmatching so the pair is not shown again.
- **Messages are numbered per conversation.** `(conversation_id, seq)` gives ordering, paging, gap detection and unread counts. `client_message_id` makes retries safe.
- **`photo_erasures` lists files still to be erased**, filled by a trigger on `user_photos`, so removing a row by any path also removes its files.
- **An under-18 birth date is never stored**, only `users.age_refused_at`.
- **`users` rows become scrubbed tombstones on deletion**; this is the only soft delete. Reports and bans still need something to reference.
- **Two database roles.** `nearby_owner` runs migrations; `nearby_app`, used by the API, can only read and write rows, and cannot alter audit history.
- **`users.return_status` is for deleted accounts only.** It says that the number comes back suspended. See [account deletion](../architecture/security-privacy.md#account-deletion).
- **`blocks.blocked_name` is the name as it was when blocking**, and empty for somebody never met, so blocking an ID tells nothing about it.
- **A hold is not a status.** `users.review_hold_at` hides an account while an urgent report waits, and ending it returns the account to where it was.
- **The verified badge follows the photo.** `user_photos.verified_at` says which photos a selfie was compared with; `user_profiles.verified_at` is what others see.
- **`user_photos.fingerprint`** is a 64-bit summary for finding copies. The photo cannot be rebuilt from it.
- **The API cannot make staff.** On `staff_users` it may only tie an account to its identity at the first sign-in.
- **Closing a chat is atomic.** Sending updates the conversation only `WHERE closed_at IS NULL`, so a message cannot slip in after a block.
- **Reports copy their evidence**, so unmatching or deleting cannot destroy it.

## Creating a match safely
If two people like each other at the same instant, neither transaction can see the other's uncommitted like. We reproduced this: **two likes, no match**. Taking a lock on the pair first gave one match.

```sql
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended(LEAST($me,$them) || ':' || GREATEST($me,$them), 0));
-- re-check: neither has blocked the other, both accounts active
INSERT INTO swipes ... ON CONFLICT DO NOTHING;
-- if they already liked me: insert match, conversation and two members
COMMIT;  -- only then emit socket events and queue push
```
Block and unmatch take the same lock, so a match cannot appear just after a block.

## Retention
These are proposed product defaults, not legal conclusions. Rows marked † wait for the [legal register](../legal/requirements.md). Periods are configuration, never schema or code.

| Data | Kept for |
|---|---|
| Grid cell of an active session | Until the session ends (4 hours at most) |
| OTP challenge | 5 minutes |
| Passes | 30 days, then the person can reappear |
| Likes and matches | Life of the account |
| Messages | Until either account is deleted; † 90 days after unmatch |
| Notifications | 90 days |
| Revoked auth sessions | 90 days |
| Selfie images | Not stored by us; the provider must delete after the check † |
| Reports, evidence, moderation actions | † 1 year after closing |
| Phone keyed hash of deleted accounts | Erased, except † while a suspension or ban stands, a report waits, or the wait after an age refusal runs |
| Processing logs without location | † 1 year |
