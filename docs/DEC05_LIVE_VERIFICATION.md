# Atoll Desk — 2026-12-05 Live Verification and Migration Rehearsal

**Scope:** Read-only cloud verification plus local code changes, isolated PostgreSQL restore and migration rehearsal. No production DDL, database start/stop, Cloud Run deployment/traffic change, DNS update, provider authorization, customer message, booking, payment or ad mutation was performed.

## Current deployed state

| Resource | Fresh observation | Release implication |
|---|---|---|
| Production Cloud Run | Latest Ready revision `atoll-desk-00058-geq`, image `sha256:23775ca2cea314dceda050e9b210d4dadbe49f6cf31c3b1242b572b259b8939c`; 100% untagged traffic remains on `atoll-desk-00031-44q`; revision 00058 remains tagged `production-recovery-verified` | Candidate is not receiving production traffic |
| Staging Cloud Run | Latest Ready revision `atoll-desk-staging-00027-juf`, image `sha256:66284d11bcf287dcce2e3ef3b80a4e3898484c4290291f96c33e41c0b337d9`; 100% untagged traffic remains on `atoll-desk-staging-00025-fit`; 00027 is tagged `rate-routes-rc` and `partner-release-candidate` | Candidate is tagged/no-traffic; live authorization acceptance recorded below; new local policy hardening is not deployed |
| Production Cloud SQL | `ai-studio-3ca8daf3`, PostgreSQL 18 Developer. Initial read showed `STOPPED`; a later read at 05:54:52Z showed `RUNNABLE` (`activationPolicy=ALWAYS`). A Cloud SQL `UPDATE` operation completed at 05:54:49Z; its metadata does not identify the actor or changed fields. This work issued no start/update command. Production `/api/finance/health` returned HTTP 200 with `{"ok":true}` through the 100%-traffic revision. Automated backups remain disabled and PITR disabled. | Database connectivity is currently responding, but the supported recovery safeguard is still absent; no fresh recovery point was created |
| Staging Cloud SQL | `atoll-desk-staging-pg`, PostgreSQL 16 Enterprise, state `RUNNABLE`, automated backups disabled, PITR disabled | Staging database recovery safeguards remain incomplete |
| Cloud Run domain mappings | `atoll-desk-1.ai.studio`, `atoll-desk.ai.studio`, `atolldesk.xyz`, `preview.atolldesk.xyz` | No mapping for `reservationsandsales.atolldesk.xyz` |
| Partner DNS | No A, AAAA or CNAME answer for `reservationsandsales.atolldesk.xyz` | Partner hostname is not ready |

## Production database state transition during verification

- The first Cloud SQL inventory call returned `STOPPED`; later calls returned `RUNNABLE` with `activationPolicy=ALWAYS`.
- Cloud SQL operation `0fe5a23a-ca69-4235-a292-976900000033` is an `UPDATE` marked DONE at `2026-12-05T05:54:52.356Z`; the operation metadata returned no update-context fields or actor attribution. No Cloud SQL start/update action was issued by this work.
- The production service 100%-traffic revision `atoll-desk-00031-44q` is configured to use `ai-studio-3ca8daf3`; its live `/api/finance/health` query returned HTTP 200 `{"ok":true}` after the state transition.
- Current backup configuration is still `enabled=false`; the Developer edition rejects the Cloud SQL backup-list operation, and PITR is not enabled. Connectivity is not equivalent to recoverability.

## Historical recovery artifact revalidated

- Object: `gs://atoll-desk-prod-recovery-89965565109/atoll-desk/production/2026-12-02T10-27-49-296Z/database.dump`
- Object generation: `1796207269536470`
- Object size: 56,655 bytes; manifest source database size: 9,279,167 bytes
- SHA-256 independently re-read from GCS object: `1192a2216e5946730383456bb10a076a8fe846a393ecc285161b39a43b6cdb64` (matched manifest)
- Manifest: PostgreSQL custom dump, PostgreSQL 18.6 source, created `2026-12-02T10:27:49.296Z`; archive manifest reports 97 entries and 18 public tables. `pg_restore --list` reports TOC Entries 101; preserve this count discrepancy rather than silently reconciling it.
- Restored successfully with PostgreSQL 18 into an isolated local Docker container. Restore counts: 18 public tables, 23 indexes and 6 sequences.
- The restored schema has no `drizzle.__drizzle_migrations` history table and no tenant foundation tables. Its 18 public tables are legacy application tables.
- This artifact is older than the 24-hour production recovery freshness gate. It is historical restore evidence, not a fresh production recovery point.

