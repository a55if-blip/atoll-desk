# Atoll Desk Completion Goal and Release Gate

Updated: 2026-12-02

## Latest external recovery and identity-isolation gate — COMPLETE (2026-12-02)

This section supersedes older dated statements below about the production database identity, recovery point, and staging identity availability. It certifies this layer only; it does not declare the entire Atoll Desk platform live.

### Recovery — verified
- Production Cloud Run service `atoll-desk` is in project `maldivesagent-72de7-492913`, region `us-west1`; its configured Cloud SQL target is instance `ai-studio-3ca8daf3`, database `cloud_sql_production_database`, PostgreSQL 18.6.
- Latest verified logical recovery point: `2026-12-02T10:27:49.296Z`, object generation `1796207269536470`, 56,655 bytes, SHA-256 `1192a2216e5946730383456bb10a076a8fe846a393ecc285161b39a43b6cdb64`; 97 archive entries and 18 source public tables.
- Cloud Run revision `atoll-desk-00053-nit` logged `RECOVERY_EXPORT_SUCCESS` after dump and manifest read-back SHA-256 verification.
- Independently downloaded the exact object to a mode-0600 file, verified its SHA-256, and restored it using an isolated PostgreSQL 18.7 instance. Restore validation: 18 public tables, 23 indexes, 97 archive entries. No customer row contents were printed; the temporary restore server and data directory were removed.
- Anonymous retrieval of the recovery object returns HTTP 401; it is not publicly readable.
- Production candidate revision `atoll-desk-00058-geq` is Ready and tagged `production-recovery-verified`. Its read-only database health endpoint returned HTTP 200; unauthenticated `/api/me`, `/api/tenant/context`, and `/api/partner/dashboard` returned HTTP 401.
- Production traffic remains 100% on `atoll-desk-00031-44q`; candidate `00058-geq` receives 0% production traffic.
- Cloud SQL Developer edition does not support managed backups/PITR. The verified current recovery mechanism is an application-level logical dump with a 24-hour maximum-age gate; native PITR remains a separate edition/cost decision and is not represented as enabled.

### Identity isolation — verified
- Staging Firebase project is `dddd-ace72`; production Firebase project is `maldives-live-6424`.
- Nine synthetic staging identities are present in staging and absent from production.
- The staging runtime service account has Firebase Auth viewer access on the staging Firebase project; the production runtime service account has Firebase Auth viewer access on the production Firebase project. No cross-project Firebase Auth binding was found.
- Secret Manager bindings are environment-scoped: the staging runtime service account is the only listed accessor on `atoll-desk-staging-sql-password`; the production runtime service account is the only listed accessor on `atoll-sql-password`. The production service account's project-level Editor role does not include `secretmanager.versions.access`; the staging service account has no project-wide Secret Manager accessor binding.
- Staging candidate `atoll-desk-staging-00025-fit` is Ready and currently receives 100% of staging traffic. Its Firebase project/audience is `dddd-ace72`; production continues to use `maldives-live-6424`.
- Re-ran the deployed staging authorization suite through the authenticated Cloud Run proxy with a controlled synthetic finance fixture: **11 passed, 0 failed, 0 skipped**. This included the authorized finance journal create-and-reversal test, unauthorized finance-write denials, expired/revoked identity rejection, WhatsApp role boundaries, client-role escalation denial, and platform/partner workspace isolation.
- The candidate's recorded real-Firebase cross-project attestation is also present: staging token accepted by staging and rejected by the production candidate; the temporary synthetic identity was deleted after that test.

### Disposition
**Recovery and identity-isolation layer: COMPLETE — ready as a prerequisite for the next controlled release gate.** No production traffic switch, schema migration, DNS change, customer messaging, or production finance write was performed. Tenant migration, partner-domain/DNS verification, resort portfolio selection, and live provider integrations remain separate release gates.

## Delivery goal

Prepare Atoll Desk as a secure, locally verified sales-operations release candidate for MSRA / Reservations & Sales. Preserve the existing repository and production environment. Do not create billable resources, deploy, send live customer messages, push commits, or approve/merge a pull request without explicit authorization.

## Verified local progress

- Firebase server project and token audience are resolved from explicit deployment configuration; browser Firebase settings fail closed when required build values are placeholders.
- Firebase ID token verification includes revoked-token checking and audience validation.
- Operational dashboard is behind authentication; finance and WhatsApp API namespaces are role-gated; route inventory tests cover those guards.
- CI workflow is present in this local worktree and runs locked Bun install, type-check, production frontend build, an ephemeral PostgreSQL migration run, real PostgreSQL/OpenPGP session-store rotation verification, npm audit, automated tests, and an AMD64 Cloud Run container build plus HTTP/auth smoke test with synthetic non-secret fixtures.
- MSRA enquiry text parser and the enquiry scoring / quote gating foundations exist.
- New manual enquiry capture no longer inserts a fabricated phone number.
- Enquiry pipeline no longer crashes when the verified property catalog is empty; quote creation is disabled with a clear explanation instead of guessing a resort or villa.
- Duplicate checks now compare normalized email addresses and explicit international (+country-code) phone numbers. Local numbers without a country code are not guessed or treated as verified.
- WhatsApp outbound remains draft-only; the live Baileys session connector now uses an OpenPGP-encrypted PostgreSQL session store with rotation and tamper tests. Pairing remains fail-closed until the database and keyring secrets are provisioned. No plaintext fallback is allowed.
- Google Ads remain globally disabled by default in the UI.

## Latest local verification

Run from the existing Mac worktree with synthetic CI-only Firebase and Maps values:

- bun install --frozen-lockfile: passed.
- bun run lint / TypeScript check: passed.
- bun run build: passed. Initial application chunk is 451.44 kB (140.90 kB gzip); the 3D villa model is a separate lazy-loaded 583.52 kB chunk (145.24 kB gzip). The remaining Vite warning is limited to that on-demand 3D chunk.
- bun test: 142 passed, 8 staging-only authorization tests skipped, 0 failed (150 total).
- npm audit --audit-level=moderate: 0 vulnerabilities.
- git diff --check: passed.
- Graphify refreshed: 836 nodes, 2,027 edges, 37 communities; zero dangling endpoints, zero collapsed edges, and no unconnected nodes. The one self-loop is the intentional WhatsApp reconnect callback. Graphify still reports a TSX parse warning in ResortsRatesModule.tsx at the conditional drawer; TypeScript and the production build both pass.
- Local production-mode server with an ephemeral PostgreSQL database: homepage HTTP 200, finance health endpoint HTTP 200, protected finance route HTTP 401 without a token. Production startup without a database still fails closed. The migration runner now honors SQL_PORT, and migrations 0000–0015 and PostgreSQL/OpenPGP session-store integration verification passed against disposable local PostgreSQL 16 containers.
- WhatsApp OpenPGP session store integration against local PostgreSQL: migration 0004 applied; ciphertext persisted without plaintext markers; credentials and Signal keys round-tripped; key rotation re-encrypted the row with the active fingerprint; current-key-only restore succeeded.
- Ministry catalogue parser: 1,314 valid source rows parsed from live official CSV exports; 2 duplicate identities merged into 1,312 unique records. Latest local PostgreSQL migration verification applied migrations 0000–0015 (16 migration-ledger records); the separate catalogue staging end-to-end test staged 1,312 records, all pending_review (178 resorts, 17 hotels, 848 guesthouses, 163 liveaboards, 3 yacht marinas, 103 homestays; bareboat currently empty). 1,202 records include email and 1,309 include phone.
- Firecrawl is used when FIRECRAWL_API_KEY is configured; the scheduled importer also has a direct official Ministry HTML/CSV fallback, so that separate credential is optional.
- Dockerfile now uses a pinned Node 24 runtime, builds the frontend, bundles the TypeScript server with esbuild, runs the generated JavaScript directly with Node, and prunes development-only packages. Linux ARM64 and AMD64 image builds both passed. The local runtime image now runs as the unprivileged `node` user. A password-protected Caddy gateway and Compose topology were added; the gateway binds only to `127.0.0.1:8080`, the app port is internal-only, and a live local smoke test confirmed unauthenticated HTTP 401 and authenticated reverse-proxy HTTP 200. The app image was rebuilt successfully after the non-root change. The stack was not started because `.env.app` still lacks a verified PostgreSQL target and Firebase server identity. The ARM64 container smoke test returned homepage HTTP 200, finance health HTTP 503 with no database attached, and protected finance route HTTP 401. The runtime image contains 10 top-level production dependencies (315 audited packages), with no development dependencies or migration scripts in the final package manifest.
- Eight staging authorization tests remain skipped because no explicitly allowlisted staging URL and real staging test identities/tokens were supplied.

