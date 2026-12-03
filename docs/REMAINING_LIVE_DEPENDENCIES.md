# Atoll Desk — remaining live-launch dependencies

This is the ordered owner/infrastructure queue. These items are not represented as complete until the evidence listed under each item exists. Do not bypass the safety gates to make the dashboard appear live.

## 1. Secure lead identity key
- [ ] Provision `CONTACT_HASH_SECRET` through the runtime secret manager (minimum 32 random characters).
- [ ] Keep the same HMAC key across all app replicas and environments that share the same tenant database.
- [ ] Provision `LEAD_CONTACT_ENCRYPTION_KEYRING` with AES-256 (32-byte) keys and `LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID`.
- [ ] Retain previous key IDs during rotation and document a controlled decrypt/re-encrypt procedure.
- [ ] Verify lead intake returns 503 if either the HMAC key or encryption keyring is missing/invalid.
- Acceptance: two replicas produce identical HMAC contact/dedupe keys; raw phone/email are never stored as plaintext; ciphertext is AES-256-GCM authenticated to tenant+lead ID; no weak-hash or plaintext fallback.

## 2. Production database and recovery

**No-card candidate identified (not yet provisioned):** Neon Free currently advertises $0 pricing with no credit card required, 100 CU-hours/month per project, 1 GB storage per project and 5 GB monthly network transfer. Its compute scales to zero after five minutes idle and is suspended if monthly quotas are exhausted; the Free plan does not provide the same production guarantees as a paid plan. Official details: https://neon.com/pricing. It is a viable zero-card pilot/staging option only if the owner accepts the usage caps and absence of a production SLA. Do not create the project or store guest data until the owner approves this trade-off.
- [ ] Select a production PostgreSQL host compatible with the no-card/free constraint, or explicitly approve a paid host if no viable free option exists.
- [ ] Provision production credentials outside chat and connect the app runtime.
- [ ] Apply migrations 0000–0015.
- [ ] Enable encrypted backups and retention.
- [ ] Perform a restore into an isolated database and record the result.
- Acceptance: migrations pass, app health check succeeds, backup restore is demonstrated, database access is restricted to the app and authorized operators.

## 3. Production identity and staging test identities
- [ ] Confirm the Firebase project and production audience/client configuration.
- [ ] Provision verified platform-owner and partner test identities in staging.
- [ ] Test expired, revoked, wrong-audience, unverified-email, suspended-membership and cross-tenant access cases.
- Acceptance: all 8 currently skipped staging auth tests run and pass against the intended staging identity provider.

## 4. Platform and partner domains
- [ ] Confirm ownership and DNS provider access for `atolldesk.xyz` and `reservationsandsales.com`.
- [ ] Publish the TXT challenge produced by the platform dashboard for each domain.
- [ ] Verify TXT ownership, configure HTTPS/TLS and route both domains to the app.
- [ ] Add the optional `reservationsandsales.atolldesk.xyz` alias only if the owner wants it.
- Acceptance: domain verification passes and requests on each host resolve to the correct tenant. Do not allocate resort subdomains until inventory, entitlement, DNS and TLS are all ready.

## 5. WhatsApp live intake
- [ ] Select and authorize the WhatsApp provider/inbox integration for the MSRA enquiries line.
- [ ] Configure the secret-authenticated HTTPS inbound webhook to the tenant-scoped intake endpoint.
- [ ] Verify the high-entropy webhook URL secret, strict chat/account allowlist, message-UID idempotency, replay handling, message timestamps and country normalization.
- [ ] Validate provider media/attachment event formats before implementing secure PDF/image/video capture, malware scanning, object storage, retention and tenant-scoped retrieval; current webhook intake handles structured text leads only. TimelinesAI does not currently provide a verifiable event signature header, so the endpoint must remain protected by the URL bearer secret and HTTPS.
- [ ] Provision WhatsApp session encryption keys in the secret manager; no plaintext session fallback.
- [ ] Test the four-prompt lead workflow and human approval for every outbound message.
- Acceptance: an inbound test message appears once in the correct tenant with server-received time; no shared-intelligence data is returned to partner hosts; no message can be sent automatically.