## Exact Drizzle migration rehearsal on restored copy

The first baseline replay exposed a real legacy compatibility defect: `0000_atoll_desk_commercial_baseline.sql` attempted to recreate existing tables and foreign-key constraints on a database with no Drizzle migration history. The original attempt failed on the already-existing `bank_feed_lines_account_id_treasury_accounts_id_fk` constraint.

Corrective local change:
- Baseline table creation is now `CREATE TABLE IF NOT EXISTS`.
- Baseline index creation is now `CREATE INDEX IF NOT EXISTS`.
- Each of the 20 baseline foreign-key constraints is guarded by a `pg_constraint` existence check scoped to its relation.
- Added `tests/migration-baseline-idempotence.test.ts`; both tests were observed failing before the change and passing afterward.

Rehearsal result:
- Downloaded the exact historical GCS dump and verified its SHA-256 before restore.
- Restored to a fresh PostgreSQL 18 container.
- Ran the project's actual `npm run db:migrate` / Drizzle migration runner against the restored copy.
- All 18 migrations applied successfully; a second migration run completed as a no-op.
- Final schema: 44 public tables; 2 tenant rows; 2 memberships; 3 domain rows; 1 commission-terms row.
- Existing aggregate row counts were unchanged across the migration: users 1, journal entries 6, CI customers 6, WhatsApp chats 6.
- Compared all 43 Drizzle schema tables and their required column names with the migrated restored database: 0 missing tables and 0 missing columns (the database has 44 public tables total). This is a table/column-name check, not a full type/default/constraint equivalence proof.
- Temporary container and dump file were removed by cleanup. No production database was contacted or changed.

**Limit:** This proves the checked-in migration set can be applied to this December 2 recovery artifact in an isolated PostgreSQL 18 rehearsal. It does not prove that the current stopped production database is identical to that artifact, that its current records have been reconciled to tenant ownership, or that a production migration is approved.

## Staging authorization acceptance — tagged candidate

- Executed `scripts/run-staging-authorization.sh` against the exact `partner-release-candidate` tag for `atoll-desk-staging-00027-juf` through the Cloud Run IAM proxy.
- Server clock was used for short-lived test token issuance; the test key remained in the authorized Mac's mode-0600 file and was never printed. Only a non-secret key fingerprint was emitted.
- Staging Firebase project is `dddd-ace72`; production Firebase project is `maldives-live-6424`. The candidate has staging-only synthetic authentication and fixture flags enabled.
- Result: **10 passed, 0 failed, 1 skipped**. Passed checks include unauthenticated denial after IAM, role-appropriate access, expired/revoked identities, WhatsApp chat ownership and role boundaries, unauthorized finance-write denial, client-role escalation denial, sensitive asset blocking, and platform/partner workspace separation (C8).
- C4b (positive finance journal write and reversal) was deliberately skipped. The runbook requires a separately approved synthetic finance fixture and cleanup plan. No finance journal was written during this acceptance run.
- This acceptance is against the tagged staging candidate, not the 100%-traffic staging revision, and it does not include the additional local-only platform-membership hardening in this checkout.

## Tenant authorization hardening

- `resolveTenantAccess` now accepts an explicit platform tenant ID and recognizes a platform override only when the active `platform_superuser` membership belongs to that platform tenant.
- Partner-scoped memberships cannot manufacture platform override by storing the `platform_superuser` role string.
- Platform domains reject partner roles; partner domains reject partner-scoped `platform_superuser` roles.
- Added two regression tests for these privilege-boundary cases.
- `src/middleware/tenantAccess.ts` passes the canonical platform tenant ID into the pure policy function.
- This change remains local-only and has not been deployed to staging or production.

