# Atoll Desk — Go-Live Finish-Line Register

Last consolidated: 2026-12-05
Owner: Atoll Desk platform operator
Scope: Reservations & Sales initial partner tenant

This register is the release control plane for the remaining work. A local test, seeded record, ready Cloud Run revision, or old staging attestation is not evidence of production readiness.

## Current evidence supersession

The 2026-12-05 recovery and migration evidence in `docs/DEC05_LIVE_VERIFICATION.md` supersedes the older snapshot below. A fresh production logical export passed a signed, isolated PostgreSQL 18 restore. The exact 19-migration stack and migration artifact passed against a fresh isolated restore, including schema, row-preservation, tenant and 50/50 commission-contract checks. Managed Cloud SQL backups/PITR remain disabled, no recurring export schedule is configured, and production DDL has not run. The recovery candidate remains tagged/no-traffic; its workspace health is blocked until the production schema is migrated. A read-only SQL-Data proxy connection confirms the app role can connect but lacks database/schema CREATE. The database owner is `ai_studio_admin`, but no valid administrator credential is available; Cloud SQL user-management and SQL-import APIs reject this Developer edition.

## Release sequence

| Gate | Required outcome | Current evidence/status | Exit evidence |
|---|---|---|---|
| 1. Local application integration | Rust compact-rate calculation is used by the production route, not only tested as a standalone binary | **Local integration verified 2026-12-04 and rechecked 2026-12-05.** `/api/rates/negotiate-compact` calls the Rust-backed domain adapter. The current full TypeScript suite (excluding the separately gated Maps-key build test) reports 313 total / 302 passed / 0 failed / 11 skipped. TypeScript check, frontend build and `npm audit --audit-level=moderate` pass; the audit reports 0 vulnerabilities. The build retains an existing large-chunk warning. Earlier Rust tests (5/5), formatting and AMD64 in-container smoke tests remain historical local evidence. | Fresh focused + full suite, AMD64 image and in-container binary smoke test (completed locally); staging deployment and live route acceptance remain outstanding |
| 2. Tenant isolation | Partner host cannot access platform or another partner's data; platform admin and partner identities have correct scopes | **Partially accepted; production release blocked.** C1–C8 authorization acceptance against tagged `atoll-desk-staging-00027-juf` returned 10 passed / 0 failed / 1 skipped; C8 verified platform/partner workspace separation and cross-host denial. C4b finance write/reversal remains intentionally skipped. The release branch now scopes platform-superuser override to a membership in the canonical platform tenant and rejects partner-role memberships on the platform host; both regression tests pass locally. The hardened candidate is not deployed, and staging traffic remains on `00025-fit`. | New candidate revision; dedicated partner/admin identities; cross-tenant 403 and same-tenant success; zero skipped auth checks |
| 3. Recovery and database safety | Supported automated backups/PITR and verified restore on production-grade PostgreSQL | **Recovery point and restore verified; ongoing safeguards incomplete.** A fresh 2026-12-05 export in `atoll-desk-prod-recovery-v2-89965565109` was checksum-verified and restored successfully by the dedicated Cloud Run restore job into isolated PostgreSQL 18.7. Source/restored schema fingerprints match; the signed attestation, detached signature and report were read back. Production Cloud SQL remains PostgreSQL 18 Developer with automated backups/PITR disabled; no recurring export schedule is configured. Production traffic remains on `atoll-desk-00031-44q`. | Approved target and cost, enabled backup/PITR, successful checksum-verified restore drill, RPO/RTO evidence |
| 4. Tenant migration and onboarding | Partner, admin, membership, entitlement, lead and operational data are tenant-keyed and reconciled | **Fresh-restore migration rehearsal passed; production migration blocked by database-admin access.** The 19-migration stack and import artifact passed against a fresh December 5 restore. All 19 migrations, Drizzle/audit history, tenant records, row preservation, 50/50 terms and 60% cap were verified. Read-only production inspection confirms `ai_studio_app_user` can connect but lacks database/schema CREATE. The database owner is `ai_studio_admin` (CREATEROLE/CREATEDB and cloudsqlsuperuser membership), but no valid administrator credential is available. Cloud SQL user-management and SQL-import APIs reject the Developer edition. No production DDL has run; a verified credential for the existing database owner or another approved migration-admin identity is required. | Isolated target migration, row-count/checksum reconciliation, tenant-boundary tests, partner invitation/login/role acceptance |
| 5. Resort and rate inventory | Only selected, entitled properties with verified supplier provenance, current availability, taxes/transfers and stop-sale evidence can be quoted | **Blocked.** Last recorded dashboard snapshot had no verified operational property inventory; supplier catalog entries may be standby/evaluation only. | Selected initial resort list, signed/authorized supplier evidence, current verified rates and availability, all-in price reconciliation, expiry/stop-sale tests |
| 6. Partner domain | A verified partner access route exists; custom domain/subdomain is configured only if the partner elects it | **Custom-domain DNS deferred by partner choice (2026-12-05). No DNS records or domain mappings are to be changed without the partner/platform owner's explicit decision.** The no-DNS platform-hosted route `/app/partner/reservationsandsales` is implemented locally and passes browser-route, backend tenant-policy and legacy-boundary tests. It sends the slug only as a lookup hint; the backend requires the exact configured platform host, active partner tenant and active same-email membership, and blocks legacy shared APIs. The route is not deployed or production-accepted yet because the database migration remains blocked. The partner may later elect to connect `reservationsandsales.com` or a dedicated subdomain. | Tenant readiness gates 1–5 passed; authenticated partner access verified through the chosen route. If the partner later elects a custom domain, complete ownership TXT validation, DNS, TLS and host-to-tenant acceptance then. |
| 7. External integrations | WhatsApp, Gmail/OpenPGP, Google/Yandex Ads are connected with least privilege, attribution, audit and human gates | **Partial / unaccepted.** 2026-12-05 connected-workspace refresh: TimelinesAI webhook list is empty even though the QR account and `MSRA Enquiries` group are syncing; no Atoll Desk event delivery is configured. Gmail contains recent supplier correspondence, but the newest Hummingbird offers are guest/date-specific and some are already expired; none establish a reusable live supplier inventory. Current Secret Manager/Cloud Run name-only inventory found no Google Ads OAuth/developer credentials, Yandex Direct credentials, Gmail/OpenPGP runtime credentials or partner outbox HMAC secret. Local adapters remain fail-closed without credentials. | Provider test events, inbound/outbound identity checks, OpenPGP no-plaintext-fallback proof, ad account access and spend caps; outbound sends and spend remain human-approved |
| 8. Operations and release | Secrets, monitoring, rollback, image provenance and acceptance evidence are complete | **Partially complete; release sign-off blocked.** The recovery export/restore jobs completed and the production recovery-attested candidate `atoll-desk-recovery-verified-candidate-20261205` is tagged with 0% traffic. Its image digest is `sha256:f24e8972999a2b20ae49461da0787ee2fdbeaed410247de96153373305d0da35`. The recovery-export image and app candidate were pushed to Artifact Registry; PR #8 remains draft/open and the stacked release is not merged. Production customer traffic remains on `atoll-desk-00031-44q`. Outbox HMAC, monitoring/rollback rehearsal and final release acceptance remain outstanding. | Secret-manager proof, health/alert checks, immutable image digest, rollback procedure rehearsal, fresh signed-off readiness report |

