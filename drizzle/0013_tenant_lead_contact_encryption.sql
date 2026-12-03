ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS contact_ciphertext text;
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS contact_nonce text;
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS contact_auth_tag text;
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS contact_key_id text;