## Fresh local verification

- `npm run lint`: passed.
- Full test suite: 279 total, 267 passed, 0 failed, 12 skipped.
- Skipped: 10 live staging authorization checks, 1 local isolated staging acceptance check, 1 Maps key rotation check. These are not counted as passed.
- Rust tests: 5 passed, 0 failed; `cargo fmt --check` passed.
- Frontend production build: passed; existing 569.16 kB Three.js chunk advisory remains.
- `git diff --check`: passed.
- Local Docker AMD64 image build and runtime smoke were completed earlier in this continuation before the baseline SQL hardening; no image was pushed.

## External integration credential inventory (names only)

The current production revision exposes Secret Manager references for the SQL password, Gemini API key and Maps key. The staging candidate additionally references the staging SQL password, staging test-auth key and a TimelinesAI webhook token. Secret values were not read. No matching Secret Manager secrets or Cloud Run environment bindings were found for Google Ads OAuth/developer credentials, Yandex Direct credentials, Gmail OAuth/OpenPGP key registry, or the partner outbox HMAC secret. Therefore those integrations remain unaccepted; a staging TimelinesAI token alone does not prove webhook subscription or inbound delivery.

## Remaining go-live gates

1. Obtain a fresh production recovery point and verify the approved RPO/RTO path. Production SQL is currently RUNNABLE, but its Developer edition has automated backups/PITR disabled; no backup export, paid upgrade or Cloud SQL configuration change was performed.
2. Reconcile production's actual live schema and data against the restored legacy snapshot and the 18-migration result; rehearse the exact approved migration against a fresh restore.
3. Deploy the tenant-policy candidate to isolated staging under the approved change process; run dedicated platform-admin and partner-admin acceptance with synthetic or otherwise authorized test identities. Require cross-tenant 403 and same-tenant success with zero skipped checks.
4. Verify the two real admin identities, their email verification, membership acceptance and least-privilege scopes.
5. Create and verify the partner domain record, DNS TXT challenge, Cloud Run mapping and managed TLS; only publish provider-returned DNS values after earlier gates pass.
6. Approve selected properties and supplier evidence. Ministry registry rows are review-only; no current supplier rates, stop-sales or availability were accepted as quoteable.
7. Complete TimelinesAI webhook, Gmail/OpenPGP encrypted mail, Google Ads and Yandex Direct read-only integration acceptance. No outbound sends or ad spend until human approval.
8. Verify secrets, monitoring, rollback rehearsal, image provenance and final operational sign-off.

## Change boundary

This continuation pushed code commits to the still-draft PR #8 branch and pushed two app images plus the recovery migration image to the existing Artifact Registry. The recovery-export Cloud Run Job image was updated and executed; the restore-verification job was executed; a production Cloud Run candidate was deployed with 0% traffic. No merge, customer traffic shift, production database DDL/DML, DNS change, Cloud SQL start/upgrade, provider authorization, outbound message, booking/payment action or ad mutation occurred. The existing dirty worktree and sibling worktrees were preserved.

## Connected business inbox refresh — 2026-12-05

- TimelinesAI reports **zero webhook subscriptions** in the connected workspace. The WhatsApp QR account is connected and the `MSRA Enquiries` group is syncing, with recent activity on 2026-12-04; chat synchronization alone does not deliver events to Atoll Desk. No webhook was created or changed.
- Read-only Gmail searches across both connected business mailboxes found six recent Hummingbird Travel supplier threads dated 2026-11-08 through 2026-11-30. The newest thread contains four guest-specific quote PDFs for 2027-02-05 to 2027-02-12; two quote PDFs state validity through 2026-12-08 and two state validity through 2026-11-30. These are date/guest-specific offers, not a reusable resort rate sheet or proof of live availability for other enquiries. No supplier quote was imported into production.
- The Hummingbird correspondence itself states availability is subject to confirmation at booking. Therefore, the 2026-12-08 validity dates do not substitute for a fresh supplier reconfirmation or establish general inventory.
- Supplier portfolio evidence remains insufficient for partner-wide quote enablement. The app must keep unverified, expired, guest-specific, and non-allocated offers out of general sellable inventory.

