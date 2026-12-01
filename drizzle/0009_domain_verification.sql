ALTER TABLE "tenant_domains"
  ADD COLUMN IF NOT EXISTS "verification_token_hash" text,
  ADD COLUMN IF NOT EXISTS "verification_requested_at" timestamptz;