## 6. Email and OpenPGP
- [ ] Authorize the intended Gmail inboxes and thread access.
- [ ] Provision OpenPGP key material and recovery procedure securely.
- [ ] Implement inbound enquiry correlation, duplicate detection and outbound draft creation.
- [ ] Add a trusted recipient-key registry, key expiry/revocation checks, MIME parsing and safe attachment encryption; the current OpenPGP helper encrypts/verifies message bodies only.
- [ ] Enforce encryption for every outbound message; fail closed if recipient encryption is unavailable.
- Acceptance: staging round-trip decrypts correctly, thread correlation is correct, and no plaintext fallback is possible.

## 7. Google Ads and Yandex
- [ ] Confirm the intended Google Ads account and grant least-privilege API access.
- [ ] Confirm the Yandex Direct account and API access.
- [ ] Implement OAuth/token refresh, campaign/account scoping, spend/click/conversion ingestion and partner attribution.
- [ ] Normalize provider currencies/time zones and correlate UTM/click IDs, landing subdomains, tenant leads and verified bookings before calculating ROAS or partner performance.
- [ ] Require platform-owner approval before partner campaign creation or changes.
- Acceptance: read-only account reports match each provider dashboard; test conversions attribute to the correct tenant; no spend-changing action occurs without explicit approval.

## 8. Finance and booking verification
- [ ] Connect a trusted bank-feed source or import signed bank statements through a controlled reconciliation workflow.
- [ ] Validate guest AR, supplier AP, journals and inflow/outflow matching.
- [ ] Test booking attribution, duplicate booking prevention and 50/50 Reservations & Sales margin split.
- Acceptance: booking is counted only after full settlement and reconciliation; platform share never exceeds 60% of realized booking profit margin.

## 9. Resort portfolio, rates and availability
- [ ] Platform owner selects the initial resort/property entitlements.
- [ ] Populate only verified resort subdomain inventory.
- [ ] Connect trusted supplier rate and availability sources with timestamps and expiry.
- [ ] Ensure unverified, stale or unavailable rate data blocks quotes.
- Acceptance: a quote is produced only from a current verified rate and availability response; no seed data is presented as live.

## 10. End-to-end release and mobile access
- [ ] Run the full staging suite including authentication, tenant isolation, webhook authentication, rate/availability, finance, email and WhatsApp flows.
- [ ] Complete security review of all APIs, storage, logs, backups and provider secrets.
- [ ] Review GitHub PR #1 and required checks; merge only after explicit approval.
- [ ] Obtain explicit production deployment approval.
- [ ] Configure private iPhone access only after the user approves the selected secure access method.
- Acceptance: documented rollback plan, health monitoring, error alerting, backup restore proof and successful staging sign-off.

## Current local implementation evidence
- Platform-owner and partner dashboards, tenant/domain membership controls, resort entitlements, performance-gated subdomain requests, booking attribution and commission audit history are implemented locally.
- Partner domains default-deny legacy shared APIs. Unmapped hosts are also denied; legacy APIs require an active, DNS-verified platform domain (local loopback is the only exception and is disabled in production unless `ATOLL_ALLOW_LOCALHOST_API=true` is explicitly set for the loopback-only Caddy gateway). All API responses are marked private/no-store.
- Partner WhatsApp intake writes only tenant-scoped lead records; phone/email are AES-256-GCM encrypted at rest, keyed HMAC digests support deduplication, masked hints support restricted roles, and no raw phone/email or shared WhatsApp intelligence is stored.
- Response SLA counts unanswered leads as failures; manual response timestamps are audited as operator attestations.
- Membership suspension protects the last active partner administrator; suspended members can be re-invited.
- Bank reconciliation validates mapped cash-ledger accounts, balanced journals, inflow/outflow direction and cumulative statement totals. Booking attribution requires exact paid totals, reconciled bank-feed amounts and unreversed settlement journals; attributed journals cannot be reversed through the ordinary reversal path.
- Migrations 0000–0015 have been applied successfully to a disposable local PostgreSQL 16 database (16 migration records). The tenant lead table contains `contact_ciphertext`, `contact_key_id`, `source_event_id` and `provider_received_at`.
- No production deploy, DNS update, public tunnel, GitHub push/merge, live WhatsApp message or ad spend change has been performed.