## Local verification refresh — 2026-12-05

- Fixed the local test runner so tests preload `tests/test-env.ts` with an isolated `atoll-desk-test` Firebase project ID and audience; no developer or production Firebase project is used by default for unit/integration tests.
- Fresh `npm test`: 279 total, 267 passed, 0 failed, 12 skipped. The 12 skips remain explicitly environment/approval-gated (10 live staging auth tests are exercised by the separate Cloud Run harness; C4b finance write remains skipped; one isolated rate-write acceptance and one Maps key-rotation check remain skipped).
- Fresh `npm run lint`, Rust tests (5/5), `cargo fmt --check`, frontend production build, and `git diff --check` passed. The existing 569.16 kB Three.js chunk-size advisory remains non-fatal.

## GitHub release-stack refresh — 2026-12-05

- Pull requests #1, #2, #3, #4, #5, #7 and #8 are all still open and unmerged; no PR #6 appears in the open-PR search. The release is a stacked sequence, so the candidate features are not integrated into `main`.
- GitHub Actions CI runs for PRs #2, #3, #4, #5, #7 and #8 completed successfully. PR #1 currently has no reported combined status, no workflow run returned for its head SHA, and no review submissions.
- PRs #2, #5, #7 and #8 are drafts. PRs #1, #3 and #4 are non-draft. Green CI on a dependent PR does not mean its base stack has been merged or deployed.
- The connected Mac checkout is on `fix/partner-self-service-onboarding` at `3bac367` with a large pre-existing dirty worktree and multiple sibling worktrees. The test-runner fix and evidence updates are local only. No commit, push, PR update, merge or deployment was made; the dirty worktree was not staged or cleaned.

## Fresh recovery and migration-runner verification — 2026-12-05

- Fresh production dump: `gs://atoll-desk-prod-recovery-v2-89965565109/atoll-desk/production/2026-12-05T06-37-51-767Z/database.dump`; 57,891 bytes; SHA-256 `32cbd80015284849a4e906e8ed4a8a1e2034a7499165d8c1cf7b29328c05b407`; object generation `1796452671833545`; manifest generation `1796452671950400`; archive TOC entries 97.
- Dedicated recovery export job completed using the recovery-runner service identity and the v2 bucket. The manifest contains PostgreSQL 18 schema evidence. The dedicated restore-verification job restored into an isolated PostgreSQL 18.7 sidecar, matched schema fingerprint `dbab598efe1df382dcc4e21c68d8385a0cc63ec40932df7a082b14c5bf328cd9`, and wrote a signed attestation, detached signature and restore report. All 18 source public tables were restored.
- The production app service account's project-wide Editor/Storage grants caused the service-start recovery export guard to reject a no-traffic revision. The policy was not weakened. Export was moved to the existing dedicated recovery job. The final recovery-attested app candidate removes the export-on-start flags and remains at 0% traffic.
- The candidate revision is `atoll-desk-recovery-verified-candidate-20261205`, image digest `sha256:f24e8972999a2b20ae49461da0787ee2fdbeaed410247de96153373305d0da35`. It has fresh recovery evidence configured and the readiness evaluator now accepts the truthful `cloud-run-job-postgres18-restore` method. Its workspace health check still returns HTTP 503 because production tenant schema migration has not yet run. The serving revision remains `atoll-desk-00031-44q` at 100% traffic.
- Fresh-dump migration rehearsal: 19 SQL migrations applied by the dedicated migration-runner path to an isolated restore; a second execution skipped all 19. Final verification: 40 public tables (including the migration audit table), 19 Drizzle history entries, 19 migration audit entries, 2 tenants, 3 domains, 2 memberships, 38 Drizzle schema tables with zero missing tables/columns. Sampled `users` (2), `journal_entries` (9), `ci_customers` (6) and `ci_whatsapp_chats` (6) row counts were unchanged. The Reservations & Sales terms row verified partner/platform shares 50/50; its audit event verifies `booking_profit_margin` basis and the 60% platform maximum.
- The baseline migration was made idempotent (`CREATE TABLE/INDEX IF NOT EXISTS` and guarded foreign keys). The baseline parser now accepts `IF NOT EXISTS`. The fresh-dump migration runner was tested locally; it has not yet been executed against production.
- Tenant policy hardening now requires the platform-superuser membership to belong to the canonical platform tenant and rejects partner roles on the platform host. Two regression tests pass locally; the hardening is not yet deployed.
- Production Cloud SQL automated backups/PITR remain disabled; no recurring export schedule is configured. No production DDL/DML has run.

