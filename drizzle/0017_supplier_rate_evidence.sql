ALTER TABLE rate_records
  ADD COLUMN IF NOT EXISTS supplier_agreement_reference text,
  ADD COLUMN IF NOT EXISTS evidence_json text,
  ADD COLUMN IF NOT EXISTS terms_json text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verified_by_email text;
