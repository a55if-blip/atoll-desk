CREATE TABLE IF NOT EXISTS tenant_booking_attributions (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id text NOT NULL REFERENCES tenant_leads(id) ON DELETE CASCADE,
  booking_ref text NOT NULL UNIQUE REFERENCES booking_finance_links(booking_ref),
  guest_invoice_usd double precision NOT NULL CHECK (guest_invoice_usd >= 0),
  supplier_payable_usd double precision NOT NULL CHECK (supplier_payable_usd >= 0),
  profit_margin_usd double precision NOT NULL CHECK (profit_margin_usd > 0),
  partner_share_pct double precision NOT NULL CHECK (partner_share_pct >= 0 AND partner_share_pct <= 100),
  platform_share_pct double precision NOT NULL CHECK (platform_share_pct >= 0 AND platform_share_pct <= 60),
  partner_share_usd double precision NOT NULL CHECK (partner_share_usd >= 0),
  platform_share_usd double precision NOT NULL CHECK (platform_share_usd >= 0),
  verification_basis text NOT NULL,
  verified_by_email text NOT NULL,
  verified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_booking_attributions_lead_uniq UNIQUE (lead_id),
  CONSTRAINT tenant_booking_attributions_split_sum_chk CHECK (partner_share_pct + platform_share_pct = 100),
  CONSTRAINT tenant_booking_attributions_margin_split_chk CHECK (abs(partner_share_usd + platform_share_usd - profit_margin_usd) < 0.02)
);
CREATE INDEX IF NOT EXISTS tenant_booking_attributions_tenant_verified_idx
  ON tenant_booking_attributions (tenant_id, verified_at);