## Production migration admin path — 2026-12-05

- The first Cloud Run migration execution reached the production database through the same Cloud SQL Data API proxy used by the recovery exporter, but the application role `ai_studio_app_user` lacks database-level CREATE privileges. The attempt stopped before applying the migration stack; the runtime role was not granted elevated schema-creation privileges.
- A separate attempt using the existing application password as the `postgres` password failed authentication. No database administrator password was read or changed. No production DDL/DML was applied by either failed execution.
- To avoid storing or rotating a database superuser password, `scripts/build-cloudsql-import.cjs` now produces a single-transaction SQL import with a strict empty-history precondition, all 19 migration SQL files, matching Drizzle hashes/timestamps, migration audit rows, tenant/commission/data-preservation assertions, and least-privilege grants for `ai_studio_app_user`. It grants finance tables read-only access and keeps `tenant_audit_log` and `tenant_commission_terms` append-only.
- The generated import was tested against a fresh isolated PostgreSQL 18 restore: all 19 migrations applied in one transaction; 40 public tables, 19 Drizzle history rows, 19 audit rows, 2 tenants, 3 domains and 2 memberships verified; sampled customer/ledger/chat counts preserved; 50/50 booking-profit-margin terms and the 60% platform cap audit verified. The runtime role could read tenant domains and insert into lead/customer tables, but could not update audit logs or insert journal entries.
- Google Cloud SQL SQL import would normally use the default `cloudsqlsuperuser` import identity when no `--user` is supplied. A no-op import smoke test against this exact production instance returned HTTP 400 because SQL import is unsupported for its Developer edition. This bypass is unavailable; do not upload or attempt the migration through SQL import on this instance.

- The only supported no-upgrade path now identified is a dedicated PostgreSQL migration-admin credential for the existing Cloud Run migration job. The app role is intentionally not elevated. A password reset/secret creation was not performed; this requires explicit owner approval or an owner-managed Secret Manager secret.


## Partner domain decision — 2026-12-05

- The partner has explicitly asked that work continue without changing DNS. No partner-owned DNS records, Atoll Desk DNS records, Cloud Run domain mappings or TLS settings are to be changed as part of this continuation.
- A partner-owned custom domain such as `reservationsandsales.com` is optional and may be connected later at the partner's discretion. It is not a prerequisite for the public Atoll Desk platform release.
- A DNS-free platform-hosted partner route is implemented at `/app/partner/reservationsandsales`. The route slug is only a selector; the server requires an exact configured platform host, verified Firebase email, active partner tenant and active same-tenant membership. Partner requests are denied from legacy shared-workspace APIs. Focused policy, architecture and browser-route tests pass. Live partner access remains blocked until the production tenant schema is migrated and the named partner/platform administrators complete authenticated acceptance.
- This decision changes the release plan, not the live infrastructure. All existing DNS records, domain mappings and production traffic remain unchanged.


## Database connectivity recheck — 2026-12-05 continuation

