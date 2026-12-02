# Atoll Desk platform / partner launch runbook

Last updated: 2026-12-02

## Verified deployment state

- Production Cloud Run service: `atoll-desk`, region `us-west1`.
- Production traffic: 100% on revision `atoll-desk-00031-44q`.
- Production revision's legacy Cloud SQL proxy sidecar binds its socket under `/app/cloudsql`; keep `SQL_HOST=/app/cloudsql/<instance-connection-name>` for this service. Do not copy the staging service's `/cloudsql` path into production.
- Production database: PostgreSQL 18 Developer Edition, instance `ai-studio-3ca8daf3`, database `cloud_sql_production_database`.
- Production database health endpoint returned HTTP 200 after the active revision was routed.
- Production public root and `/app` return HTTP 200.
- Staging Cloud Run service: `atoll-desk-staging`, 100% on revision `atoll-desk-staging-00003-qjw`, image tag `partner-candidate-20261201`. The service is IAM-private; use `gcloud run services proxy` for operator checks.
- Staging database has the tenant schema, platform and Reservations & Sales seed tenants, active memberships, and the 50/50 booking-profit-margin split.
- Tenant dashboard routes are registered in the staging deployment. Local integration checks against the staging database passed for platform dashboard, partner dashboard, 50/50 terms, tenant isolation, email verification, and unknown-host denial.

## Production backup

Logical custom-format backups were created through the Cloud SQL SQL Data API proxy before any production schema changes. The newest dump has been restored successfully into an isolated PostgreSQL 18 test database.

- Latest file: `/Users/asifm/.atoll-backups/atoll-production-pre-tenant-rollout-20261201.dump`
- Permissions: mode 0600
- Size: approximately 55 KB
- SHA-256: `b35b55b78fea7f3a8efd82deeaba44bd03f98f894d661d8a2c5edf6963a290c4`
- Restore verification: `pg_restore --list` succeeded; full restore completed in a disposable PostgreSQL 18 container. It contains 18 public tables; the four missing baseline tables are `commercial_properties`, `commercial_enquiries`, `availability_records`, and `rate_records`.
- Earlier verified snapshot: `/Users/asifm/.atoll-backups/production-before-tenant-migrations.dump`, SHA-256 `80ebaffb1160ab0623fa3cd3847406b96bf9d701185f80e397021a6f8931d1ab`.

### Connecting to the Developer Edition database

The instance has no public/private IP and the Cloud SQL Admin backup/export and instance-patch APIs reject Developer Edition operations. Use the SQL Data API proxy mode:

```bash
cloud-sql-proxy --sql-data \
  --sqldata-api-endpoint=sqladmin.googleapis.com \
  --address=127.0.0.1 --port=55439 \
  maldivesagent-72de7-492913:us-west1:ai-studio-3ca8daf3
```

Do not pass `--quota-project` to this proxy invocation: it caused the proxy to construct an invalid duplicated project resource path. The local ADC quota project is already configured.

Use PostgreSQL 18 client tools for backups because the server is PostgreSQL 18.

## Production schema reconciliation

A schema comparison against `drizzle/meta/0000_snapshot.json` found:

- 18 of the 22 baseline tables existed.
- Four baseline tables were missing: `commercial_properties`, `commercial_enquiries`, `availability_records`, and `rate_records`.
- Existing baseline tables had matching columns, foreign keys, and indexes.
- `ai_studio_app_user` has normal DML permissions but no database/schema CREATE privileges.
- `postgres` and `ai_studio_admin` are members of `cloudsqlsuperuser`; the app user is not.

The idempotent reconciliation SQL is `drizzle/repair/0000_reconcile_partial_baseline.sql`. It was applied twice successfully to the restored local production copy. The full Drizzle chain `0001`–`0015` then applied successfully to that copy. A later independent clean PostgreSQL 18 migration run applied all 16 journal entries and verified 39 public base tables, the platform and Reservations & Sales tenants, and 50/50 margin terms. The earlier 50-table count was not reproduced and is no longer an acceptance target; reconcile any table-count discrepancy against `drizzle/meta/0000_snapshot.json` and the full migration journal before rollout.