## Local code work completed in this continuation

- Added `negotiateCompactRateFrameViaRust` in `src/server/rateTierIngestor.ts`.
- Connected the existing `/api/rates/negotiate-compact` route to the adapter.
- Preserved source-tier rank, 14-day freshness boundary, zero-quote blocking, margin floor, compact payload metrics and the TypeScript default comparable-price discount formula.
- The route returns 503 for Rust runtime failures; it does not silently fall back to TypeScript.
- Booking confirmation, payment operations, external sends, and provider publishing are not enabled by this integration.
- Added integration and route-contract tests. Focused tests: 16/16 passed, including non-finite verified-rate rejection. Full app tests: 275 total / 263 passed / 0 failed / 12 skipped. TypeScript check, Rust tests, formatting and diff check passed. Frontend build passed with the existing 569.16 kB Three.js chunk warning. Local AMD64 image: `atoll-desk-rust-bridge:finishline-local`, `sha256:6e4a3636d1a35c37562f00a968601ebdb463f36b7d659b2d63373b79b913de27`; runtime user `node`; both Rust operations passed in-container. The image is local only and has not been pushed or deployed.

## Mandatory no-go conditions

Do not direct partner traffic or claim go-live while any of these are true:
- Cross-tenant isolation is not freshly accepted on the deployed candidate.
- No verified production recovery point and restore drill exist.
- Partner tenant migration and partner/admin acceptance are incomplete.
- Property/rate evidence or supplier availability is unverified.
- No verified partner access route exists. A partner-owned custom-domain DNS/TLS change is required only if the partner elects to use that domain; it is not a default launch prerequisite.
- External integration permissions, secrets, or approval gates are missing.
- Any release acceptance relies on stale attestations or silently skipped checks.

