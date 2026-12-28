-- A photo moves through: row created, uploaded_at set, processed_at set, then approved or rejected.
ALTER TABLE user_photos
  ADD COLUMN uploaded_at      timestamptz,
  ADD COLUMN processed_at     timestamptz,
  ADD COLUMN rejection_reason text
    CHECK (rejection_reason IN ('unreadable','too_small','against_rules')),
  ADD CONSTRAINT user_photos_rejection_has_reason
    CHECK ((status = 'rejected') = (rejection_reason IS NOT NULL)),
  -- Processing removes GPS and other hidden data, so nothing can be approved before it.
  ADD CONSTRAINT user_photos_approved_is_processed
    CHECK (status <> 'approved' OR processed_at IS NOT NULL);
CREATE INDEX user_photos_unprocessed_idx ON user_photos (uploaded_at)
  WHERE processed_at IS NULL AND status = 'pending';

-- Files still to be erased from storage. The trigger fills it in the same transaction that removes
-- the photo, including when an account is erased, so a file cannot be forgotten. Rows go once the
-- files are gone. photo_id is set when the original upload must be erased too.
CREATE TABLE photo_erasures (
  storage_key text PRIMARY KEY,
  photo_id    uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION queue_photo_erasure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.photo_erasures (storage_key, photo_id) VALUES (OLD.storage_key, OLD.id)
  ON CONFLICT (storage_key) DO UPDATE SET photo_id = excluded.photo_id;
  RETURN NULL;
END $$;
CREATE TRIGGER user_photos_queue_erasure AFTER DELETE ON user_photos
  FOR EACH ROW EXECUTE FUNCTION queue_photo_erasure();