### Verified WhatsApp connection detail
The existing TimelinesAI QR account is already active on `+9609633388`; the MSRA Enquiries group is chat ID `63944051`. No webhook subscription exists. The Atoll Desk receiver and idempotent tenant-scoped persistence are now implemented locally. Activation still requires an approved public HTTPS endpoint, secure runtime secrets and explicit approval to register the webhook. See `docs/TIMELINESAI_WEBHOOK_SETUP.md`.

### Advertising and email crypto implementation status
- Ads UI is now explicitly preview-only; the local UI cannot unlock `ads_enabled`. Read-only Google Ads v26 and Yandex Direct v5 reporting adapters and platform-owner endpoints are now implemented. Provider authorization and live reporting remain outstanding until the server credentials are provisioned. Campaign mutation remains deliberately disabled. Click-ID/UTM/subdomain attribution and verified booking revenue correlation are still outstanding. No direct Yandex Direct connector is currently available in the connected app tools; Google Ads connectors surfaced in plugin discovery are separate ChatGPT-side services and do not automatically connect the Atoll Desk runtime.
- OpenPGP PGP/MIME encryption/decryption helpers are implemented and tested locally, with mandatory fingerprint pinning and no plaintext fallback. Gmail ingestion, RFC822 assembly/delivery, verified recipient-key registry, key provisioning and recovery remain outstanding. See `docs/OPENPGP_EMAIL.md`.

### Partner growth release gate
A platform owner must create a reviewed performance snapshot for each partner before approving an additional resort subdomain. The snapshot records a review note and data hash; it becomes stale automatically when leads, responses, verified bookings, realized margin or profit-share totals change. Response SLA is based on operator-attested first-response timestamps and must be reviewed by the platform owner. DNS/TLS verification and resort entitlement remain separate gates after allocation.



## Latest local verification — 2026-12-01
- [x] Disposable PostgreSQL 16 applied migrations 0000–0015 using the repository's Drizzle migration runner; 16 migration-ledger records, encrypted lead-contact columns, the active-subdomain unique index and treasury ledger mappings were confirmed. The disposable container was removed after the check.
- [x] bun run lint passed.
- [x] Synthetic-only Maps bundle build passed; the synthetic key is not a usable Google credential.
- [x] Full test suite: 142 passed, 8 staging-only authorization tests skipped, 0 failed (150 total).
- [x] npm audit --audit-level=moderate: 0 vulnerabilities.
- [x] docker compose config --quiet and git diff --check passed.
- [x] Final Docker image rebuild passed after the latest host-boundary and finance-reconciliation changes. Disposable PostgreSQL verification containers were removed.
- [ ] Run the 8 staging-only auth tests against a real staging Firebase project and identities.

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

## Additional live unauthenticated API check — 2026-12-01 (read-only)

A fresh unauthenticated HTTP check against the currently public Cloud Run URL found a release-blocking discrepancy between the locally tested worktree and the live service:

- `GET /api/tenant/context` returned 404 HTML (route absent on the live revision).
- `GET /api/finance/state` returned 200 JSON without an Authorization header. The response included finance ledger/account metadata. The response cache header was `private`, without the expected `no-store` directive.
- `GET /api/whatsapp/bridge-status` returned 200 JSON without an Authorization header. The response exposed local bridge host/port and connection-state metadata. The response cache header was `private`, without the expected `no-store` directive.
- Public homepage and `/api/finance/health` remain reachable.

This means the currently serving Cloud Run revision does **not** demonstrate the authentication and no-store protections verified in the current local worktree. Treat the live app as a homepage/demo only; do not enter guest, partner, financial or provider credentials or use it for operational work until a reviewed, authorized release has passed live anonymous-route tests. No request with credentials was made and no live data was modified.

