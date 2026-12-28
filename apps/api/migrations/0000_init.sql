-- Initial schema. Requires PostgreSQL 18+ and PostGIS. Design notes: docs/database/schema.md

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE user_status        AS ENUM ('onboarding','active','suspended','banned','deleted');
CREATE TYPE gender             AS ENUM ('woman','man','nonbinary');
CREATE TYPE intent             AS ENUM ('dating','friendship','conversation');
CREATE TYPE swipe_direction    AS ENUM ('like','pass');
CREATE TYPE photo_status       AS ENUM ('pending','approved','rejected');
CREATE TYPE verification_status AS ENUM ('pending','approved','rejected','expired');
CREATE TYPE match_end_reason   AS ENUM ('unmatched','blocked','account_closed','moderation');
CREATE TYPE message_type       AS ENUM ('text','system');
CREATE TYPE report_status      AS ENUM ('open','in_review','actioned','dismissed');
CREATE TYPE report_reason      AS ENUM ('intimate_imagery','underage','threat_or_violence','harassment',
                                        'impersonation','spam_or_scam','offline_behaviour','other');

-- ---------- Identity (private: never serialised to another user) ----------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  phone_e164    text UNIQUE,                       -- NULL once the account is deleted
  phone_hmac    bytea NOT NULL,                    -- keyed hash; survives deletion for ban evasion checks
  birth_date    date,
  status        user_status NOT NULL DEFAULT 'onboarding',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  CONSTRAINT users_phone_format  CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT users_active_needs_dob CHECK (status <> 'active' OR birth_date IS NOT NULL),
  CONSTRAINT users_deleted_is_scrubbed
    CHECK (status <> 'deleted' OR (phone_e164 IS NULL AND birth_date IS NULL AND deleted_at IS NOT NULL))
);
CREATE INDEX users_phone_hmac_idx ON users (phone_hmac);
-- 18+ depends on the current date, so it is enforced in the service layer, not by CHECK.

CREATE TABLE auth_sessions (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),   -- "sid" claim in the access token
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash       bytea NOT NULL UNIQUE,
  prev_refresh_hash  bytea,                               -- presented again => theft => revoke
  rotated_at         timestamptz,
  device_label       text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  last_used_at       timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL,
  revoked_at         timestamptz
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX auth_sessions_prev_idx ON auth_sessions (prev_refresh_hash) WHERE prev_refresh_hash IS NOT NULL;

