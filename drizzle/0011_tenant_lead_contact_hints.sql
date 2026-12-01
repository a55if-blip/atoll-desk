ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS masked_phone text;
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS masked_email text;
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS country text;
