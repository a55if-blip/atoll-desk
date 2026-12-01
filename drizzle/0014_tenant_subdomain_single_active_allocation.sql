DO $$
BEGIN
  IF EXISTS (
    SELECT subdomain_id
    FROM tenant_subdomain_allocations
    WHERE status = 'active'
    GROUP BY subdomain_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate active tenant subdomain allocations exist; reconcile them before applying migration 0014.';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS tenant_subdomain_allocations_one_active_idx
  ON tenant_subdomain_allocations (subdomain_id)
  WHERE status = 'active';
