CREATE TABLE IF NOT EXISTS ministry_catalog_staging (
  source_id text PRIMARY KEY,
  property_name text NOT NULL,
  location text NOT NULL,
  beds integer,
  rooms integer,
  operating_status text NOT NULL,
  operator text NOT NULL,
  source_url text NOT NULL,
  source_name text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL,
  review_status text NOT NULL DEFAULT 'pending_review',
  raw_record jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS ministry_catalog_staging_review_idx
  ON ministry_catalog_staging (review_status, last_seen_at DESC);
