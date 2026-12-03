CREATE UNIQUE INDEX IF NOT EXISTS "tenant_subdomains_property_uniq"
  ON "tenant_subdomains" ("property_id") WHERE "property_id" IS NOT NULL;
