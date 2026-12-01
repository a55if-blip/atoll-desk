ALTER TABLE ministry_catalog_staging
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS resort_phone text,
  ADD COLUMN IF NOT EXISTS resort_email text,
  ADD COLUMN IF NOT EXISTS owner_name text,
  ADD COLUMN IF NOT EXISTS management_company text,
  ADD COLUMN IF NOT EXISTS state text;
