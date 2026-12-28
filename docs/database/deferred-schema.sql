-- Designed but NOT migrated. Each part becomes a migration when its feature is built.
-- The live schema is apps/api/migrations.


CREATE TABLE venues (
  id        uuid PRIMARY KEY DEFAULT uuidv7(),
  name      text NOT NULL,
  category  text NOT NULL,
  city      text NOT NULL,
  location  geography(Point,4326) NOT NULL,       -- public place, so exact is fine
  is_active boolean NOT NULL DEFAULT true
);
CREATE INDEX venues_location_gix ON venues USING gist (location) WHERE is_active;

CREATE UNLOGGED TABLE venue_sessions (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  venue_id   uuid NOT NULL REFERENCES venues(id),
  intents    intent[] NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX venue_sessions_venue_idx ON venue_sessions (venue_id, expires_at);

CREATE TABLE subscriptions (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id            uuid NOT NULL REFERENCES users(id),
  plan               text NOT NULL,
  store              text NOT NULL CHECK (store IN ('app_store','play_store')),
  store_ref          text NOT NULL,
  status             text NOT NULL CHECK (status IN ('active','grace','expired','cancelled')),
  current_period_end timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store, store_ref)
);
CREATE INDEX subscriptions_user_idx ON subscriptions (user_id);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id         uuid NOT NULL REFERENCES users(id),
  subscription_id uuid REFERENCES subscriptions(id),
  store_txn_id    text NOT NULL UNIQUE,
  amount_minor    bigint NOT NULL CHECK (amount_minor >= 0),
  currency        char(3) NOT NULL,
  status          text NOT NULL CHECK (status IN ('succeeded','refunded','failed')),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_user_idx ON payments (user_id, created_at DESC);
