CREATE TABLE IF NOT EXISTS tenant_provider_events (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  chat_id text NOT NULL,
  whatsapp_account_id text,
  provider_occurred_at timestamptz,
  received_at timestamptz NOT NULL,
  payload_hash text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_provider_events_provider_event_uniq UNIQUE (provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS tenant_provider_events_tenant_received_idx
  ON tenant_provider_events (tenant_id, received_at);
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS source_event_id text REFERENCES tenant_provider_events(id) ON DELETE SET NULL;
ALTER TABLE tenant_leads ADD COLUMN IF NOT EXISTS provider_received_at timestamptz;
CREATE INDEX IF NOT EXISTS tenant_leads_source_event_idx ON tenant_leads (source_event_id);
