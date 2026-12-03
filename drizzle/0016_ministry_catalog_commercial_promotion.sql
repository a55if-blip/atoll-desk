ALTER TABLE ministry_catalog_staging
  ADD COLUMN IF NOT EXISTS commercial_property_id text REFERENCES commercial_properties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promoted_at timestamptz,
  ADD COLUMN IF NOT EXISTS promoted_by_email text,
  ADD COLUMN IF NOT EXISTS promotion_evidence_json text;

CREATE UNIQUE INDEX IF NOT EXISTS ministry_catalog_commercial_property_uniq
  ON ministry_catalog_staging (commercial_property_id)
  WHERE commercial_property_id IS NOT NULL;