Required release gate: deploy the locally verified revision only to an isolated staging target first (with explicit infrastructure authorization), prove the finance and WhatsApp routes return 401 to anonymous requests and carry `Cache-Control: private, no-store`, then complete authenticated role/tenant tests. Production traffic remains untouched pending separate explicit approval.

## Production canary recovery update — 2026-12-01

- Built and published an immutable linux/amd64 image from the current local worktree to the existing Artifact Registry repository. The tested image passed local production-mode checks: homepage 200, anonymous finance/WhatsApp/tenant routes 401 with private, no-store.
- Created Cloud Run revision atoll-desk-00024-4xb as a 0%-traffic tagged canary, preserving the existing app + Cloud SQL proxy containers, service account, public homepage routing and the old revision at 100%.
- Direct canary tests confirmed the homepage returns 200 and anonymous WhatsApp/tenant APIs return 401. Finance APIs returned 503 because the existing production database does not contain tenant_domains; Cloud Run logs show PostgreSQL 42P01 for that relation.
- The current Cloud SQL instance is PostgreSQL 18 Developer edition with automated backups disabled; backup-list operation is unsupported for this edition. Production migrations are therefore not being applied without a verified backup/export and schema inventory.
- Added a narrowly scoped temporary compatibility path: only an exact hostname listed in ATOLL_PLATFORM_HOSTS may pass the legacy platform-host boundary when PostgreSQL specifically reports that tenant_domains is missing. All route-level Firebase authentication and role checks remain mandatory. Partner domains, arbitrary hosts, other missing tables and all other database errors remain denied. This is a temporary bridge, not a substitute for migrations or full tenant isolation.
- Current canary remains isolated at 0% until the patched image has been rebuilt and the tagged revision passes the live 401/no-store and health checks. No finance or tenant migrations have been run on the production database.
- Full local checks before this small compatibility patch were 145 passed, 8 staging-only skipped, 0 failed; TypeScript, production frontend build, dependency audit (0 vulnerabilities) and git diff --check passed. The compatibility tests are separately run after the patch; the full suite must be repeated before promotion.
- The compiled Maps key in the canary image is a non-production placeholder because the runtime Maps secret cannot replace a Vite build-time browser key after compilation. Rebuild with the valid public Maps key before claiming Maps functionality.

## Production security hotfix promoted — 2026-12-01

The following supersedes the earlier “production traffic remains untouched” statements above.

- Production Cloud Run service `atoll-desk` now routes 100% of traffic to revision `atoll-desk-00025-jj4` (tag `security-hotfix-2`). The previous revision `atoll-desk-00014-7wk` is retained for rollback and receives 0%.
- Live main URL: `https://atoll-desk-rhiad5tcea-uw.a.run.app`.
- Live checks against the main URL after promotion:
  - `GET /` → 200.
  - `GET /api/finance/state` → 401 without a bearer token.
  - `POST /api/finance/journals` → 401 without a bearer token.
  - `GET /api/whatsapp/bridge-status` → 401 without a bearer token.
  - `GET /api/tenant/context` → 401 without a bearer token.
  - Each tested API response has `Cache-Control: private, no-store, max-age=0`.
  - `GET /api/finance/health` → 200 with only `{\"ok\":true}`.
