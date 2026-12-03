CREATE TABLE IF NOT EXISTS "tenant_leads" (
  "id" text PRIMARY KEY,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "source" text NOT NULL,
  "dedupe_key" text NOT NULL,
  "contact_hash" text NOT NULL,
  "resort_code" text NOT NULL,
  "resort_name" text NOT NULL,
  "villa_type" text NOT NULL,
  "check_in" text NOT NULL,
  "check_out" text NOT NULL,
  "missing_fields_json" text NOT NULL,
  "qualified" boolean NOT NULL DEFAULT false,
  "received_at" timestamptz NOT NULL,
  "first_responded_at" timestamptz,
  "response_actor_email" text,
  "booking_status" text NOT NULL DEFAULT 'unconfirmed' CHECK ("booking_status" IN ('unconfirmed', 'confirmed', 'cancelled')),
  "booking_reference" text,
  "booking_profit_margin_usd" double precision CHECK ("booking_profit_margin_usd" IS NULL OR "booking_profit_margin_usd" >= 0),
  "verified_booking_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "tenant_leads_tenant_dedupe_uniq" UNIQUE ("tenant_id", "dedupe_key"),
  CONSTRAINT "tenant_leads_booking_verified_chk" CHECK ("booking_status" <> 'confirmed' OR ("booking_reference" IS NOT NULL AND "verified_booking_at" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "tenant_leads_tenant_received_idx" ON "tenant_leads" ("tenant_id", "received_at");
CREATE INDEX IF NOT EXISTS "tenant_leads_tenant_status_idx" ON "tenant_leads" ("tenant_id", "booking_status");
