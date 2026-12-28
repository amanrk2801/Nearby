-- When an account last gave a birth date under 18. The date itself is not kept.
-- Until the retry period in the API's settings has passed, no other date is accepted.
ALTER TABLE users ADD COLUMN age_refused_at timestamptz;