- The Cloud Run public invoker setting remains enabled for the public homepage. API protection is enforced in the application; the old revision was replaced on traffic after the new revision passed the same checks.
- New Cloud Run revision uses the existing Cloud SQL proxy sidecar and same PostgreSQL Developer instance. No database migration, row update, or financial transaction was executed.
- The production database still lacks `tenant_domains`. The current application uses an exact hostname allowlist in `ATOLL_PLATFORM_HOSTS` as a temporary platform-host compatibility path only for PostgreSQL error 42P01 naming `tenant_domains`. Route-level Firebase authentication and role checks remain required; partner/custom domains and other database errors remain denied. The full tenant dashboard still needs migrations 0005–0014 and an auditable backup/restore plan.
- Automated Cloud SQL backups are disabled on the Developer edition instance, and normal backup listing is unsupported. Do not apply tenant or finance migrations until a verified backup/export and schema inventory exist.
- Authenticated sign-in, Firebase token revocation-check permissions, and admin workflow were not end-to-end tested because no test identity/token was available in this release session. Anonymous protection was tested on the live service.
- The image was built from the local worktree and pushed to the existing Artifact Registry repository. This release has not been committed or pushed to GitHub; PR #1 remains open. No PR approval or merge was performed.
- Full local test suite after the compatibility patch: 147 passed, 8 staging-only authorization tests skipped, 0 failed (155 total). TypeScript check passed, production frontend build passed (with the known 583.52 KB raw 3D chunk warning), npm audit reported 0 vulnerabilities, and `git diff --check` passed.
- Maps is not fully functional in this image: the Vite build uses a non-production placeholder because the actual Google Maps API key was not retrieved into the build. Rebuild with the correctly restricted key before enabling map use.
- Firebase Hosting site `atoll-1c113.web.app` still rewrites `/api/*` to the SPA fallback. Use the Cloud Run URL above for the live application and APIs until a verified backend rewrite is configured.
- TimelinesAI webhook registration, production contact-encryption keyring, Gmail/OpenPGP keys and OAuth, Google Ads/Yandex credentials and spend controls, DNS verification for `atolldesk.xyz` and `reservationsandsales.com`, partner tenant migrations, resort entitlements and the eight staging authorization tests remain incomplete.

## Platform readiness UI and schema-bootstrap access — local increment

- Added a verified-admin-only platform-host compatibility path for the specific PostgreSQL undefined-table error naming tenant_domains. It requires the exact hostname to be present in ATOLL_PLATFORM_HOSTS, a verified Firebase email, and the same email in ATOLL_ADMIN_EMAILS. It does not apply to partner domains, wildcard subdomains, unverified accounts or any other missing table.
- Added the read-only GET /api/system/readiness endpoint. It requires Firebase authentication and the admin role, inspects only PostgreSQL information-schema table names and configuration presence, and returns no secret values or customer records.
- Added a platform-only Release Readiness module with database/core schema/tenant schema, contact encryption, WhatsApp session encryption, TimelinesAI, Gmail/OpenPGP, Google Ads, Yandex, hard spend-stop, domain routing, resort portfolio and Maps build-key status. Configured credentials are labelled as needing verification, not connected/passed.
- Added project design context (DESIGN.md) and interaction contract (UX-CONTRACT.md) based on the existing Plus Jakarta Sans / DM Sans / IBM Plex Mono, slate/teal product language and existing Tailwind runtime tokens. Added visible global scrollbars with forced-colors fallback.
- Local focused tests cover exact-host admin fallback, missing-table discrimination, readiness status evaluation, secret-value exclusion, admin-only API route registration and platform-only navigation.
- This increment is local only. It has not been deployed, and production configuration values have not been changed. The live service must be rebuilt and deployed only after explicit approval.

## Final local verification for readiness/form design increment — 2026-12-01

- TypeScript: passed.
- Full suite: 160 passed, 8 staging-only authorization tests skipped, 0 failed (168 total).
- Production Vite build: passed. Existing non-blocking 3D asset chunk warning remains (583.52 KB raw / 145.24 KB gzip).
- Frontend Design Premium strict source audit: 0 errors, 0 warnings, 0 unresolved findings.
- DESIGN.md lint: 0 errors, 0 warnings.
- npm audit: 0 vulnerabilities.
- git diff --check: passed.
- Production Docker image build: passed for linux/amd64, local image digest sha256:8c12ddac831dd816a1a5f302cda49e99707fa0e8299eb47e59ccf3582aebf815.
- Docker runtime smoke: homepage 200; anonymous /api/system/readiness, /api/tenant/context and /api/finance/state each returned 401 with private/no-store headers. Temporary container removed.
- Current live Cloud Run revision configuration was read-only checked: ATOLL_ADMIN_EMAILS contains the platform admin address and ATOLL_PLATFORM_HOSTS is present. The new exact-host tenant middleware fallback and readiness module are local code and are not yet in production.
- No production deploy, DB migration, cloud resource creation, provider mutation, DNS change, live message, GitHub push or merge was performed.