The Firebase Hosting frontend is reachable at https://atoll-1c113.web.app (HTTP 200). A direct GET to /api/finance/health returns SPA HTML, not backend JSON, confirming that Hosting currently has no API backend rewrite. A separate Cloud Run backend exists, but cross-project Hosting-to-Run routing is not configured or validated; the SPA fallback is not a substitute for Express.

## Release blockers — not represented as completed

### WhatsApp and encryption
- The Baileys auth-state adapter now stores credentials and Signal keys as OpenPGP ciphertext in PostgreSQL; key rotation, tamper rejection, recovery gates and PostgreSQL integration tests pass locally. No plaintext session fallback exists.
- The TimelinesAI inbound webhook receiver and idempotent tenant-scoped persistence are implemented locally, but no provider webhook subscription has been registered and no live inbound delivery is verified.
- Production OpenPGP key material, encrypted session store migration on a production target, secure backup/recovery, media/attachment ingestion and real staging restore tests remain outstanding. Outbound WhatsApp stays draft-only and requires human approval.

### Email and customer intelligence
- OpenPGP PGP/MIME encryption/decryption helpers with pinned fingerprints and no plaintext fallback are implemented and tested.
- Gmail authorization, live mailbox ingestion, RFC822 assembly/delivery, verified recipient-key registry, thread correlation, attachment handling and key provisioning/recovery are not integrated into the Atoll Desk runtime.
- Customer lead correlation across WhatsApp, email, ads and verified bookings remains incomplete until those sources are connected.

### Google Ads and Yandex
- Read-only Google Ads and Yandex Direct reporting clients and platform-owner-only endpoints are implemented. They fail closed without provider credentials.
- Live OAuth/account access, click-ID/UTM/subdomain attribution, verified booking revenue correlation and ROAS are not connected. Campaign mutations and spend changes remain disabled pending explicit approval.

### Partner tenancy and real resort data
- Partner/tenant schema, host authorization, partner-scoped leads, encrypted lead contact data, invitations, property entitlements, DNS TXT verification, performance gates, owner-reviewed subdomain allocation and profit-margin split constraints are implemented locally.
- No initial resort portfolio or partner subdomains have been selected/allocated by the platform owner. Partner domain DNS/TLS verification, email/invitation delivery and live host routing remain outstanding.
- The Ministry catalogue contains 1,312 locally staged records marked `pending_review`; these are not verified sellable inventory. Real resort contracts, rates, stop-sales, taxes, transfer costs and availability must be confirmed before quotes are enabled.

### External release assurance
- Billing is enabled on the two inspected Google Cloud projects. Existing Cloud Run and Cloud SQL resources are present and may incur charges; no new resources or billing changes were made during this work.
- Production Cloud Run `atoll-desk` still routes traffic to its last healthy revision, but its latest template references a missing image and is not Ready. The active revision must not be replaced without a verified candidate, database/secret alignment, staging authorization tests and explicit deployment approval.
- Existing Cloud SQL instances are visible, but neither is verified as the dedicated production database. Production runtime `prod-*` secret references were not found in the inspected Secret Manager names. No secret values were read.
- Firebase Hosting still rewrites all paths to the SPA; `/api/*` returns HTML there rather than API JSON. The backend rewrite and cross-project routing remain unconfigured.
- Eight staging authorization tests remain skipped because real staging identities and an allowlisted target are not available.
- PR #1 remains open. The current local worktree has 104 modified/untracked entries and no commit/push was performed. No PR approval, merge, deployment, traffic update, DNS change, public tunnel, live WhatsApp message or ad spend change has been performed.

## Exit criteria for release candidate

1. Approve a dedicated production PostgreSQL target and cost controls; provision production secrets and test backup/restore without exposing credentials.
2. Complete staging identity setup and run all 8 skipped authorization tests against the allowlisted staging service.
3. Register and verify the TimelinesAI webhook, production OpenPGP session keys, attachment ingestion and human-approved outbound workflow; complete a recovery rehearsal.
4. Integrate Gmail ingestion/thread correlation and secure PGP/MIME delivery with trusted recipient keys and no plaintext fallback.
5. Connect Google Ads and Yandex reporting accounts, implement click/UTM/subdomain attribution and reconcile verified booking revenue before showing ROAS; keep campaign writes approval-gated.
6. Select the initial resort portfolio, assign partner entitlements, complete partner-domain DNS/TLS and identity/invitation acceptance, and verify live tenant boundaries.
7. Verify real resort contracts, rates, taxes, transfers, stop-sales and availability; keep unknown/stale rates blocked.
8. Repair the Cloud Run image/configuration using a source-proven immutable image, verify secrets/database/audience, and test a no-traffic staging revision before separate explicit production traffic approval.
9. Configure and validate Firebase Hosting API routing only after the backend endpoint and cross-project access model are proven.
10. Obtain explicit human approval for registry upload, deployment, traffic changes, DNS, GitHub push, PR approval or merge.

Until all exit criteria are met, describe this as a locally verified remediation candidate, not a live or production-ready reservations platform.



## Partner tenancy foundation — local development increment (2026-12-01)

Added locally (not deployed):
- Platform tenant `atolldesk.xyz` and partner tenant `reservationsandsales`.
- Domain mapping for `atolldesk.xyz`, canonical partner domain `reservationsandsales.com`, and planned partner alias `reservationsandsales.atolldesk.xyz`. Domain rows are deliberately unverified until DNS/ownership checks are completed.
- Initial memberships: `abc@atolldesk.xyz` as platform superuser and `asif@reservationsandsales.com` as partner admin.
- Unique partner WhatsApp contact `+9609633388`; it is recorded but not provider-verified or connected.
- Partner property-entitlement table; no resorts are assigned until the platform approves a selected portfolio.
- Commission terms and immutable-style audit history records: 50% partner / 50% platform of booking profit margin, with a database constraint preventing platform share above 60%.
- Host-to-tenant authorization middleware. It requires verified Firebase email, an exact registered Host mapping, active tenant, and active membership; platform superuser can administer a mapped partner workspace. The tenant context and partner-entitled-properties endpoints use this middleware.
- Pure policy tests cover host parsing, partner isolation, platform override, unverified identities, suspended tenants and agreed partner terms.