**Production migration is still pending.** The app user cannot apply DDL. The built-in `postgres` admin password reset has been prepared as a secure local credential but has not been applied; do not attempt migrations using `ai_studio_app_user`.

After admin access is approved and established:

1. Apply `drizzle/repair/0000_reconcile_partial_baseline.sql`.
2. Create `drizzle.__drizzle_migrations` and record the verified 0000 baseline hash/time from `drizzle/meta/_journal.json`.
3. Run `bun run db:migrate` with `SQL_HOST=127.0.0.1`, `SQL_PORT=55439`, `SQL_DB_NAME=cloud_sql_production_database`, `SQL_ADMIN_USER=postgres`, and the secure admin password file.
4. Grant `ai_studio_app_user` DML on the new public tables and set default privileges for future migrations.
5. Verify all 50 tables, migration records, tenant rows, membership rows, domain rows, and 50/50 commission terms.

## DNS and domain verification

- The Cloud DNS zone `atolldesk-xyz` exists in project `maldivesagent-72de7-492913`.
- The production tenant domain rows for `atolldesk.xyz` and `reservationsandsales.atolldesk.xyz` remain unverified until the production challenge flow is completed.
- The staging platform root domain was verified using the application's DNS TXT challenge flow. The TXT record was created at `_atolldesk-verification.atolldesk.xyz`; it is no longer needed for staging after verification and should be cleaned up.
- The partner subdomain's `verified_at` was set only in the staging database for isolated E2E testing. This is not production verification and is not evidence of DNS ownership.
- No production Cloud Run domain mapping or DNS A/AAAA records have yet been created for `reservationsandsales.atolldesk.xyz`.

After production migrations:

1. Use the platform domain challenge endpoint for `atolldesk.xyz` and the partner subdomain.
2. Publish the returned TXT values in Cloud DNS.
3. Verify both domains through the application endpoint.
4. Create the Cloud Run domain mapping for `reservationsandsales.atolldesk.xyz` to the production `atoll-desk` service and publish the returned A/AAAA records.
5. Confirm DNS, TLS, tenant resolution, and partner login.

## Account setup

Firebase email/password and Google providers are enabled. The two real Firebase identities exist:

- `abc@atolldesk.xyz`
- `asif@reservationsandsales.com`

Password-setup and email-verification links were sent to their matching addresses. They must complete those links before real Firebase login will pass the verified-email gate.

## Safety boundaries

- Do not seed fake resorts, rates, availability, leads, or booking data.
- Do not claim live resort availability or rates without verified source data.
- Keep partner data isolated by verified hostname and active membership.
- Keep commission terms based on booking profit margin; Reservations & Sales starts at 50/50 and platform share must not exceed 60%.
- Keep customer-facing WhatsApp/email sends behind human approval.

## Fresh live inventory revalidation — 2026-12-02

The following values were re-read from the active Google Cloud project `maldivesagent-72de7-492913` on 2026-12-02. These live values supersede any older runbook assumptions where they differ:

| Resource | Verified live state |
|---|---|
| Production Cloud SQL `ai-studio-3ca8daf3` | `us-west1`, PostgreSQL 18, **STOPPED** |
| Production automated backups | **Disabled** (`backupConfiguration.enabled=false`) |
| Production PITR | Not enabled / no enabled value reported |
| Staging Cloud SQL `atoll-desk-staging-pg` | `us-west1`, PostgreSQL 16, **RUNNABLE** |
| Staging automated backups | **Disabled** |
| Staging PITR | Not enabled / no enabled value reported |
| Cloud SQL test instance `ai-studio-3ca8daf3-test` | Not found (Cloud SQL API returned 404) |
| Staging Cloud Run | `atoll-desk-staging-00003-qjw`, URL `https://atoll-desk-staging-rhiad5tcea-uw.a.run.app` |
| Production Cloud Run | `atoll-desk-00031-44q`, 100% production traffic per previous live verification |
| Cloud DNS | One public zone, `atolldesk-xyz` for `atolldesk.xyz` |

