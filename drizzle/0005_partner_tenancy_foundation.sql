CREATE TABLE IF NOT EXISTS "tenants" (
  "id" text PRIMARY KEY, "slug" text NOT NULL UNIQUE, "display_name" text NOT NULL,
  "tenant_type" text NOT NULL CHECK ("tenant_type" IN ('platform', 'partner')),
  "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'suspended', 'pending')),
  "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS "tenant_domains" (
  "id" text PRIMARY KEY, "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "hostname" text NOT NULL UNIQUE,
  "domain_type" text NOT NULL CHECK ("domain_type" IN ('platform', 'partner_custom', 'partner_subdomain')),
  "is_primary" boolean NOT NULL DEFAULT false, "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tenant_domains_tenant_idx" ON "tenant_domains" ("tenant_id");
CREATE TABLE IF NOT EXISTS "tenant_memberships" (
  "id" text PRIMARY KEY, "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "email" text NOT NULL, "user_id" integer REFERENCES "users"("id") ON DELETE SET NULL,
  "role" text NOT NULL CHECK ("role" IN ('platform_superuser', 'partner_admin', 'sales', 'reservations', 'finance', 'auditor')),
  "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'suspended', 'invited')),
  "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_memberships_tenant_email_uniq" UNIQUE ("tenant_id", "email")
);
CREATE INDEX IF NOT EXISTS "tenant_memberships_user_idx" ON "tenant_memberships" ("user_id");
CREATE TABLE IF NOT EXISTS "tenant_property_entitlements" (
  "id" text PRIMARY KEY, "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "property_id" text NOT NULL REFERENCES "commercial_properties"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'active' CHECK ("status" IN ('active', 'revoked')),
  "approved_by_email" text NOT NULL, "approved_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_property_entitlements_uniq" UNIQUE ("tenant_id", "property_id")
);
CREATE TABLE IF NOT EXISTS "tenant_commission_terms" (
  "id" text PRIMARY KEY, "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "partner_share_pct" double precision NOT NULL CHECK ("partner_share_pct" >= 0 AND "partner_share_pct" <= 100),
  "platform_share_pct" double precision NOT NULL CHECK ("platform_share_pct" >= 0 AND "platform_share_pct" <= 60),
  "effective_from" timestamptz NOT NULL, "effective_to" timestamptz,
  "contract_reference" text NOT NULL, "approved_by_email" text NOT NULL, "approved_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_commission_terms_split_sum_chk" CHECK ("partner_share_pct" + "platform_share_pct" = 100),
  CONSTRAINT "tenant_commission_terms_effective_chk" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from")
);
CREATE INDEX IF NOT EXISTS "tenant_commission_terms_effective_idx" ON "tenant_commission_terms" ("tenant_id", "effective_from");
CREATE TABLE IF NOT EXISTS "tenant_audit_log" (
  "id" text PRIMARY KEY, "tenant_id" text REFERENCES "tenants"("id") ON DELETE SET NULL,
  "actor_email" text NOT NULL, "action" text NOT NULL, "target_type" text NOT NULL,
  "target_id" text NOT NULL, "details_json" text NOT NULL, "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "tenant_audit_log_tenant_created_idx" ON "tenant_audit_log" ("tenant_id", "created_at");

INSERT INTO "tenants" ("id", "slug", "display_name", "tenant_type") VALUES
('tenant-atolldesk-platform', 'atolldesk', 'Atoll Desk', 'platform'),
('tenant-reservationsandsales', 'reservationsandsales', 'Reservations & Sales', 'partner')
ON CONFLICT ("id") DO NOTHING;
INSERT INTO "tenant_domains" ("id", "tenant_id", "hostname", "domain_type", "is_primary") VALUES
('domain-atolldesk-root', 'tenant-atolldesk-platform', 'atolldesk.xyz', 'platform', true),
('domain-reservations-custom', 'tenant-reservationsandsales', 'reservationsandsales.com', 'partner_custom', true),
('domain-reservations-subdomain', 'tenant-reservationsandsales', 'reservationsandsales.atolldesk.xyz', 'partner_subdomain', false)
ON CONFLICT ("hostname") DO NOTHING;
INSERT INTO "tenant_memberships" ("id", "tenant_id", "email", "role", "status") VALUES
('membership-atolldesk-superuser', 'tenant-atolldesk-platform', 'abc@atolldesk.xyz', 'platform_superuser', 'active'),
('membership-reservations-admin', 'tenant-reservationsandsales', 'asif@reservationsandsales.com', 'partner_admin', 'active')
ON CONFLICT ("tenant_id", "email") DO NOTHING;
INSERT INTO "tenant_commission_terms" ("id", "tenant_id", "partner_share_pct", "platform_share_pct", "effective_from", "contract_reference", "approved_by_email", "approved_at")
VALUES ('terms-reservationsandsales-2026-12-01', 'tenant-reservationsandsales', 50, 50, '2026-12-01T00:00:00Z', 'Reservations & Sales agreed 50/50 booking profit margin split', 'abc@atolldesk.xyz', now())
ON CONFLICT ("id") DO NOTHING;
INSERT INTO "tenant_audit_log" ("id", "tenant_id", "actor_email", "action", "target_type", "target_id", "details_json")
VALUES ('audit-initial-reservationsandsales-terms', 'tenant-reservationsandsales', 'abc@atolldesk.xyz', 'commission_terms.created', 'tenant_commission_terms', 'terms-reservationsandsales-2026-12-01', '{"partnerSharePct":50,"platformSharePct":50,"basis":"booking_profit_margin","platformMaximumPct":60,"source":"user-confirmed agreement"}')
ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "tenant_contacts" (
  "id" text PRIMARY KEY,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "channel" text NOT NULL CHECK ("channel" IN ('whatsapp', 'email')),
  "identifier" text NOT NULL,
  "is_primary" boolean NOT NULL DEFAULT false,
  "verified_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_contacts_channel_identifier_uniq" UNIQUE ("channel", "identifier")
);
CREATE INDEX IF NOT EXISTS "tenant_contacts_tenant_idx" ON "tenant_contacts" ("tenant_id");
INSERT INTO "tenant_contacts" ("id", "tenant_id", "channel", "identifier", "is_primary")
VALUES ('contact-reservationsandsales-whatsapp', 'tenant-reservationsandsales', 'whatsapp', '+9609633388', true)
ON CONFLICT ("channel", "identifier") DO NOTHING;
