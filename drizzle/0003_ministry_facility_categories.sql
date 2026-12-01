ALTER TABLE ministry_catalog_staging
  ADD COLUMN IF NOT EXISTS facility_type text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS website text,
  ADD COLUMN IF NOT EXISTS registration_number text,
  ADD COLUMN IF NOT EXISTS berths integer,
  ADD COLUMN IF NOT EXISTS source_csv_url text;

CREATE INDEX IF NOT EXISTS ministry_catalog_staging_type_idx
  ON ministry_catalog_staging (facility_type, review_status, last_seen_at DESC);
