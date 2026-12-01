CREATE TABLE IF NOT EXISTS "tenant_subdomains" (
  "id" text PRIMARY KEY,
  "hostname" text NOT NULL UNIQUE,
  "property_id" text REFERENCES "commercial_properties"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'available' CHECK ("status" IN ('available', 'allocated', 'suspended', 'retired')),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tenant_subdomains_status_idx" ON "tenant_subdomains" ("status");

CREATE TABLE IF NOT EXISTS "tenant_subdomain_allocations" (
  "id" text PRIMARY KEY,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "subdomain_id" text NOT NULL REFERENCES "tenant_subdomains"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'revoked')),
  "approved_by_email" text NOT NULL,
  "approved_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "release_basis_json" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tenant_subdomain_alloc_tenant_status_idx" ON "tenant_subdomain_allocations" ("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "tenant_subdomain_alloc_subdomain_idx" ON "tenant_subdomain_allocations" ("subdomain_id");
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_subdomain_one_active_allocation_idx"
  ON "tenant_subdomain_allocations" ("subdomain_id") WHERE "status" = 'active';

CREATE TABLE IF NOT EXISTS "tenant_subdomain_requests" (
  "id" text PRIMARY KEY,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "requested_count" integer NOT NULL CHECK ("requested_count" BETWEEN 1 AND 20),
  "business_reason" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'approved', 'rejected', 'cancelled')),
  "reviewed_by_email" text,
  "reviewed_at" timestamptz,
  "decision_note" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tenant_subdomain_requests_tenant_status_idx" ON "tenant_subdomain_requests" ("tenant_id", "status");

CREATE TABLE IF NOT EXISTS "tenant_performance_snapshots" (
  "id" text PRIMARY KEY,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "period_start" timestamptz NOT NULL,
  "period_end" timestamptz NOT NULL,
  "data_status" text NOT NULL CHECK ("data_status" IN ('verified', 'partial', 'unavailable')),
  "lead_count" integer CHECK ("lead_count" IS NULL OR "lead_count" >= 0),
  "qualified_lead_count" integer CHECK ("qualified_lead_count" IS NULL OR "qualified_lead_count" >= 0),
  "booking_count" integer CHECK ("booking_count" IS NULL OR "booking_count" >= 0),
  "booking_profit_margin_usd" double precision CHECK ("booking_profit_margin_usd" IS NULL OR "booking_profit_margin_usd" >= 0),
  "partner_share_usd" double precision CHECK ("partner_share_usd" IS NULL OR "partner_share_usd" >= 0),
  "response_sla_pct" double precision CHECK ("response_sla_pct" IS NULL OR ("response_sla_pct" BETWEEN 0 AND 100)),
  "source_reference" text,
  "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_performance_period_chk" CHECK ("period_end" > "period_start"),
  CONSTRAINT "tenant_performance_qualified_leads_chk" CHECK ("qualified_lead_count" IS NULL OR "lead_count" IS NULL OR "qualified_lead_count" <= "lead_count")
);
CREATE INDEX IF NOT EXISTS "tenant_performance_tenant_period_idx" ON "tenant_performance_snapshots" ("tenant_id", "period_start");

CREATE TABLE IF NOT EXISTS "tenant_growth_policies" (
  "id" text PRIMARY KEY,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "policy_version" integer NOT NULL CHECK ("policy_version" > 0),
  "criteria_json" text NOT NULL,
  "additional_domains_per_review" integer NOT NULL DEFAULT 1 CHECK ("additional_domains_per_review" BETWEEN 1 AND 20),
  "requires_platform_approval" boolean NOT NULL DEFAULT true,
  "active" boolean NOT NULL DEFAULT true,
  "approved_by_email" text NOT NULL,
  "approved_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_growth_policy_tenant_version_uniq" UNIQUE ("tenant_id", "policy_version")
);
CREATE INDEX IF NOT EXISTS "tenant_growth_policy_tenant_idx" ON "tenant_growth_policies" ("tenant_id", "active");
