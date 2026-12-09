# Atoll Desk — Cloud SQL Recovery, Backup & Rollback Runbook

**Production Instance Identity**: UNVERIFIED — do not run backup, restore, migration, or deployment commands until the live Cloud Run service's `INSTANCE_CONNECTION_NAME` and the GCP project/region/instance have been confirmed. Historical workspace artifacts contain conflicting project/region references.  
**Database**: PostgreSQL; verify the actual database name and connection transport from the deployed service configuration.  
**Baseline Migration Artifact**: `drizzle/0000_atoll_desk_commercial_baseline.sql`

---

## 1. Automated Backups & Point-in-Time Recovery (Gate C)

Before signing off **Gate C (Recovery)** for production workloads:

1. **Automated Daily Backups**:
   * Enable automated backups in Google Cloud SQL Console (or `gcloud sql instances patch`) for `$SQL_INSTANCE` in `$REGION` with a 02:00 UTC (07:00 MVT) window and ≥ 30 retained backups (`--retained-backups-count=30`).
2. **Point-in-Time Recovery (PITR)**:
   * Enable binary/WAL archiving (`--enable-point-in-time-recovery`, `--retained-transaction-log-days=7`) so any accidental commercial or accounting mutation can be restored to the exact second prior to incident.
3. **Monitoring & Alerting**:
   * Configure Cloud Monitoring alerts on:
     * Cloud SQL CPU > 80% / Storage utilization > 80% / Failed connections (`ECONNRESET` / `57P03` sustained > 60s).
     * Application `/api/commercial/health` and `/api/finance/health` returning `ok: false` or HTTP 500/503.
     * Cloud Run deployment or migration exit code ≠ 0.

---

## 2. Isolated-Instance Restoration Test Procedure (Mandatory Before Gate C Sign-Off)

A backup is not verified until restored cleanly into an isolated target:

1. Record pre-backup row counts on `commercial_properties`, `rate_records`, `availability_records`, `commercial_enquiries`, `booking_finance_links`, `journal_entries`, and `audit_events`.
2. Create an on-demand backup (`gcloud sql backups create --instance="$SQL_INSTANCE" --project="$PROJECT_ID"`).
3. Clone or restore that backup into a separate staging/recovery Cloud SQL instance (never overwrite the primary instance in place).
4. Point a staging runtime (`SQL_HOST=/cloudsql/<clone-connection>`, `REQUIRE_POSTGRES=true`) to the restored instance, hit `/api/commercial/health` and `/api/commercial/state`, and verify:
   * `storageBackend === "postgresql"`
   * Row counts and latest `audit_events` / `booking_finance_links` match the pre-backup snapshot.
   * Quote hashes (`quote_version_hash`, `approved_quote_hash`) and `booking_confirmation_ref` remain intact.
5. Record the timestamp, clone instance name, and verification checksum, then decommission the temporary test clone.

---

## 3. Drizzle Migration & Rollback / Forward-Recovery Procedure

* **Forward Migration Rule**: Never run destructive `DROP TABLE` / `DROP COLUMN` changes without taking an on-demand Cloud SQL backup first and verifying row counts. Apply version-controlled SQL under `drizzle/`.
* **Schema Verification**: Confirm all 4 commercial indexes (`availability_prop_room_date_uniq`, `rate_records_prop_room_status_idx`, `commercial_enquiries_contact_hash_idx`, `commercial_enquiries_prop_room_idx`) remain active after every migration.
* **Forward Recovery (Preferred)**: If a migration fails mid-way or introduces an incompatible constraint, write an explicit compensating forward SQL migration (`0001_...`) or restore the pre-migration backup via PITR into a clone, validate, and swap traffic cleanly.
* **Application Rollback**:
  * Cloud Run: Route 100% traffic back to the previous verified Cloud Run revision (`gcloud run services update-traffic ... --to-revisions=<PREV_REV>=100`).
  * Ensure schema changes are backward-compatible (additive columns/indexes) so older application revisions continue reading cleanly during rollback.

---

## 4. Production Outage Handling (Fail-Closed Mode)

With `REQUIRE_POSTGRES=true` (automatic when `NODE_ENV=production` or `K_SERVICE` is set, unless `ALLOW_IN_MEMORY_FALLBACK=true` is explicitly configured for local testing):

* Startup fails fast if an explicit PostgreSQL target is absent. Set `CLOUD_SQL_PROJECT_ID`, `CLOUD_SQL_REGION`, `CLOUD_SQL_INSTANCE` / `INSTANCE_CONNECTION_NAME`, or a reviewed `DATABASE_URL`.
* During transient Cloud SQL cold starts or resets, `withTransientDbRetry` performs bounded exponential backoff (`maxAttempts = 4`, max delay `5000ms`) for transient PG/socket codes (`57P01`, `57P03`, `08006`, `40001`, `ECONNRESET`, `ETIMEDOUT`) and fails cleanly (`HTTP 500`) without writing to or reading from in-memory fallback state.
