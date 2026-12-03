# SDD ledger — plan: docs/superpowers/plans/2026-12-01-platform-partner-launch.md

## Pre-flight
- Task interfaces are sequential: DB backup/migration readiness gates tenant rollout; identity provisioning is independent; deploy and domain routing depend on tenant DB and role tests.

## Task 1: Production access and recoverable backup
- Production Cloud SQL `ai-studio-3ca8daf3` is PostgreSQL 18 Developer edition, activation policy NEVER, no supported IP addresses, automated backups disabled.
- `gcloud sql instances patch --activation-policy=ALWAYS` returns HTTP 400: update not allowed on Developer edition.
- Cloud SQL Auth Proxy cannot connect: instance has no supported IP addresses.
- Backup listing is unsupported for Developer edition. No production backup or migration was attempted.
- Existing staging database `atoll_desk_staging` was backed up locally to `/Users/asifm/.atoll-backups/atoll-desk-staging-before-tenant-review.dump`, mode 0600. pg_restore listing succeeded; restored a disposable PostgreSQL 16 copy successfully.
- Ruling: do not upgrade/replace production Developer edition or create a new paid DB; this would violate no-new-billable-resources. Cost if wrong: partner launch remains blocked until the existing DB is made usable by its owner/provider.

## Task 2: Migration readiness and staging validation
- Reviewed migrations 0005–0015 and Drizzle journal.
- Restored staging schema/data backup to disposable local PostgreSQL 16.
- Applied migrations 0005–0015 successfully to the disposable copy. Result: 50 public tables; seeded platform and Reservations & Sales tenants; platform_superuser and partner_admin memberships; 50/50 profit-margin terms; tenant audit log.
- Actual staging migration command is awaiting the user-confirmation review panel; no staging schema changes have been made yet.

## Task 3: Firebase admin identities
- Created `abc@atolldesk.xyz` and `asif@reservationsandsales.com` in Firebase project `maldives-live-6424`, both initially email-unverified.
- Generated password-reset and email-verification links and stored securely in a mode-0600 local file. Sent each account's links to its matching email via the connected primary Gmail account.
- Granted only `roles/firebaseauth.viewer` to the dedicated staging runtime service account on the Firebase project so staging can perform revoked-token checks. Production service account is a shared default compute identity; no broad cross-project grant was made.

## Task 4: Tenant database and authorization
- Local migration seed verified in disposable PostgreSQL copy. Production and actual staging DB tenant migrations remain pending.
- No production database rows changed.

## Task 5: Build, deploy and route
- Built local linux/amd64 image `atoll-desk:partner-candidate` from current worktree using production Firebase web configuration and the existing Maps secret. Image built successfully; not pushed or deployed.
- No Cloud Run traffic, DNS, domain mapping or production service configuration changed.

## Task 6: End-to-end acceptance
- Latest validation: `bun run lint` passed; production Vite build passed (non-fatal large 3D chunk warning); full suite 169 passed, 8 staging-only tests skipped, 0 failed; `git diff --check` passed.
- Production anonymous checks: homepage 200, /app 200, tenant context 401 without bearer token.
- Partner subdomain DNS currently absent; Cloud Run mapping for atolldesk.xyz is Ready. No partner mapping created.


## 2026-12-02 verification correction

A fresh disposable PostgreSQL 18 container was created locally (no cloud resource), all 16 Drizzle journal migrations applied cleanly, and SQL verification returned 39 public base tables, two seeded tenants, and the Reservations & Sales 50/50 commission row. The earlier 50-table count recorded above was not reproduced; treat it as unverified and use the tracked baseline snapshot plus migration journal as the acceptance source of truth. The temporary container was removed after verification.