Verification:
- PostgreSQL 16 disposable local test database successfully applied migrations 0000–0005 and confirmed the seeded tenant, membership, WhatsApp identifier and 50/50 terms.
- `bun test tests/tenant-policy.test.ts`: 6 passed.
- `bun run lint`: passed after the tenant middleware and endpoints were added.
- No live database was migrated, no DNS was changed, and no container was started for the application.

Important remaining isolation/release gates:
- This is a tenancy foundation, not yet complete production isolation. Existing operational tables and APIs still use the original single-workspace model. Do not enable partner access or expose partner domains until tenant IDs are added/backfilled for leads, WhatsApp accounts/chats/customers, quotes, bookings, rates, media, ads, and audit events, and every read/write query is scoped server-side.
- Domain verification, Firebase identity provisioning, email invite/verification, WhatsApp ownership verification, selected-resort approvals, partner onboarding UI, and platform/partner admin UI remain outstanding.
- Existing legacy API routes have not been switched to tenant middleware because doing so before data backfill would risk cross-tenant data leakage or data loss.
- Commission terms currently store and constrain the split; the booking settlement calculation must still be changed to calculate shares from realized booking profit margin (not gross booking value), use effective-dated terms prospectively, and preserve adjustment/reversal history.
- The migration is local and uncommitted. Review, staging restore, and an approved deployment are still required.


## Partner tenancy foundation — local development increment (2026-12-01)

