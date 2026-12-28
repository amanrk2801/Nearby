-- The interest catalogue. Retire an entry with is_active = false rather than deleting it.
INSERT INTO interests (slug, label) VALUES
  ('coffee', 'Coffee'), ('chai', 'Chai'), ('street-food', 'Street food'), ('cooking', 'Cooking'),
  ('baking', 'Baking'), ('eating-out', 'Eating out'), ('reading', 'Reading'), ('writing', 'Writing'),
  ('poetry', 'Poetry'), ('music', 'Music'), ('live-music', 'Live music'), ('singing', 'Singing'),
  ('playing-music', 'Playing an instrument'), ('dancing', 'Dancing'), ('films', 'Films'),
  ('theatre', 'Theatre'), ('stand-up', 'Stand-up comedy'), ('anime', 'Anime'), ('art', 'Art'),
  ('photography', 'Photography'), ('design', 'Design'), ('fashion', 'Fashion'),
  ('trekking', 'Trekking'), ('cycling', 'Cycling'), ('running', 'Running'), ('gym', 'Gym'),
  ('yoga', 'Yoga'), ('swimming', 'Swimming'), ('cricket', 'Cricket'), ('football', 'Football'),
  ('badminton', 'Badminton'), ('chess', 'Chess'), ('board-games', 'Board games'),
  ('video-games', 'Video games'), ('travel', 'Travel'), ('road-trips', 'Road trips'),
  ('nature', 'Nature'), ('gardening', 'Gardening'), ('dogs', 'Dogs'), ('cats', 'Cats'),
  ('volunteering', 'Volunteering'), ('technology', 'Technology'), ('startups', 'Startups'),
  ('science', 'Science'), ('history', 'History'), ('languages', 'Languages');

-- The keyed hash of a number is erased with the account. It stays only for an account that was
-- suspended, so that deleting it is not a way around the suspension.
ALTER TABLE users ALTER COLUMN phone_hmac DROP NOT NULL,
  ADD CONSTRAINT users_live_has_phone_hmac CHECK (status = 'deleted' OR phone_hmac IS NOT NULL);
CREATE INDEX deletion_requests_due_idx ON deletion_requests (execute_after)
  WHERE cancelled_at IS NULL AND personal_data_erased_at IS NULL;
