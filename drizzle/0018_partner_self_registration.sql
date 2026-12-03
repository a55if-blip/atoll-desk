ALTER TABLE "tenants"
  ADD COLUMN IF NOT EXISTS "registered_by_uid" text;

CREATE UNIQUE INDEX IF NOT EXISTS "tenants_registered_by_uid_uniq"
  ON "tenants" ("registered_by_uid")
  WHERE "registered_by_uid" IS NOT NULL;