## Change-control boundary

Local code, tests, documentation, and local container builds may proceed. The following require explicit authorization and are not implied by this register: billable cloud provisioning/upgrades, starting or migrating databases, Cloud Run image pushes/deployments/traffic changes, DNS/domain mapping, production data writes, external provider authorization, customer email/WhatsApp sends, booking/payment execution, or advertising spend.

## Evidence refresh policy

Before each staging or production decision, refresh the live revision, image digest, traffic split, database state, DNS/domain mapping, provider status, and acceptance timestamps. Treat the 2026-12-04 verification snapshot as historical until rechecked. The 22:28 +05:00 read-only refresh is recorded in `docs/DEC04_LIVE_VERIFICATION.md`; no cloud state was changed.

## Skipped verification inventory (latest local run: 2026-12-05)

The current full local run reported 11 skips; the 10 live staging authorization cases were separately exercised against the tagged candidate with 10 passed, 0 failed and 1 intentionally skipped C4b:
- 1 PostgreSQL promotion/supplier-rate integration test is skipped without its isolated database fixture.
- 10 live staging authorization checks are skipped in the local node:test suite because they run through the separate Bun/Cloud Run proxy harness; that harness passed 10 and skipped only C4b.
- `maps-key-build.test.ts` was excluded from this full run because local expected/retired key secrets are not configured; it is not included in the 11-skip count.
- C4b positive finance journal write/reversal remains intentionally unrun without separate authorization for a synthetic finance write, even though a local fixture file exists.

Do not populate local tests with production identities or secrets. The exact per-test skip reasons are retained in the local test output on the authorized Mac.


## No-DNS partner workspace implementation — 2026-12-05

- Added the platform-hosted route `/app/partner/:slug`, so the partner can use `https://atolldesk.xyz/app/partner/reservationsandsales` without changing partner-owned DNS.
- The browser sends `X-Atoll-Workspace-Slug` only as a workspace lookup hint. The server requires the exact configured Atoll Desk platform host, the canonical platform host mapping, an active partner tenant, and an active membership for the same verified Firebase email. Only explicit partner roles are accepted; platform-superuser and unknown roles cannot be used as partner membership.
- Partner dashboard API calls carry the selector. Legacy shared APIs reject selected partner sessions; App skips legacy finance, media, lead-report and WhatsApp-playbook loads on the partner route and fails closed on missing/non-JSON/unauthorized workspace responses.
- Focused architecture/policy/browser tests: 69 passed, 0 failed. Full local TypeScript suite: 313 total, 302 passed, 0 failed, 11 skipped (the Maps-key build test was separately excluded). `npm run lint`, `npm run build`, `npm audit --audit-level=moderate` (0 vulnerabilities), and `git diff --check` passed. The build retains a large-chunk warning.
- This is local branch evidence only. The route has not been pushed, deployed, or accepted against production identities. It cannot work against the current production schema until the tenant migration is applied.
- No DNS, Cloud Run traffic, production database, customer messaging, provider connection, or advertising spend was changed.
