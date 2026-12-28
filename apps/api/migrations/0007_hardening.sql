-- What a deleted account leaves behind for the same number, should it come back. The keyed hash is
-- kept only while one of these applies: this column, an undecided report (review_hold_at), or a
-- recent refusal for being under 18 (age_refused_at).
ALTER TABLE users ADD COLUMN return_status user_status CHECK (return_status = 'suspended');
UPDATE users SET return_status = 'suspended' WHERE status = 'deleted' AND phone_hmac IS NOT NULL;

-- The name at the time of blocking, so that the list says nothing about the person afterwards.
-- Null when the two never met.
ALTER TABLE blocks ADD COLUMN blocked_name text;
UPDATE blocks b SET blocked_name = p.display_name FROM user_profiles p WHERE p.user_id = b.blocked_id;