CREATE TABLE push_tokens (
  auth_session_id uuid PRIMARY KEY REFERENCES auth_sessions(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fcm_token       text NOT NULL UNIQUE,
  platform        text NOT NULL CHECK (platform IN ('ios','android')),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user_idx ON push_tokens (user_id);

CREATE TABLE consents (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id        uuid NOT NULL REFERENCES users(id),
  purpose        text NOT NULL,          -- 'core_service','location_discovery','selfie_verification',...
  notice_version text NOT NULL,
  granted_at     timestamptz NOT NULL DEFAULT now(),
  withdrawn_at   timestamptz
);
CREATE UNIQUE INDEX consents_one_active ON consents (user_id, purpose) WHERE withdrawn_at IS NULL;

-- ---------- Profile ----------
CREATE TABLE user_profiles (
  user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 30),
  gender       gender NOT NULL,
  bio          text CHECK (char_length(bio) <= 300),
  occupation   text CHECK (char_length(occupation) <= 60),
  show_occupation boolean NOT NULL DEFAULT true,
  verified_at  timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_photos (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  position    smallint NOT NULL CHECK (position BETWEEN 0 AND 5),
  status      photo_status NOT NULL DEFAULT 'pending',
  blurhash    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, position) DEFERRABLE INITIALLY IMMEDIATE   -- deferrable so photos can be reordered
);

CREATE TABLE interests (
  id    smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug  text NOT NULL UNIQUE,
  label text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE user_interests (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  interest_id smallint NOT NULL REFERENCES interests(id),
  PRIMARY KEY (user_id, interest_id)
);

CREATE TABLE user_preferences (
  user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  intents               intent[] NOT NULL CHECK (cardinality(intents) BETWEEN 1 AND 3),
  interested_in         gender[] NOT NULL CHECK (cardinality(interested_in) BETWEEN 1 AND 3),
  age_min               smallint NOT NULL DEFAULT 18,
  age_max               smallint NOT NULL DEFAULT 40,
  visible_to_verified_only boolean NOT NULL DEFAULT false,
  show_online_status    boolean NOT NULL DEFAULT true,
  send_read_receipts    boolean NOT NULL DEFAULT true,
  notify_matches        boolean NOT NULL DEFAULT true,
  notify_messages       boolean NOT NULL DEFAULT true,
  notify_session_expiry boolean NOT NULL DEFAULT true,
  notify_nearby         boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (age_min >= 18 AND age_max BETWEEN age_min AND 100)
);

CREATE TABLE verifications (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('selfie','age')),
  status       verification_status NOT NULL DEFAULT 'pending',
  provider_ref text,                      -- result reference only; no selfie or ID image stored here
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz
);
CREATE INDEX verifications_user_idx ON verifications (user_id, kind, created_at DESC);

-- ---------- Discovery (ephemeral) ----------
-- UNLOGGED: contents are not written to WAL, so they do not reach WAL archives or streaming replicas,
-- and the table is emptied after a crash or restore. Users simply switch Nearby Mode on again.
-- At most one row per user; ending a session deletes the row.
CREATE UNLOGGED TABLE active_sessions (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid NOT NULL DEFAULT uuidv7(),
  cell_center geography(Point,4326) NOT NULL,   -- centre of a ~250 m grid cell, NEVER a device position
  radius_m    integer NOT NULL CHECK (radius_m IN (250,500,1000)),
  intents     intent[] NOT NULL CHECK (cardinality(intents) BETWEEN 1 AND 3),
  started_at  timestamptz NOT NULL DEFAULT now(),
  cell_updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  CHECK (expires_at > started_at AND expires_at <= started_at + interval '4 hours')
);
CREATE INDEX active_sessions_cell_gix   ON active_sessions USING gist (cell_center);
CREATE INDEX active_sessions_expiry_idx ON active_sessions (expires_at);

-- ---------- Swipes and matches ----------
CREATE TABLE swipes (
  swiper_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction  swipe_direction NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (swiper_id, target_id),             -- also prevents duplicate swipes
  CHECK (swiper_id <> target_id)
);
CREATE INDEX swipes_target_idx ON swipes (target_id);
CREATE INDEX swipes_pass_purge_idx ON swipes (created_at) WHERE direction = 'pass';

CREATE TABLE matches (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_a     uuid NOT NULL REFERENCES users(id),
  user_b     uuid NOT NULL REFERENCES users(id),
  shared_intents intent[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  ended_by   uuid REFERENCES users(id),
  end_reason match_end_reason,
  CHECK (user_a < user_b),                        -- canonical order: one row per pair
  CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
  UNIQUE (user_a, user_b)
);
CREATE INDEX matches_user_b_idx ON matches (user_b);

-- ---------- Chat ----------
CREATE TABLE conversations (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  match_id        uuid NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  last_seq        bigint NOT NULL DEFAULT 0,
  last_message_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- Set by unmatch, block and deletion. Sending does UPDATE ... WHERE closed_at IS NULL, so a
  -- message cannot slip in after a block even when both happen at once.
  closed_at       timestamptz
);
CREATE TABLE conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id),
  last_read_seq   bigint NOT NULL DEFAULT 0,      -- unread = last_seq - last_read_seq
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user_idx ON conversation_members (user_id);

CREATE TABLE messages (
  conversation_id   uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  seq               bigint NOT NULL,              -- allocated by UPDATE conversations ... RETURNING last_seq
  sender_id         uuid REFERENCES users(id),    -- NULL for system messages
  client_message_id uuid,                         -- idempotency key for retries
  type              message_type NOT NULL DEFAULT 'text',
  body              text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, seq),
  UNIQUE (conversation_id, sender_id, client_message_id),
  CHECK (type = 'system' OR (sender_id IS NOT NULL AND client_message_id IS NOT NULL))
);

