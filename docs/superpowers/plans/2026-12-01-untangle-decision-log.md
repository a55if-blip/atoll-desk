# Atoll Desk partner launch — untangle decision log

Scope: unblock the live partner workspace without broad unrelated refactors. Existing worktree is preserved; do not reset or overwrite unrelated edits.

## Problems found

- Historical production Cloud SQL socket wiring was defective, but it is **resolved in the current live revision `atoll-desk-00031-44q`**: the service template now has the `run.googleapis.com/cloudsql-instances` attachment, a Cloud SQL Proxy sidecar, a shared `/app/cloudsql` volume, and the matching `SQL_HOST`. The live `/api/finance/health` probe now executes `verifyCloudSqlConnection()` and returns HTTP 200. Do not treat the old socket defect as the current blocker.
- The current production Cloud Run service still routes 100% of traffic to the older `email-login-20261201` image (revision `atoll-desk-00031-44q`, digest `sha256:8bc84cb8084fdba7947af10ba0702b5e0837868e7edfa0a575f9d68197d4ad50`). Its `/api/tenant/context` returns the legacy `Sign in with Google to save or generate media.` response. The staging candidate returns the newer `Sign in with your Atoll Desk account to continue.` response on the same unauthenticated route. This proves the tenant-aware backend is not deployed to production.
- The latest production dump `/Users/asifm/.atoll-backups/atoll-production-pre-tenant-rollout-20261201.dump` (mode 0600, SHA-256 `b35b55b78fea7f3a8efd82deeaba44bd03f98f894d661d8a2c5edf6963a290c4`) was restored into an isolated PostgreSQL 18 container. The restored database has 18 public tables and the four baseline tables `commercial_properties`, `commercial_enquiries`, `availability_records`, and `rate_records` are missing. Tenant tables are also absent.
- A read-only query against the live production database independently confirmed the same 18 public tables, all four missing baseline tables, and no tenant tables (`tenants`, `tenant_domains`, `tenant_memberships`, `tenant_leads`, `tenant_booking_attributions`). The production runtime account `ai_studio_app_user` has neither database CREATE nor public-schema CREATE privilege. The prepared local PostgreSQL administrator password has not been applied; no admin reset or production DDL was performed.
- The production database is PostgreSQL 18 Developer edition from Google AI Studio Starter Tier. Cloud SQL Admin API rejects backup/export and instance configuration changes for this edition; the instance has no supported IP addresses for a local Auth Proxy. The Data API also rejects IAM auth because IAM database authentication is disabled, and Starter Tier blocks instance configuration changes.
- The production app's legacy deployment was serving a static overlay. Tenant routes and migrations exist in the local worktree, but were not in the production backend image.
- Tenant authorization intentionally fails closed until a verified host, active tenant and verified-email membership exist. Creating Firebase identities alone is not sufficient.
- The partner UI is a single large component while platform and partner APIs live in a single large route registrar. UI and backend currently change together across several files, obscuring the feature boundary.
- The login middleware creates/synchronizes a DB user before continuing, so broken database connectivity can make all authenticated APIs fail even when Firebase sign-in itself succeeds.

## Structural decisions

- Fix the infrastructure contract first: a Cloud Run Cloud SQL attachment and a socket path under `/cloudsql` must be configured together. Do not add another retry, fallback database, or emptyDir workaround.
- Keep the platform and partner tenancy model fail-closed. Do not bypass verified-email, host verification, tenant membership, or tenant isolation to make the dashboard appear.
- Use the existing staging Cloud SQL instance for migration rehearsal and end-to-end validation. Never point production traffic at a staging database.
- Treat the Starter Tier Developer database as a managed boundary: no unsupported patch, export, or backup attempts; preserve it and do not replace it with a new paid database.
- Use a temporary, tightly authenticated logical-backup path only if required to preserve existing production rows before migrations; remove it from the final deployment immediately after a verified backup.
- After a recoverable backup is verified, apply additive tenant migrations, seed the platform and Reservations & Sales tenants, then deploy and verify the tenant-aware backend. Only then provision role memberships and partner-domain routing.
- Split the partner UI and API route registrar by domain only where it reduces hidden coupling and can be verified with behavior tests. Do not combine this task with comment cleanup or test pruning.

## Acceptance gates

- Production DB health check is 200 using the real Cloud SQL connector, not an anonymous route-only success.
- A recoverable production backup exists and can be inspected/restored before any production schema changes.
- Migrations apply idempotently to a copy and to the intended database.
- Platform admin resolves only on verified platform host and has platform-superuser authorization.
- Partner admin resolves only on verified Reservations & Sales host and has partner-admin authorization.
- Cross-tenant reads/writes are denied.
- Partner dashboard APIs return tenant-scoped data and the UI renders useful empty states without invented properties, rates, or availability.
- Build, typecheck, full tests and production smoke checks pass.

## Additional hidden links and special cases found by Caldo untangling

- `resolveTenantAccess()` was covered by unit tests but was not used by the live `requireTenantAccess()` middleware. Runtime authorization independently reimplemented the same decisions, so the tests could pass while production authorization drifted. The runtime middleware now loads persisted domain/membership facts and calls the tested pure policy function.
- The runtime had a special exception allowing a verified platform superuser to enter the platform's own unverified domain during DNS setup. The pure policy did not model that exception. The shared policy now includes it explicitly and denies the same exception on unverified partner domains; regression tests cover both outcomes.
- Hostname-to-tenant database lookups were duplicated in the tenant middleware, the legacy API boundary, and both partner-invitation routes. They now use `src/db/tenantRepository.ts` as the single lookup boundary; authorization remains in the pure tenant policy.
- `server.ts` (about 1,800 lines), `src/App.tsx` (about 1,900 lines), `src/components/WhatsAppLayerModule.tsx` (about 2,270 lines), and `src/server/tenantDashboardRoutes.ts` (about 990 lines) are high-change concentration points. The immediate release fix was kept narrow; the next safe refactor boundary is to split server route registration by domain and split the combined platform/partner UI without changing the API contract.
- The eight Gate C staging authorization tests are intentionally skipped unless an allowlisted HTTPS staging origin and dedicated test identity tokens are supplied. They are not evidence of a pass; authenticated staging E2E remains a release gate.

## Fixes applied in this pass

- Reused `resolveTenantAccess()` in the live tenant middleware so the policy tested by unit tests is the policy used at runtime.
- Made the platform-only unverified-domain bootstrap exception explicit in the shared policy and added regression coverage for both platform and partner hosts.
- Added `src/db/tenantRepository.ts` and routed the tenant middleware, legacy host boundary, and invitation status/acceptance lookups through it.
- Updated route-inventory assertions to validate the repository's canonical `domainVerifiedAt` field rather than the old inline query alias.
- No comments were removed, no tests were pruned, and no existing worktree changes were discarded.

## Verification after this pass

- `bun run lint`: passed.
- `bun test`: 172 passed, 8 Gate C staging-only tests skipped, 0 failed.
- `bun run build`: passed; Vite reports the existing large 3D and main chunks as non-fatal warnings.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- `git diff --check`: passed.
- Local Linux/amd64 Docker release candidate rebuilt successfully as `atoll-desk:release-candidate-20261201`; not pushed or deployed.
