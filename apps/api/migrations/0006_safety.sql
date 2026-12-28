-- Hidden until a moderator has looked, because of an urgent report. Not a decision against anyone.
ALTER TABLE users ADD COLUMN review_hold_at timestamptz;

ALTER TABLE user_photos
  -- What the picture looks like, in 64 bits. Copies differ by a few bits even after resizing.
  ADD COLUMN fingerprint bigint,
  -- When a selfie check matched the person to this photo.
  ADD COLUMN verified_at timestamptz;

-- The photos that were compared, so that ones added meanwhile do not become verified.
ALTER TABLE verifications ADD COLUMN photo_ids uuid[] NOT NULL DEFAULT '{}';

-- Staff sign in through the company's identity provider. Its ID for the person is remembered at the
-- first sign-in, so that a re-used email address does not inherit access.
ALTER TABLE staff_users ADD COLUMN oidc_subject text UNIQUE;
-- The API can recognise staff but not create or promote them: that needs the owner's credentials.
REVOKE INSERT, UPDATE, DELETE ON staff_users FROM nearby_app;
GRANT UPDATE (oidc_subject) ON staff_users TO nearby_app;