Added locally (not deployed):
- Platform tenant \`atolldesk.xyz\` and partner tenant \`reservationsandsales\`.
- Domain mapping for \`atolldesk.xyz\`, canonical partner domain \`reservationsandsales.com\`, and planned partner alias \`reservationsandsales.atolldesk.xyz\`. Domain rows are deliberately unverified until DNS/ownership checks are completed.
- Initial memberships: \`abc@atolldesk.xyz\` as platform superuser and \`asif@reservationsandsales.com\` as partner admin.
- Unique partner WhatsApp contact \`+9609633388\`; recorded but not provider-verified or connected.
- Partner property-entitlement table; no resorts are assigned until the platform approves a selected portfolio.
- Commission terms and audit history records: 50% partner / 50% platform of booking profit margin, with a database constraint preventing platform share above 60%.
- Host-to-tenant authorization middleware. It requires verified Firebase email, exact registered Host mapping with a verified domain, active tenant, and active membership; platform superuser membership is accepted only when recorded under the platform tenant and can administer a mapped partner workspace. Current seeded domains have no verification timestamp, so access correctly fails closed until DNS/ownership verification is completed. Tenant context and partner-entitled-properties endpoints use this middleware.
- Pure policy tests cover host parsing, partner isolation, platform override, unverified identities, suspended tenants and agreed partner terms.

Verification:
- PostgreSQL 16 disposable local test database successfully applied migrations 0000–0005 and confirmed the seeded tenant, membership, WhatsApp identifier and 50/50 terms.
- \`bun test tests/tenant-policy.test.ts\`: 6 passed.
- \`bun run lint\`: passed after tenant middleware and endpoints were added.
- No live database was migrated, no DNS was changed, and no application container was started.

Important remaining isolation/release gates:
- This is a tenancy foundation, not complete production isolation. Existing operational tables and APIs still use the original single-workspace model. Do not enable partner access or expose partner domains until tenant IDs are added/backfilled for leads, WhatsApp accounts/chats/customers, quotes, bookings, rates, media, ads, and audit events, and every read/write query is scoped server-side.
- Domain verification, Firebase identity provisioning, email invite/verification, WhatsApp ownership verification, selected-resort approvals, partner onboarding UI, and platform/partner admin UI remain outstanding.
- Existing legacy API routes have not been switched to tenant middleware because doing so before data backfill would risk cross-tenant data leakage or data loss.
- Commission terms currently store and constrain the split; booking settlement calculation must still calculate shares from realized booking profit margin (not gross booking value), use effective-dated terms prospectively, and preserve adjustment/reversal history.
- Migration is local and uncommitted. Review, staging restore, and approved deployment remain required.


Final verification after this increment:
- Full build completed successfully with synthetic CI-only Firebase/Maps values; no real credentials were used.
- Full suite: 84 passed, 8 staging-only checks skipped, 0 failed.
- \`npm audit --audit-level=moderate\`: 0 vulnerabilities.
- TypeScript \`bun run lint\` and \`git diff --check\`: passed.
- Existing large-chunk Vite warning remains (MaldivesVilla3D about 584 KB); it is non-fatal and unrelated to tenant work.


## Partner and platform dashboards — local implementation increment (2026-12-01)

Added locally, not deployed:
- A shared dashboard module that resolves the current tenant from the authenticated Host mapping and then loads the platform-owner or partner view.
- Platform owner view: all partner tenants, primary/custom domains and verification status, partner members, active subdomain allocations, selected resort entitlements, tenant-scoped lead performance, commission terms, pending subdomain requests, inventory and per-partner growth gates.
- Partner view: approved resort portfolio, allocated subdomains, recent 100 partner-scoped leads (without exposing contact identifiers), first-response timestamp action, response SLA, lead qualification, verified booking metrics, commission terms and additional-domain request workflow.
- Partner onboarding API: creates isolated tenant, primary custom-domain mapping (unverified), invited partner-admin membership, unique WhatsApp contact and effective-dated profit-margin split. Platform share cannot exceed 60%; both shares must total 100%.
- Platform owner can grant selected property entitlements, add property-linked resort subdomains to inventory, invite partner workspace members, configure partner-specific growth criteria, and approve a partner's subdomain request.
- Subdomain allocation requires: an available inventory entry mapped to a property; active property entitlement for the requesting partner; latest tenant-scoped lead metrics meeting every configured lead, booking, conversion and response-SLA threshold; allocation count within the policy limit; explicit platform-owner approval. Each decision is recorded in the tenant audit log.
- Partner lead intake at \`/api/whatsapp/msra-enquiries/ingest\` now requires a verified partner tenant context and records a privacy-minimized tenant lead row (hashed contact only, no raw contact data) with Atoll Desk server receipt time. Partner first-response marking is tenant-scoped and idempotent.
- Migrations 0006–0008 add subdomain inventory/allocations/requests, verified performance snapshots/growth policies, partner lead events and one-subdomain-per-property constraint.

Verification so far:
- Migrations 0000–0008 applied successfully to a disposable local PostgreSQL 16 database.
- New tenant and growth-gate tests pass (10/10).
- TypeScript lint/typecheck passes after dashboard and route additions.

Important launch gates:
- Dashboard data is only as complete as the connected tenant-scoped workflows. Current lead capture is still manual MSRA message paste, not a live WhatsApp provider webhook; no partner leads are imported from legacy shared data because ownership cannot be safely inferred.
- Booking conversion and profit-margin metrics remain unavailable until confirmed booking/settlement workflows write verified booking outcomes to tenant leads. The release gate fails closed until both performance criteria and sufficient real partner data exist.
- Domain verification is intentionally pending. Allocated resort subdomains receive tenant domain mappings but remain inaccessible until DNS ownership verification and TLS/hosting routing are completed.
- Partner admin invitations are recorded as pending; outbound invitation delivery and Firebase identity acceptance are not yet connected.
- Property entitlements are platform-controlled. No partner has been assigned a resort portfolio automatically.
- Google/Yandex ads, Gmail/OpenPGP email ingestion, production WhatsApp connection, and full tenant-scoping of legacy finance/rates/media repositories remain separate blockers.
- The dashboards and APIs are local and uncommitted. No production database, DNS, public tunnel, outbound message or deployment was changed.


Further dashboard hardening:
- Platform owner can create partner tenants, configure their initial profit-margin split (platform share hard-capped at 60%), record WhatsApp E.164 contact, add workspace members and grant selected resort entitlements.
- Partner admins can invite sales, reservations and auditor members; partner admins alone can request additional subdomains. Invitation status remains pending until identity activation is integrated.
- Platform owner DNS ownership workflow creates a 256-bit random challenge, stores only its SHA-256 hash, publishes a TXT name/value for the owner to add, and verifies the TXT record with DNS resolution and constant-time hash comparison. Challenges expire after 24 hours.
- Platform root-domain bootstrap permits only the platform superuser identity to enter the unverified platform domain to complete DNS verification. Unverified partner domains remain blocked.
- Partner-hosted app navigation is restricted to the partner dashboard on desktop and mobile. Legacy shared-workspace WhatsApp, finance and lead APIs are blocked on partner domains; partner lead intake uses its dedicated tenant-scoped route.
- Growth policy includes minimum total leads, qualified leads, verified bookings, booking conversion, response SLA, and maximum domains per review. All thresholds must pass and a platform-owner approval is still required.
- First response timestamps are write-once, tenant-scoped, and used for the 15-minute response SLA calculation.


Latest validation (2026-12-01):
- \`bun run lint\`: passed.
- \`bun run build\`: passed.
- Full test suite: 93 passed, 8 staging-only authorization tests skipped, 0 failed.
- \`npm audit --audit-level=moderate\`: 0 vulnerabilities.
- PostgreSQL 16 disposable migration test: migrations 0000–0009 applied successfully; tenant tables and DNS verification columns present.
- \`docker compose config --quiet\`: passed.
- \`docker build -t atoll-desk:local .\`: passed; runtime image executes as unprivileged \`node\` UID 1000.
- No containers remain running. The password-protected application stack was not started because the real PostgreSQL/Firebase/OpenPGP runtime configuration and production restore evidence are still missing.
- No production deploy, DNS modification, tunnel, PR merge, push or customer message was performed.


## Booking attribution, partner lifecycle and commercial controls — local increment (2026-12-01)

Added locally, not deployed:
- Migration `0010_tenant_booking_attributions.sql` adds immutable partner booking attribution snapshots, with unique booking and lead constraints, non-negative margin/share constraints, 100% split constraint and a hard 60% platform-share ceiling.
- Platform-owner booking verification endpoint links a partner lead to a booking only after guest AR is fully paid, supplier AP is fully settled, both corresponding journal entries exist, both sides have reconciled bank-feed entries in the correct direction, the lead resort/check-in match the booking, and the finance margin reconciles to the recorded commission. Partners cannot submit their own margin or mark bookings verified.
- The verification action snapshots the effective commission terms, calculates partner/platform shares from realized booking margin, updates tenant lead performance, and records an audit event. Prior verified splits remain unchanged when terms are updated.
- Partner/platform live metrics now include verified booking margin and the immutable partner/platform share totals.
- Platform owner can create effective-dated commission term versions (new terms apply prospectively), revoke resort entitlements, return associated subdomains to inventory, and revoke individual subdomain allocations. Each action requires a reason where applicable and writes an audit record.
- Partner invite acceptance is now supported: the invitee must authenticate with the exact invited email, have a verified email claim, and be on the matching verified active partner domain. Acceptance activates only that pending membership and records an audit event. Email delivery itself is not connected.
- Platform dashboard now exposes commission term updates, property entitlement revocation, subdomain allocation revocation, and margin-share reporting controls.

Verification:
- PostgreSQL 16 disposable local database applied migrations 0000–0010 successfully; `tenant_booking_attributions` exists and the migration ledger records 11 migrations.
- `bun run lint`: passed after the attribution, invitation, lifecycle and dashboard UI additions.
- Tenant dashboard architecture tests: 8 passed.
- Full suite excluding the Maps bundle credential test: 93 passed, 8 staging-only authorization tests skipped, 0 failed.
- The Maps bundle test was not run successfully because no `VITE_GOOGLE_MAPS_API_KEY` or retired-key sentinel is configured in this environment. A synthetic build-time value can validate bundle injection, but cannot prove a live Google Maps key or billing/API enablement.
- Production bank-feed ingestion/reconciliation is not connected. The booking verification gate requires reconciled bank-feed rows, but those rows still need a verified real bank feed source before any booking should be represented as externally bank-confirmed.

Remaining external launch blockers are unchanged: production PostgreSQL and restore evidence, verified Firebase production identity configuration, DNS ownership and TLS/hosting routing for `atolldesk.xyz` and `reservationsandsales.com`, real WhatsApp provider webhook/session provisioning with OpenPGP keys, Gmail/OpenPGP ingestion, Google Ads/Yandex authorizations and attribution, verified resort portfolio selection, real rate/availability sources, staging identities and end-to-end tests. No production deploy, DNS change, tunnel, push, PR merge or customer message was performed.


Final verification for the 2026-12-01 local increment:
- `bun run lint`: passed.
- `VITE_GOOGLE_MAPS_API_KEY=synthetic-build-check-only RETIRED_MAPS_KEY=synthetic-retired-key bun run build`: passed. These are synthetic test sentinels, not valid Google credentials.
- Same synthetic environment `bun run test`: 96 passed, 8 staging-only authorization tests skipped, 0 failed.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- Disposable PostgreSQL 16 applied migrations 0000–0010; the new booking-attribution table was confirmed. The disposable database container was stopped after verification.
- `docker compose config --quiet`, `docker build -t atoll-desk:local .`, and `git diff --check`: passed.
- Docker image build emits a non-fatal Vite chunk-size warning for the 583 KB 3D villa asset.
- No application containers remain running. No production deployment, DNS change, public tunnel, GitHub push, PR merge, or customer message was performed.
- Worktree changes remain local and uncommitted on `fix/p0-auth-hardening`.

Launch decision: NOT READY FOR LIVE TRAFFIC. Remaining external prerequisites include a production PostgreSQL service and tested restore, real Firebase production identity configuration and staging test identities, verified DNS/TLS/hosting for platform and partner domains, real WhatsApp provider webhook plus securely provisioned OpenPGP keys, Gmail/OpenPGP email ingestion, Google Ads and Yandex authorization/attribution, a verified bank-feed source, selected resort entitlements, verified rate/availability sources, and end-to-end tests against a real staging deployment. No safe local code change can manufacture these external credentials, services or owner decisions.

Dashboard workflow completion addendum:
- Platform owner dashboard now lists unconfirmed partner leads alongside paid/settled finance candidates and exposes the explicit lead-to-booking verification form. The server independently checks bank-feed reconciliation and lead/booking matching before attribution.
- Partner dashboard now offers a pending-invitation acceptance action after identity/domain checks; invitees must explicitly accept.
- Partner performance cards distinguish verified performance snapshots from live lead metrics and show realized margin plus both profit-share totals.
- Latest post-UI validation: TypeScript passed; full test suite 96 passed / 8 skipped / 0 failed; synthetic-key production build passed; Docker image build passed; Compose config and diff check passed; npm audit found 0 vulnerabilities.


## Further tenant isolation and lead intake hardening — local increment (2026-12-01)

- Added a default-deny tenant boundary after explicitly registered tenant routes and before legacy APIs. Partner hosts can reach only the explicitly tenant-scoped `/api/tenant/*`, `/api/platform/*`, `/api/partner/*` and authenticated profile route. All other legacy APIs are blocked on mapped partner domains, including future routes that may be added without a specific tenant guard.
- Added global private/no-store headers to all API responses, including errors and authentication failures.
- Corrected response SLA calculation: all received leads are in the denominator; unanswered leads count as SLA misses. First-response timestamps are write-once and the manual operator attestation is audit-logged.
- Booking-to-lead matching now verifies both check-in and computed check-out using the finance booking's check-in plus stay nights, as well as resort match.
- Partner MSRA intake no longer writes into or returns the shared WhatsApp intelligence repository. It writes only tenant-scoped `tenant_leads` rows and returns only that intake batch's safe fields. No cross-tenant shared intel is exposed from the partner host.
- Migration `0011_tenant_lead_contact_hints.sql` adds masked phone, masked email and country fields to partner leads. Raw contact data is not persisted. The dashboard shows masked contact hints only.
- Added server-side keyed HMAC-SHA256 contact and dedupe hashes. Intake fails closed unless `CONTACT_HASH_SECRET` is configured with at least 32 characters; no weak/unkeyed fallback is allowed. Qualification now requires a valid international phone or valid email, a known country, complete dates, a named resort and villa category. Meal-plan/transfer/rate verification fields remain quote-readiness requirements rather than disqualifying an otherwise complete lead.
- Short or missing phone values now display `Unverified / Pending` instead of a misleading synthetic `******0000`.
- Added audited partner membership suspension for platform owner and partner admin; last active partner administrator cannot be removed, and partner admins cannot suspend themselves. Suspended memberships can be re-invited through the existing invite form.
- Added partner WhatsApp contact channel visibility in the platform-owner dashboard and partner conversion percentage metrics.
- Domain challenge creation, verification and audit are transactionally linked; verification refuses to mark a domain if the underlying challenge changed during DNS lookup.
- Invitation acceptance, membership invite, entitlement grant and subdomain request writes now pair with their audit rows in transactions. Subdomain inventory additions are audited.

Verification for this increment:
- `bun run lint`: passed.
- Targeted tenant dashboard, lead identity, MSRA parser and API route tests: 30+ passing at last run; final full suite still pending.
- PostgreSQL 16 disposable local database applied migrations 0000–0011; `masked_phone`, `masked_email`, `country` columns confirmed and migration ledger contains 12 rows. Disposable database container stopped.
- Production deployment, DNS changes, provider integrations, public tunnel, GitHub push/merge and live messages remain untouched.
- `CONTACT_HASH_SECRET` is a required new production secret and must be provisioned through a secret manager, never pasted into chat. See `docs/REMAINING_LIVE_DEPENDENCIES.md` for the ordered owner/infrastructure queue.


## TimelinesAI inbound WhatsApp receiver — local increment (2026-12-01)

Read-only workspace inspection confirmed:
- WhatsApp account `+9609633388` is active in TimelinesAI (`9609633388@s.whatsapp.net`).
- The exact group is `MSRA Enquiries`, chat ID `63944051`, group JID `120363411614857194@g.us`.
- No webhook subscriptions existed at inspection time.

Implemented locally:
- `src/server/timelinesAiWebhook.ts` registers `POST /api/webhooks/timelinesai/:secret`.
- Receiver only accepts `message:received:new`, is bound to the configured group and WhatsApp account, ignores `from_me` echoes and uses provider message UID idempotency.
- TimelinesAI does not provide a verifiable signature header in its current webhook delivery contract. Receiver therefore requires a 32+ character high-entropy secret in the URL path, compared in constant time. Raw path secret must be protected from access logs and provisioned via the secret manager.
- Migration `0012_tenant_provider_webhook_events.sql` stores provider event metadata, HMAC payload digest, event status, provider time and server-received time. Tenant lead rows link to source event and store provider time separately from server receipt time.
- Raw message text and raw phone/email are not persisted. Only keyed HMAC hashes and masked contact hints are stored. No outbound WhatsApp messages are sent.
- `.env.example` and `docs/TIMELINESAI_WEBHOOK_SETUP.md` document the required runtime configuration and activation sequence.

Verification:
- `bun run lint`: passed.
- TimelinesAI webhook secret tests and tenant/API boundary tests passed.
- PostgreSQL 16 disposable database applied migrations 0000–0012 successfully; `tenant_provider_events`, `source_event_id`, and `provider_received_at` were confirmed. Migration ledger contains 13 rows. Disposable database container stopped.
- No TimelinesAI webhook was created. There is no approved public HTTPS endpoint and no deployment/DNS/tunnel approval.


## Advertising safety and OpenPGP email crypto — local increment (2026-12-01)

Advertising UI:
- Removed the local UI toggle that could set `ads_enabled=true`.
- `ads_enabled=false` is now a fixed safety lock in the client; no local UI action can unlock live spend.
- Campaign action is labelled draft-only and all campaign/KPI values carry a visible preview-only notice because Google Ads and Yandex Direct are not connected to this app runtime.
- Added `tests/ads-safety.test.ts` to prevent a regression to local unlock or unlabelled sample metrics.

OpenPGP email:
- Added `src/server/openPgpEmail.ts` for signed, encrypted PGP/MIME body generation and decryption/signature verification.
- Recipient public-key fingerprint is mandatory and pinned before encryption. Sender fingerprint is mandatory and pinned before decryption. Missing keys, missing fingerprints, wrong fingerprints or invalid signatures fail closed.
- No plaintext fallback path exists in the helper.
- Added tests for encrypted round-trip, signature verification, missing-key failure, wrong fingerprint and mandatory fingerprint pinning.
- Gmail OAuth ingestion, thread correlation, trusted recipient-key registry, production key provisioning/recovery, RFC822 assembly and delivery are still external integration work. See `docs/OPENPGP_EMAIL.md`.

Latest targeted checks: TypeScript and OpenPGP email tests passed; Ads safety test passed.


MSRA group format validation addendum:
- Read-only inspection of the existing MSRA Enquiries group showed that recent lead batches are posted as numbered compact lines by the connected account, not only as one-field-per-line forwarded enquiries.
- Extended the parser to handle numbered compact lines and common Maldives travel date ranges (cross-year, cross-month and same-month). Added tests for multi-lead batch parsing.
- Webhook handling now permits `from_me=true` only when the strict parser extracts one or more structured lead rows; generic self-sent messages remain ignored. This prevents losing the actual internal lead batches while avoiding normal outbound echoes.
- Added libphonenumber-js validation: a phone must be valid international E.164 and its country must match the stated country. Mismatches remain unqualified and add a human verification follow-up.
- The parser no longer asks for meal plan when children are present.


MSRA qualification and follow-up workflow addendum:
- Country validation uses `libphonenumber-js`; an E.164 phone must be valid and resolve to the stated country. Country-code mismatches are saved as human follow-up reasons and prevent qualification.
- Numbered compact group messages are parsed into individual lead rows. Date ranges support same-month, cross-month and cross-year formats.
- Draft follow-up sequence is now capped at four: resort fact sheet/map, official villa details, villa confirmation, and children’s ages only when children are present and ages are not already recorded. It never asks meal plan when children are present. URLs are inserted only when HTTPS links are supplied; otherwise the copy tells the agent to verify the official links first.
- Sequence is copy-only; no automatic or live WhatsApp sends.


## Owner-reviewed performance snapshots and gated resort-domain releases — local increment (2026-12-01)

- Added `src/server/partnerPerformance.ts` to compute current tenant-scoped lead, qualified lead, verified booking, response SLA and reconciled profit-share metrics.
- Platform owner can create an owner-reviewed performance snapshot with a required review note. The snapshot records the period, data hash, owner identity, review note, operator-attested response-SLA basis and finance-reconciled booking basis; an audit event is written in the same transaction.
- Subdomain approval now requires a current owner-reviewed snapshot. It fails closed when no snapshot exists or when live lead/booking/SLA/margin/share metrics have changed since the snapshot. New leads, responses or reconciled bookings therefore require a fresh owner review before more resort subdomains can be released.
- Platform and partner dashboards distinguish live metrics, current owner-reviewed snapshots and stale snapshots. Platform owner has a form to review and create the snapshot.
- Partner dashboard now includes a tenant-scoped verified booking ledger with booking reference, realized margin and partner/platform share totals; it does not disclose guest or supplier invoice details.
- Snapshot freshness tests cover lead-count, qualified-count, booking-count, response SLA, margin, both share amounts and period-end changes.

Verification: TypeScript and targeted snapshot/tenant dashboard tests passed. A new full suite/build validation is pending after this increment.

Final verification after the performance-snapshot increment:
- `bun run lint`: passed.
- Synthetic Maps-key production frontend build: passed (the key was a test sentinel, not a live Maps credential).
- Full test suite: 124 passed, 8 staging-only auth tests skipped, 0 failed (132 total).
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- `docker compose config --quiet`, `git diff --check` and final production Docker image build: passed. Re-check before handoff.
- Local production-mode container boot smoke test passed with explicit Firebase project ID and database configuration placeholders: homepage returned 200 and unauthenticated tenant context returned 401. This did not test a real production database or Firebase identity. The application smoke container was stopped/removed. At final inspection, a separate local contact-encryption smoke pair was active: `atoll-app-smoke-contact` on 127.0.0.1:33003 and `atoll-pg-smoke-contact` on 127.0.0.1:55439. Both were left untouched because they appear to belong to an existing smoke test.


## Encrypted partner lead contact details — local increment (2026-12-01)

- Added migration `0013_tenant_lead_contact_encryption.sql` and schema fields for AES-256-GCM ciphertext, nonce, authentication tag and key ID.
- Manual and TimelinesAI lead intake now require both the HMAC identity key and a valid AES-256-GCM keyring. Missing/invalid contact encryption configuration fails closed with HTTP 503; plaintext contact data is never written.
- Ciphertext is authenticated with tenant ID + lead ID as additional authenticated data, preventing a ciphertext row from being moved between tenants or lead records without detection.
- Partner administrators, sales and reservations roles can decrypt contact phone/email in the partner dashboard only when the keyring is available. Auditor roles receive masked hints only. Ciphertext/key metadata are never returned to the browser.
- Keyring supports multiple key IDs so previous keys can remain available during a staged rotation. Key provisioning and actual rotation remain owner/secret-manager tasks.
- Added crypto tests for 256-bit key validation, round-trip, tenant/lead AAD mismatch, tamper rejection and multi-key rotation.


## Final local increment notes — 2026-12-01

- Legacy shared API access now requires a registered, active, DNS-verified platform domain. Unknown/unmapped hosts are denied; partner hosts are denied legacy shared APIs; local loopback is the only development exception. The dedicated tenant-scoped routes are registered before this guard and retain their own tenant checks.
- TimelinesAI inbound source validation now requires exact matches for both chat ID and WhatsApp account ID; a missing account ID is rejected. Provider timestamps accept ISO-8601, Unix seconds and Unix milliseconds. Messages above 100 KB are rejected.
- Added AES-256-GCM encrypted lead contact storage with per-row tenant/lead authenticated data. Partner admin/sales/reservations roles may view decrypted phone/email when the secret keyring is available; auditor roles receive masked hints only. Intake fails closed if encryption is not configured.
- The latest migration is `0013_tenant_lead_contact_encryption.sql`; the journal index and timestamp are ordered after migration 0012.
- Disposable PostgreSQL 16 integration check created an owner-reviewed performance snapshot from synthetic tenant lead data; the snapshot was current immediately after creation and became non-current after a new lead was inserted. Synthetic leads, snapshot and audit rows were cleaned up. The disposable database container was stopped.


Final repository and runtime check (2026-12-01):
- Current full suite: 127 passed, 8 staging-only auth tests skipped, 0 failed (135 total).
- `bun run lint`, synthetic-Maps production build, `npm audit --audit-level=moderate` (0 vulnerabilities), Compose validation, `git diff --check` and final Docker build all passed.
- Production-mode Docker smoke: homepage 200; unauthenticated tenant context 401. It used an explicitly supplied Firebase project ID and a placeholder DB URL; this is a boot/auth-boundary smoke only, not production DB or identity verification. The app smoke container was stopped and removed.
- Migration ledger on the existing disposable PostgreSQL 16 contact-encryption smoke database reports 14 migrations; `contact_ciphertext`, `contact_key_id`, `source_event_id` and `provider_received_at` columns are present. That local smoke pair remains running on loopback ports 33003 and 55439 and was not stopped or modified.
- All changes remain local and uncommitted on `fix/p0-auth-hardening`. No deployment, DNS update, public tunnel, webhook registration, live customer message, ad spend, GitHub push or PR merge was performed.


## Read-only Google Ads and Yandex Direct reporting adapters — local increment (2026-12-01)

- Added read-only Google Ads v26 SearchStream reporting using OAuth refresh token, developer token and customer ID. It fetches campaign impressions, clicks, spend, conversions and conversion value for the last 30 days.
- Added read-only Yandex Direct API v5 campaign performance report for the last 30 days, including queued-report handling and TSV parsing.
- Added platform-owner-only API endpoints and a provider report panel in Ads Channels. Local campaign cards and KPIs remain sample previews; live reports appear only when credentials are configured.
- No provider write/mutate methods exist. `ads_enabled` remains locked false.
- Provider credentials are not configured in this environment. UTM/click-ID/subdomain attribution and verified booking revenue correlation remain unimplemented. Yandex account currency is not currently returned, so cost comparison must wait for currency confirmation.
- Setup instructions and exact environment variable names are in `docs/ADS_PROVIDER_SETUP.md`.


## Subdomain concurrency and commission input validation — local increment (2026-12-01)

- Added migration `0014_tenant_subdomain_single_active_allocation.sql`, which fails safely if duplicate active allocations already exist and then creates a partial unique index enforcing one active partner allocation per resort subdomain.
- Subdomain approval now conditionally claims only an inventory row still marked available before inserting its allocation. This prevents two concurrent platform-owner approvals from assigning the same resort subdomain to different partners.
- Subdomain allocation approvals require a recorded decision note (8–500 characters) for the audit trail.
- Partner creation and commission-term updates share a single validator: the profit-margin split must total exactly 100.00%, percentages must be in 0.01% increments, and Atoll Desk's share may not exceed 60.00%. This avoids accepting rounded splits that later fail booking attribution.
- Partner domain creation rejects malformed DNS hostnames before inserting the tenant.

Latest local validation after these changes:
- All migrations 0000–0014 applied successfully to a fresh disposable PostgreSQL 16 database; 15 migration records confirmed, encrypted lead-contact columns present, and the one-active-subdomain index present. The disposable database was stopped and removed.
- TypeScript check passed.
- Full suite: 141 passed, 8 staging-only auth tests skipped, 0 failed (149 total).
- Production frontend build passed using synthetic CI-only Firebase/Maps values (not live credentials).
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- Docker Compose configuration and `git diff --check` passed; production Docker image built successfully and runs as non-root.
- No production deployment, DNS update, tunnel, GitHub push, PR merge, WhatsApp webhook registration, customer message or ad spend change was performed.



## Final local completion pass — 2026-12-01 10:00 MVT

- Reconciled the Drizzle journal and migration files: migrations 0000–0014 are present and ordered; no journal entry references a missing SQL file.
- Applied the full migration chain 0000–0014 through bun run db:migrate against a disposable PostgreSQL 16 container using the repository's actual Drizzle configuration. Result: 39 public tables and 15 migration-ledger records. Container was removed after verification.
- Corrected the Ads safety test's stale preview-label assertion to match the current UI copy.
- Rebuilt the frontend with a synthetic Maps-key sentinel and ran the complete suite: 133 passed, 8 staging-only auth tests skipped, 0 failed (141 total). The synthetic key is only a bundle-test value, not a Google Maps credential.
- bun run lint, npm audit --audit-level=moderate (0 vulnerabilities), docker compose config --quiet, and git diff --check passed.
- Build emits a non-fatal warning because the 3D villa bundle chunk is approximately 584 KB minified; consider lazy-loading that feature before a performance-sensitive launch.
- The latest migration 0014_tenant_subdomain_single_active_allocation.sql adds a partial unique index so a subdomain cannot have multiple simultaneous active tenant allocations.
- No production deploy, DNS change, public tunnel, live webhook registration, outbound customer message, ad spend change, GitHub push, PR merge or billable resource creation was performed.

Launch status remains NOT READY FOR LIVE TRAFFIC. Outstanding owner/provider prerequisites are enumerated in docs/REMAINING_LIVE_DEPENDENCIES.md; code and local infrastructure checks cannot replace production credentials, DNS ownership, live provider delivery, selected resort portfolio, or staging acceptance evidence.

Final validation after read-only ad-provider integration (2026-12-01):
- `bun run lint`: passed.
- Synthetic Maps-key production frontend build: passed; the Maps key was a test sentinel, not a live credential. Vite reports one non-fatal 583 KB 3D asset chunk warning.
- Full test suite: 134 passed, 8 staging-only auth tests skipped, 0 failed (142 total).
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- Docker Compose config, Docker image build and `git diff --check`: passed.
- Production-mode Docker boot smoke on loopback: homepage 200; unauthenticated tenant context 401. Test container was stopped and removed. This does not validate Firebase production credentials or a real production database.
- A separate local contact-encryption smoke pair had been observed on loopback ports 33003 and 55439 and was left untouched. At final inspection, `docker ps -a` showed no remaining containers.
- Google Ads and Yandex Direct report parsers and missing-credential fail-closed paths pass tests. No live provider credentials were configured, so no provider account was queried.


## Bank reconciliation and booking settlement hardening — local increment (2026-12-01)

- Added migration `0015_treasury_bank_ledger_mapping.sql` to map each seeded bank/card/wallet account to its cash asset ledger code. The migration deliberately does not make a fresh empty database look finance-seeded; the existing deterministic finance bootstrap still runs on first use.
- Bank reconciliation now locks the statement and journal rows, requires an explicit treasury-to-asset-ledger mapping, verifies the journal is balanced, checks cash debit/credit direction against inflow/outflow, prevents duplicate statement matching, enforces consistent bank account/direction across partial matches, and prevents cumulative matched amounts from exceeding the journal cash amount.
- Booking verification now requires exact (within two cents) guest and supplier payment totals, valid unreversed AR/AP settlement journals for the same booking, and reconciled bank-feed totals matching the full invoice and supplier payable.
- Finance journals linked to reconciled bank statements or an existing finance-verified partner booking attribution cannot subsequently be reversed through the ordinary reversal route. A separately reviewed correcting journal is required instead, preserving the attribution evidence chain.
- Added pure unit tests and a live disposable-PostgreSQL smoke check covering mapped inflow/outflow reconciliation, duplicate rejection, wrong-bank mapping rejection and seed/migration correctness. The smoke database was removed after verification.


Final validation refresh after bank-reconciliation hardening:
- Fresh disposable PostgreSQL 16 database: migrations 0000–0015 applied (16 migration records). All five seeded treasury accounts were populated with their matching asset-ledger codes, including the new MVR ledger account.
- Live DB smoke: finance seed/bootstrap completed; a balanced bank inflow and outflow reconciled successfully; duplicate statement reconciliation was rejected; a mismatched bank-account mapping was rejected. The disposable DB and container were stopped and removed.
- Full suite: 141 passed, 8 staging-only auth tests skipped, 0 failed (149 total).
- TypeScript, production frontend build, Docker image build, Compose validation, `git diff --check`, and `npm audit --audit-level=moderate` all passed. npm audit reports 0 vulnerabilities.
- The Vite build still reports one non-blocking large-chunk warning for the 3D model chunk (583.52 kB raw / 145.24 kB gzip); the build completes successfully.


## Production Host-header boundary — local increment (2026-12-01)

- Removed the unconditional `.localhost`/loopback bypass from the legacy API boundary. Production only permits loopback hostnames when `ATOLL_ALLOW_LOCALHOST_API=true` is explicitly configured; the default is deny. Non-production test/dev modes may use loopback automatically.
- The opt-in is restricted to `localhost`, `127.0.0.1` and `::1`; arbitrary `*.localhost` host headers are not trusted.
- The same rule is applied to the WhatsApp legacy API boundary, preventing a partner-domain user from spoofing a localhost Host header to reach shared APIs.
- Added tests for production default-deny, explicit loopback opt-in, and rejection of arbitrary `.localhost` hostnames.


## No-card PostgreSQL option researched — 2026-12-01

- Neon Free is currently listed at $0 with no credit card required; it includes 100 CU-hours per month per project, 1 GB storage per project and 5 GB network transfer. Compute scales to zero after five minutes idle and is suspended if the free quota is exhausted.
- This makes Neon Free a viable pilot/staging database under the no-card constraint, but not a production-availability guarantee. The owner must explicitly accept the usage caps and no-SLA trade-off before the project is created or guest data is stored.
- Official source: https://neon.com/pricing (pricing page last updated November 4, 2026).

## Verified Google Cloud / Firebase state — 2026-12-01 (read-only refresh)

The earlier statements that no Cloud Run services exist and that the Google Cloud project has billing disabled are superseded by this inspection. No cloud resources were created or changed during this refresh.

- Firebase CLI is configured with project `maldives-live-6424`; Firebase Hosting target `app` maps to site `atoll-1c113`. Both the Firebase project and `maldivesagent-72de7-492913` report billing enabled. The active local gcloud identity is `learnersds@gmail.com`; it cannot inspect the separate project `atoll-1c113` as a GCP project, although Firebase Hosting site listing through Firebase CLI can see that site.
- Cloud Run services exist in `maldivesagent-72de7-492913` / `us-west1`: `atoll-desk`, `atoll-desk-staging`, and `atoll-desk-preview` (plus unrelated services). The staging service is Ready on revision `atoll-desk-staging-00001-svs`; direct unauthenticated HTTP requests return 403.
- Production Cloud Run service `atoll-desk` currently routes 100% traffic to revision `atoll-desk-00014-7wk`, image digest `sha256:9bb6b81b78b235e07adc5b8429265dfb4bd113a26d0cdded5f26a35bcd9ec043`. Its latest service template references the missing image `us-west1-docker.pkg.dev/maldivesagent-72de7-492913/atoll-staging/atoll-desk:d2d4313`; Cloud Run reports the latest configuration not Ready because that image cannot be found. The active traffic revision remains healthy. Do not assume the active revision contains the current local worktree.
- Artifact Registry repository `atoll-staging` currently lists `app:49e60d6` and `migration-runner:49e60da`; it does not list the referenced `atoll-desk:d2d4313` image. Repository `cloud-run-source-deploy` contains older `atoll-desk` digests, including the active `9bb6...` digest and a tag `authorization-v2`; neither should be substituted for the current local build without provenance and verification.
- Cloud SQL instances visible in this project are `atoll-desk-staging-pg` (PostgreSQL 16, RUNNABLE, `db-f1-micro`) and `ai-studio-3ca8daf3` (PostgreSQL 18, RUNNABLE). No dedicated production-named Atoll Desk Cloud SQL instance is visible. The staging Cloud SQL instance is an existing potentially billable resource; it was not created or changed in this work.
- Secret Manager currently lists `atoll-desk-staging-sql-password`, `atoll-desk-staging-timelinesai-token`, `atoll-gemini-api-key`, `atoll-maps-api-key` and `atoll-sql-password`. The latest production service template refers to `prod-*` secret names that are not present in this listing. The active revision uses the older `atoll-sql-password`, `atoll-gemini-api-key` and `atoll-maps-api-key` references. Secret values were not read or printed.
- HTTP checks: production Cloud Run homepage 200; `/api/finance/health` 200 JSON; `/api/health` 404. Staging requests without an identity token return 403. Firebase Hosting homepage 200; `/api/health` and `/api/finance/health` return 200 HTML (the SPA fallback), not backend API responses.
- The current repository `.firebaserc` points at `maldives-live-6424`, with Hosting target `app` mapped to site `atoll-1c113`; `firebase.json` rewrites all paths to `/index.html`. No API-to-Cloud-Run rewrite is configured.

### Safe recovery sequence (not executed)
1. Rebuild the intended local source revision and record its Git SHA and immutable image digest.
2. After explicit authorization for Artifact Registry storage/potential charges, publish that exact image to the intended repository; do not reuse an unrelated tag or guess that `authorization-v2` is the right release.
3. After explicit deployment authorization, create a Cloud Run revision using the verified immutable digest with `--no-traffic`; validate health, database connectivity, migrations, authentication and role boundaries against staging first.
4. Only after explicit production approval, route production traffic with a documented rollback target. Do not point Firebase Hosting `/api/*` at the SPA fallback; configure a verified backend route before calling Firebase Hosting full-stack.

Billing being enabled does not itself authorize resource creation, image uploads, deployment, traffic changes or DNS changes. Existing Cloud SQL/Cloud Run resources may incur charges; no cost estimate or billing-budget guarantee has been verified.

## Local production-mode integration verification — 2026-12-01

- Built `atoll-desk:local` from the current worktree with the production Dockerfile; the image build completed successfully.
- Started a disposable PostgreSQL 16 container bound only to `127.0.0.1:55432`, applied migrations 0000–0015 successfully, and confirmed 16 Drizzle migration records plus the `tenants`, `tenant_leads` and `treasury_accounts` tables.
- Started the application in production mode against that disposable local database with test-only contact-encryption values. `/` returned 200; `/api/finance/health` returned `200 {"ok":true}`; anonymous `/api/tenant/context`, `/api/finance/state` and `/api/whatsapp/bridge-status` returned 401 with `private, no-store` headers. `/api/health` is not a registered route and returned 404; use `/api/finance/health` as the existing database probe.
- Hardened TimelinesAI message-size validation to enforce the 100 KB limit in UTF-8 bytes (including multibyte emoji/text); added boundary regression tests and updated the architecture assertion.
- Started the Docker image locally with an explicit Firebase project and a deliberately unreachable loopback-only test database target. The container started and served `/` with 200; protected tenant, finance and WhatsApp routes returned 401 with private no-store headers. Database health was not claimed for this isolated container smoke.
- Removed the disposable PostgreSQL container, stopped the local test server, and confirmed no test containers remained. Existing user services were not stopped or changed.
- No production database, cloud resource, registry upload, deployment, traffic, DNS, tunnel, GitHub push/merge or live message was changed.

## Current release disposition — 2026-12-01

The public Cloud Run application is live on the hardened revision `atoll-desk-00025-jj4`. Anonymous finance and WhatsApp data exposure was corrected and rechecked on the production URL. This is a production security hotfix, not a declaration that all product modules are operational.

Outstanding release gates: tenant schema migrations 0005–0014 plus backup/restore evidence; production contact-encryption secrets; authenticated Firebase login and role test; Maps key rebuild; TimelinesAI webhook and encrypted media/session configuration; Gmail OAuth and OpenPGP key provisioning; Google Ads/Yandex account authorization plus a technically enforced per-property daily budget stop; Firebase Hosting API routing; DNS/TLS verification; resort portfolio selection; and 8 staging authorization tests. No production migration or provider-account mutation has been performed. PR #1 remains unmerged and the current release is not committed/pushed to GitHub.

## Frontend/readiness completion increment — 2026-12-01

Local implementation completed:
- Platform schema-bootstrap fallback now admits only a verified Firebase email that is in ATOLL_ADMIN_EMAILS, on an exact host in ATOLL_PLATFORM_HOSTS, and only when PostgreSQL specifically reports missing tenant_domains. It supplies the platform_superuser context needed for the platform workspace; partner hosts and unrelated schema errors remain denied.
- Read-only admin-only GET /api/system/readiness inspects PostgreSQL table names and deployment configuration presence without exposing secrets or customer records.
- New responsive Release Readiness screen is platform-admin-only in navigation and labels configured-but-unverified providers as requiring verification.
- Shared ValidatedForm now owns native form constraint validation, accessible error summaries, aria-invalid/describedby state and first-invalid focus; product forms have been migrated.
- DESIGN.md, UX-CONTRACT.md and premium-ui.json establish and lint the product UI contract.

Verification:
- TypeScript passed.
- 160 tests passed, 8 staging-only authorization tests skipped, 0 failed (168 total).
- Production frontend build passed.
- Frontend Design Premium strict audit: 0 findings.
- DESIGN.md lint: 0 errors, 0 warnings.
- npm audit: 0 vulnerabilities.
- Docker linux/amd64 build and localhost runtime smoke passed; homepage 200, anonymous readiness/tenant/finance APIs 401 with private/no-store headers.
- No visual browser review was possible because no connected browser context was available.
- This increment remains local/uncommitted and has not been deployed. The production service is still on the previously deployed security hotfix revision. Do not claim the new readiness screen or platform fallback is live until a reviewed deployment is explicitly approved.

External release gates remain: tenant migrations and recoverable database backup/export; authenticated production identity and role test; restricted Maps key; TimelinesAI provider registration and real inbound test; Gmail OAuth/thread/attachment/OpenPGP runtime; Google Ads/Yandex account verification and enforceable daily spend-stop; Hosting API rewrites and DNS/TLS verification; resort portfolio selection and verified rate/availability sources; and staging identities for the 8 skipped tests.
