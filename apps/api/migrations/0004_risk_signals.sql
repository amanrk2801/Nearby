-- Signs that an account may be faking its location or scanning an area. Only what kind and when:
-- never a position or cell. They slow or challenge an account, and never ban it by themselves.
CREATE TABLE risk_signals (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX risk_signals_user_idx ON risk_signals (user_id, created_at DESC);