The Cloud Run inventory also returned `atoll-desk-1`, `atoll-desk-preview`, and `golden-stitch-dashboard` in the same project. These are recorded for ownership/purpose review; this runbook does not delete or modify them. A full Cloud Asset Inventory export was not completed because the `gcloud asset search-all-resources` request did not return usable output in the remote session. No storage bucket was created for an export.

**Release gates:** Do not start the production database, change backup/PITR settings, create a replacement test Cloud SQL instance, or apply migrations as part of this local release task. Those actions can incur cost or change production state. The existing isolated local PostgreSQL 18 restore and migration-chain validation remains the available migration evidence; the claimed Cloud SQL test instance is not present in the live project. Before production work, obtain explicit authorization for any billable instance operation, establish approved secure admin access, and verify a fresh recoverable backup/PITR strategy.

The staging database is PostgreSQL 16, so it is not a version-matched substitute for the PostgreSQL 18 production database. Do not claim staging mirrors production until a PostgreSQL 18 test target is provisioned under an approved cost plan and the migration chain is revalidated there.

## Authenticated staging acceptance harness

`scripts/run-staging-authorization.sh` is a fail-closed harness pinned to the verified staging Cloud Run hostname. It requires a Google-signed Cloud Run invoker ID token in `STAGING_IAM_TOKEN` and separate Firebase ID tokens for the test roles in `STAGING_*_TOKEN`. The test client sends the Cloud Run token in `X-Serverless-Authorization` and preserves the Firebase token in `Authorization`, as supported by the Cloud Run service-to-service authentication contract. See [Google Cloud Run authentication](https://docs.cloud.google.com/run/docs/authenticating/service-to-service).

The script refuses to run if the staging URL is not exact or required credentials/fixtures are absent. It deliberately unsets `STAGING_FINANCE_FIXTURE_JSON`, so it does not create a finance journal as a side effect. The C4b controlled finance-write test remains skipped until a separately approved synthetic fixture and cleanup plan exist. Never manufacture Firebase verification state or mark real identities verified through Admin SDK updates; the actual account owner must complete Firebase's email-verification flow.

Run after obtaining legitimate, short-lived test tokens:

```bash
export STAGING_BASE_URL="https://atoll-desk-staging-rhiad5tcea-uw.a.run.app"
# Export STAGING_IAM_TOKEN and the required STAGING_*_TOKEN values securely.
bash scripts/run-staging-authorization.sh
```

Do not put token values in shell history, source files, logs, commits, or issue comments. This harness only performs the read/authorization checks and deliberately blocked unauthorized-write probes defined in `tests/staging-authorization.test.ts`.

### Additional environment separation and resource inventory

Further read-only checks on 2026-12-02 found:

- **Firebase Auth separation is not in place:** both production `atoll-desk` and staging `atoll-desk-staging` currently set `FIREBASE_PROJECT_ID` and `FIREBASE_AUDIENCE` to `maldives-live-6424`. Treat this as a shared identity boundary, not isolated staging/prod Auth. Do not create test identities or modify verification state in this shared project. A separate staging Firebase project and its own Admin SDK/runtime configuration should be planned before broad staging account tests or production rollout.
- **Cloud Run domain mappings:** `atolldesk.xyz`, `preview.atolldesk.xyz`, `atoll-desk.ai.studio`, and `atoll-desk-1.ai.studio` are mapped. No `reservationsandsales.atolldesk.xyz` mapping was returned. No DNS record for that partner hostname was returned from the `atolldesk-xyz` zone.
- **Artifact Registry:** `atoll-staging` and `cloud-run-source-deploy` Docker repositories exist in `us-west1`.
- **Secret Manager:** secret names were returned for the application and staging SQL passwords, Maps/Gemini keys, and staging TimelinesAI token. Only names were inspected; secret versions and values were not read.
- **Cloud KMS:** the KMS API is not enabled in the project; the inventory command was declined rather than enabling an API or changing the project. No KMS keyring inventory is therefore available.
- **Pub/Sub:** only the four Container Analysis notes/occurrences topics were returned.
- **IAM:** the filtered project IAM query returned an Owner binding for the active operator identity and no explicit `roles/cloudsql.admin` binding. The production Cloud Run service still uses the default Compute Engine service account; staging uses a dedicated `atoll-desk-staging-runtime` service account. Review and narrow the human Owner binding and explicitly assign least-privilege migration access through an approved process before production work.

No IAM, Auth, DNS, Cloud SQL, Secret Manager, KMS, Artifact Registry, or Cloud Run configuration was changed during this inventory. Secret values were never read.

## Superseding live revalidation — 2026-12-02 10:50 UTC

This section supersedes the older live-inventory statements above where they conflict.

- Production Cloud SQL `ai-studio-3ca8daf3` is currently **RUNNABLE**, PostgreSQL 18 Developer Edition. Automated backups and PITR remain disabled; the Cloud SQL Admin backup API remains unsupported for this edition.
- A fresh logical production recovery point was exported at `2026-12-02T10:27:49.296Z` to `gs://atoll-desk-prod-recovery-89965565109/atoll-desk/production/2026-12-02T10-27-49-296Z/database.dump`. SHA-256 was verified on download/read-back; dump generation `1796207269536470`; manifest generation `1796207269928835`; 97 archive entries.
- The complete archive was downloaded to a mode-0600 file on the authorized Mac and restored with PostgreSQL 18.7 into an isolated local database. The restore completed; 18 public tables and 24 database objects were verified. The temporary restore database was dropped, the local dump was removed, and the temporary PostgreSQL server was stopped. This is a verified logical recovery point, not managed PITR.
- Production candidate `atoll-desk-00056-pav` is Ready on image digest `sha256:23775ca2cea314dceda050e9b210d4dadbe49f6cf31c3b1242b572b259b8939c`, tagged `production-recovery-verified`, with **0% traffic** and the one-shot export flag removed. Production traffic remains 100% on `atoll-desk-00031-44q`.
- The production candidate `atoll-desk-00056-pav` root returned HTTP 200; `/api/me` returned HTTP 401 without Firebase authentication. It uses production Firebase project/audience `maldives-live-6424` and has no staging test-auth secret or synthetic verifier.
- Staging candidate `atoll-desk-staging-00021-wey` is Ready on image digest `sha256:575be09c98c50dbe923e21cce51639301ad769a47cbd56264350398f816fc2ab`, tagged `partner-release-candidate`, with **0% traffic**. Staging traffic remains 100% on `atoll-desk-staging-00003-qjw`.
- Staging Firebase Auth is now isolated in project `dddd-ace72`; production remains on `maldives-live-6424`. Nine dedicated synthetic staging identities were verified absent from the production Auth project. No production users or verification states were changed.
- IAM policy review confirmed Firebase Auth viewer grants are separated by runtime: the staging service account is bound only on `dddd-ace72`, and the production service account only on `maldives-live-6424`. Secret Manager accessor bindings are also separated: each runtime can read only its own SQL password secret.
- The deployed staging authorization suite completed **11 passed, 0 skipped, 0 failed**, including a controlled synthetic finance write in the isolated staging database. No production finance fixture was created or written.
- `src/server/readiness.ts` now requires explicit, fresh real-Firebase-token evidence in both directions, in addition to project separation, absence of staging identities in production, and the 11-pass/0-skip staging authorization evidence. It does not infer token acceptance from the synthetic HMAC test suite.
- `scripts/verify-firebase-identity-isolation.mjs` is the dedicated real-token check. It uses IAM-backed signing through the existing staging runtime service account, keeps the short-lived token in memory, requires staging `/api/me` to accept it, and verifies that production Firebase Admin rejects the staging token without sending it to a production API route. It has not yet been executed; the review-panel action remains pending.
- The production recovery gate is verified. The identity-isolation gate remains incomplete until the real Firebase token test passes and its timestamped evidence is installed in the candidate environment. No production traffic shift, DNS mapping, production schema migration, or customer-facing send has occurred. Production data was downloaded only for the authorized restore test; the local dump and temporary restore database were removed afterward.

The PostgreSQL admin password file remains prepared locally with mode 0600 but has not been applied. Production migrations remain a separate gated operation; do not use `ai_studio_app_user` for DDL. The existing production SQL host path under `/app/cloudsql` is intentional for this service and must not be replaced with the staging `/cloudsql` path.