-- ---------- Safety ----------
CREATE TABLE blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX blocks_blocked_idx ON blocks (blocked_id, blocker_id);

CREATE TABLE reports (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  reporter_id     uuid NOT NULL REFERENCES users(id),
  reported_id     uuid NOT NULL REFERENCES users(id),
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  reason          report_reason NOT NULL,
  details         text CHECK (char_length(details) <= 1000),
  evidence        jsonb NOT NULL DEFAULT '{}',    -- snapshot at report time, so unmatch cannot destroy it
  status          report_status NOT NULL DEFAULT 'open',
  due_at          timestamptz,                    -- from the response-time policy in force
  policy_version  text,                           -- which policy version produced due_at
  acknowledged_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  CHECK (reporter_id <> reported_id)
);
CREATE INDEX reports_queue_idx    ON reports (due_at NULLS FIRST, created_at) WHERE status IN ('open','in_review');
CREATE INDEX reports_reported_idx ON reports (reported_id, created_at DESC);

CREATE TABLE staff_users (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  email      text NOT NULL UNIQUE,
  role       text NOT NULL CHECK (role IN ('moderator','admin')),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE moderation_actions (                  -- append-only audit trail
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  staff_id     uuid REFERENCES staff_users(id),    -- NULL = automated rule
  subject_id   uuid NOT NULL REFERENCES users(id),
  report_id    uuid REFERENCES reports(id),
  action       text NOT NULL,                      -- 'warn','suspend','ban','reject_photo','view_evidence',...
  reason       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_actions_subject_idx ON moderation_actions (subject_id, created_at DESC);

-- Full history of a report. Written by trigger so no code path can skip it.
CREATE TABLE report_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id   uuid NOT NULL REFERENCES reports(id),
  from_status report_status,
  to_status   report_status NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX report_events_report_idx ON report_events (report_id, id);

CREATE FUNCTION record_report_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.report_events (report_id, to_status) VALUES (NEW.id, NEW.status);
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.report_events (report_id, from_status, to_status)
    VALUES (NEW.id, OLD.status, NEW.status);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER reports_record_event AFTER INSERT OR UPDATE ON reports
  FOR EACH ROW EXECUTE FUNCTION record_report_event();

-- ---------- Account deletion ----------
-- Three separately tracked stages, because each may follow different rules. What must be retained
-- and for how long is NOT encoded here: it awaits legal review (docs/legal/requirements.md).
CREATE TABLE deletion_requests (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id               uuid NOT NULL REFERENCES users(id),
  requested_at          timestamptz NOT NULL DEFAULT now(),
  execute_after         timestamptz NOT NULL,      -- end of the grace period
  cancelled_at          timestamptz,
  retention_handled_at  timestamptz,               -- stage 1: required records set aside, if any
  content_erased_at     timestamptz,               -- stage 2: photos, messages, swipes
  personal_data_erased_at timestamptz,             -- stage 3: profile, phone, birth date
  policy_version        text,                      -- which retention policy was applied
  CHECK (personal_data_erased_at IS NULL OR
         (retention_handled_at IS NOT NULL AND content_erased_at IS NOT NULL AND policy_version IS NOT NULL)),
  CHECK (cancelled_at IS NULL OR retention_handled_at IS NULL)
);
CREATE UNIQUE INDEX deletion_requests_one_open ON deletion_requests (user_id)
  WHERE cancelled_at IS NULL AND personal_data_erased_at IS NULL;

CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL,
  payload    jsonb NOT NULL DEFAULT '{}',          -- ids only; no message text
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz
);
CREATE INDEX notifications_user_idx ON notifications (user_id, id DESC);

-- ---------- Privileges ----------
-- nearby_app receives ordinary row access through default privileges (infrastructure/docker/postgres).
-- Audit tables are narrowed: moderation actions can be added but not changed, and report events
-- are written only by the trigger.
REVOKE UPDATE, DELETE ON moderation_actions FROM nearby_app;
REVOKE INSERT, UPDATE, DELETE ON report_events FROM nearby_app;