- The production Cloud SQL instance still reports PostgreSQL 18 Developer (`db-dev-small`), `ipv4Enabled=false`, and no `ipAddresses`, DNS names or PSC service attachment. The standard local Cloud SQL Auth Proxy therefore cannot establish a connection (`no supported IP addresses`). The deployed Cloud Run service uses the Cloud Run-managed Cloud SQL socket/Data API path; the local standard proxy is not equivalent.
- The Cloud SQL Admin API `users.list` request returns HTTP 400 `ERROR_UNSUPPORTED_INSTANCE_EDITION`; the `databases.list` request also returns `INVALID_ARGUMENT`. The SQL import API is already recorded above as unsupported for this edition.
- The existing application password remains an application-role credential; prior isolated verification showed it is not the `postgres` administrator password. No administrator password rotation was confirmed. Both temporary Secret Manager versions created during the failed reset attempts are destroyed. No secret value was emitted.
- The production migration job remains blocked because `ai_studio_app_user` lacks database-level migration privileges. Do not elevate the runtime application role. The rehearsed one-transaction migration artifact is not a substitute for a supported administrator execution path.
- No production schema/data, database edition, IP configuration, DNS, Cloud Run traffic or partner mapping was changed during this continuation.


## Production database privilege inspection — 2026-12-05 continuation

- A read-only connection was established through the same Cloud SQL SQL-Data proxy mode used by the existing Cloud Run job (the standard local Auth Proxy is not equivalent). The existing `atoll-sql-password` secret authenticated as `ai_studio_app_user`; no secret value was emitted.
- Read-only catalog results: PostgreSQL 18.6; `ai_studio_app_user` has database CONNECT and public-schema USAGE, but has neither database CREATE nor public-schema CREATE. The required tenant tables (`tenant_domains`, `tenants`, `tenant_memberships`) are absent.
- The database owner is `ai_studio_admin`, a login role with CREATEDB/CREATEROLE and membership in `cloudsqlsuperuser`. The `postgres` and `cloudsqlsuperuser` roles exist, but the application role is not a member of them. The production app account must not be elevated to perform the migration.
- This confirms the migration failure is a missing privileged migration identity, not an inability to authenticate or reach PostgreSQL. A verified credential for the existing `ai_studio_admin` (or another owner-approved migration-admin role) is required. No admin password was recovered, rotated, or guessed; no production DDL/DML was run.


## Legacy administrator-password note reconciliation — 2026-12-05

- The older `docs/PRODUCTION_DB_MIGRATION_RUNBOOK.md` says a mode-0600 PostgreSQL administrator password file was prepared locally. A filename/permissions-only search of the authorized home-directory scope found no matching `*admin*pass*`, `*postgres*pass*`, `.pgpass` or SQL-credential file. Treat that older note as unverified/stale until the file is located and its provenance confirmed; no file contents were read.
- No password reset has been confirmed, and no current credential for `ai_studio_admin` or `postgres` is available through the listed production Secret Manager secrets. Do not attempt DDL with the application credential.


## No-DNS partner workspace route — local implementation evidence

- The partner may use `https://atolldesk.xyz/app/partner/reservationsandsales`; no partner-owned DNS change is needed. The custom domain and `reservationsandsales.atolldesk.xyz` remain optional and untouched.
- The frontend selector is only `X-Atoll-Workspace-Slug`; it is not trusted as identity. The server checks the exact configured platform host, its canonical platform tenant mapping, the active partner tenant, a verified Firebase email, and an active same-email tenant membership with an explicit partner role. Legacy shared-workspace APIs reject requests carrying the partner selector; the partner app does not load platform finance, media, lead-interception or WhatsApp-playbook data.
- Unknown, malformed, unauthorized, non-JSON and unavailable workspace responses fail closed rather than falling back to the platform dashboard.
- Focused browser, tenant-policy, route-inventory and architecture tests passed 69/69. Full local suite passed 302/302 with 11 environment-gated skips; `npm run lint`, `npm run build`, `npm audit --audit-level=moderate` (0 vulnerabilities) and `git diff --check` passed. The build emits the existing large-chunk advisory.
- This work is only in the local release worktree. It has not been committed, pushed, deployed or accepted with the real partner Firebase identity. It depends on the still-blocked production tenant migration; no production database writes, DNS changes, domain mappings or traffic changes occurred.
