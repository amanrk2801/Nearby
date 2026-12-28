-- Remembers that someone was told their Nearby session is about to end, so they are told once.
ALTER TABLE active_sessions ADD COLUMN reminded_at timestamptz;
