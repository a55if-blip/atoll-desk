# Partner Go-Live Runbook — Reservations & Sales

**Last evidence check:** 2026-12-03
**Partner host:** reservationsandsales.atolldesk.xyz
**Production project:** maldivesagent-72de7-492913
**Cloud Run region:** us-west1

## Current release and security status

| Gate | Verified state | Result |
|---|---|---|
| CI | Release branch commit ba813fe passed CI; local go-live hardening is in a separate worktree and is not deployed | Code CI green; new work not released |
| Production traffic | Existing production revision remains at 100%; candidate revision is Ready at 0% | No cutover |
| Recovery | Production dump checksum matched its manifest and an isolated PostgreSQL 18 restore completed | Recovery evidence exists; rehearse the exact migration set against the restored copy before production DDL |
| Staging identity isolation | Staging authorization suite has 11/11 checks passing | Staging gate green; not real-user acceptance |
| Production Firebase identities | Both the Atoll Desk platform-admin and Reservations & Sales partner-admin accounts exist; both currently have emailVerified=false | Blocked: each owner must complete Firebase email verification |
| Partner DNS | No A or CNAME answer for reservationsandsales.atolldesk.xyz | Blocked |
| Cloud Run domain mapping | No mapping exists for the partner host | Blocked |
| TimelinesAI | The connected QR account is active (connected 2026-11-30); webhook subscription list is empty | Provider account active; Atoll Desk event intake not connected |
| Google Ads | Read-only reporting client exists; required production credentials are absent | Not accepted |
| Yandex Direct | Read-only reporting client exists; token and client login are absent | Not accepted |
| Gmail/OpenPGP | OpenPGP email helper exists, but Gmail OAuth, mailbox ingestion, thread correlation, recipient-key registry and PGP/MIME delivery are not integrated into runtime | Not accepted |
| Resort/rate portfolio | Ministry registry collection fetched 1,314 rows / 1,312 unique on 2026-12-02T19:26:16Z: 178 resorts, 17 hotels, 848 guesthouses, 163 liveaboards, 3 marinas, 103 homestays; bareboat had no rows. Collection only; not yet persisted to staging DB. No current supplier contract/rate/availability evidence was approved. | No live quote claims |

## What is implemented in code

- Tenant access resolves from verified Firebase identity, request Host, verified domain and active membership. Partner access remains fail-closed.
- The Ministry of Tourism registry parser and staging sync exist. Imported records are stored in ministry_catalog_staging with pending_review status.
- Platform-only Ministry catalogue APIs are available in the current worktree: POST /api/platform/catalog/ministry-sync stages the official registry; GET /api/platform/catalog/ministry-review lists review records; PATCH /api/platform/catalog/ministry-review/:sourceId records approve/reject decisions. They require Firebase authentication, tenant resolution and platform_superuser membership. Review decisions are audit-logged and never create commercial properties, rates, availability or partner entitlements.
- The existing /api/internal/catalog/ministry-sync scheduled endpoint remains secret-protected, but CATALOG_SYNC_SECRET is not configured in production or staging.
- The review API and dashboard are pushed in PR #3 and CI passed. They have not been merged, deployed or exercised against the production database.
- The platform-admin review API and Partner & Platform dashboard provide a paginated Ministry review queue, official registry sync, audit-logged approve/reject actions, evidence-backed commercial-property promotion, and a supplier-rate/availability submission path. Promotion requires recent field evidence and an active supplier agreement; supplier-rate verification requires fresh source and date-scoped availability evidence under the active tax-rule version. Partner entitlements are blocked unless a current evidence-backed supplier rate exists. Ministry approval alone does not create a commercial property. The existing entitlement-grant route only applies to already-existing commercial properties, and the readiness check reports that no initial partner resort portfolio has been approved. The evidence-backed property-enrichment/promotion and supplier-rate workflow is implemented in PR #4 (CI passed) but is not merged or deployed. No commercial properties have been promoted and no partner entitlements have been granted; current supplier-rate evidence is still required.
- The Ministry registry confirms facility identity, registered category, operating status and available property facts. It does not confirm commercial contracts, room availability, stop-sales, negotiated rates, taxes, transfers or partner entitlement.
- A live collection run completed with 1,314 rows / 1,312 unique and zero failed categories. An earlier attempt encountered a guesthouse CSV HTTP 500; the importer now reports per-category failures and continues with successful categories. Resort-source failure remains fatal. The latest collection was read-only and did not persist records.
- Historical supplier evidence: Veligandu issued a date-specific offer on 2026-11-17 for 1–14 Apr 2027, two adults, Full Board. Sunset Ocean Villa was USD 630.20 per villa/night plus USD 800 shared round-trip seaplane, total USD 8,992.60 for 13 nights; Sunset Ocean Pool Villa was USD 938.90/night plus USD 800, total USD 13,005.70. The quote stated 17% TGST and USD 12/person/night Green Tax included, net/non-commissionable, Full Board beverages excluded, cancellation within 14 days fully chargeable, and no allocation held. It expired after 48 hours (2026-11-19 UTC). Historical evidence only; do not use as a current sellable rate. The later proforma invoice is booking-specific, not a general rate sheet.
- Recent Gmail and WhatsApp searches did not surface an unexpired supplier rate sheet. A general partner discount message lacked property, stay dates, room category and availability evidence; it is not a sellable rate.

## Ordered resolution sequence

### 1. Complete real admin identity acceptance

1. Open the Firebase verification email for the Atoll Desk platform-admin account and complete verification.
2. Open the Firebase verification email for the Reservations & Sales partner-admin account and complete verification.
3. Sign in separately with each identity; do not set emailVerified manually or use a synthetic staging token as a substitute.
4. After the tenant/domain migration is applied, test the platform dashboard and partner dashboard with real production Firebase ID tokens.
5. Verify that the partner admin can access only the Reservations & Sales tenant and cannot access the platform admin workspace or another partner tenant.
6. Verify the platform admin can manage the verified partner domain and entitlement records.

### 2. Rehearse and apply tenant/partner migration

1. Take a fresh, checksum-verified recovery point and confirm it is retrievable.
2. Restore it into an isolated PostgreSQL 18 instance and inspect the restored schema.
3. Run the exact release migration set against that restored copy; record migration output, table inventory and rollback evidence.
4. Confirm the production change window, operator, rollback revision and restore path.
5. Apply migrations to production only after the rehearsal passes.
6. Seed the platform tenant, Reservations & Sales tenant, tenant domain, active memberships, selected property entitlements and contractual commission terms.
7. Preserve the agreed commercial terms: 50/50 split of verified booking profit margin; Atoll Desk share must never exceed 60% of that margin. Record the contractual basis, effective dates and audit history.
8. Run authenticated production acceptance with the two real identities and verify cross-tenant isolation before DNS cutover.

### 3. Verify and map the partner domain

1. Create the partner domain row only after the tenant exists.
2. Use the platform-admin domain-verification flow to create a TXT challenge.
3. Publish the exact TXT value returned by the application in the authoritative DNS zone.
4. Verify the TXT challenge and confirm the domain row is marked verified.
5. Create the Cloud Run domain mapping for reservationsandsales.atolldesk.xyz.
6. Publish only the DNS A/AAAA/CNAME records returned by Google for that mapping; do not guess record values.
7. Wait for the managed certificate to become active.
8. Test HTTPS, Host-to-tenant resolution, /api/me, partner dashboard access and denial on the platform host.

### 4. Stage and approve resort/property data

1. Deploy the authenticated Ministry staging route after code review and CI.
2. A verified platform superuser runs the Ministry registry sync. Partner admins cannot trigger it.
3. Review and deduplicate each staged facility; retain source URL, retrieval time, source category and operating status.
4. Verify resort identity and operating status against the resort's official site and/or direct supplier confirmation.
5. Select only properties contractually approved for Reservations & Sales; do not grant the partner access to the entire registry.
6. Collect current supplier contracts/rate sheets or written supplier confirmations. A public web rate or an old email is not a negotiated net rate.
7. For every rate, record resort/property, villa/room category, occupancy, dates, meal plan, currency, net/gross basis, taxes/fees, transfer, cancellation/payment terms, stop-sale/availability evidence, supplier source, retrieval time and expiry.
8. Require human review before a property entitlement or rate becomes sellable. Unknown availability or expired evidence blocks quoting.

### 5. Accept external integrations

**TimelinesAI / WhatsApp**
- Provision the webhook secret and exact MSRA chat ID, WhatsApp account ID and tenant ID in the approved secret store.
- Configure a webhook subscription for the production endpoint only after it is deployed and reachable.
- Verify inbound event delivery, exact account/chat allowlisting, replay/duplicate handling, retry behavior, outbound-echo suppression and audit attribution.
- Test WhatsApp session persistence only after OpenPGP session public key, private keyring and passphrase are provisioned. No plaintext session fallback is permitted.
- Keep customer outbound messages behind human approval.

**Google Ads**
- Provision developer token, OAuth client ID/secret, refresh token and customer ID through the approved secret store.
- Run a read-only campaign report and verify customer ID, currency, timezone, campaign totals and attribution before marking connected.
- No campaign, budget, bid or spend mutation is part of acceptance.

**Yandex Direct**
- Provision the Direct API token and client login through the approved secret store.
- Run a read-only report and verify account identity, report currency, timezone and totals.
- No ad mutation or spend is part of acceptance.

**Gmail/OpenPGP**
- Implement Gmail OAuth and mailbox/thread ingestion, sender/recipient key registry and PGP/MIME send/receive before accepting this integration.
- Test encryption, decryption, signature verification, key rotation and attachment handling.
- Plaintext fallback must be rejected; do not send customer email until the encrypted path is proven.

## Final go-live gate

Partner go-live is approved only when all of the following have evidence:

- [ ] Production tenant/partner migrations applied after isolated PostgreSQL 18 rehearsal
- [ ] Both real Firebase admin identities verified and authenticated acceptance passed
- [ ] Partner tenant isolation passed against production
- [ ] Partner TXT verification, Cloud Run domain mapping and managed TLS active
- [ ] Ministry catalogue persisted to staging and reviewed; any failed categories explicitly resolved or excluded
- [ ] Selected resort/property entitlements approved with provenance
- [ ] Current supplier rates, taxes, transfers, availability and expiry verified
- [ ] TimelinesAI inbound webhook and encrypted session persistence accepted
- [ ] Google Ads read-only report accepted
- [ ] Yandex Direct read-only report accepted
- [ ] Gmail/OpenPGP workflow implemented and encrypted delivery accepted
- [ ] Monitoring, audit logs, rollback revision and incident owner verified

After all gates pass, use a controlled production canary (10%, 50%, 100%) with health checks and immediate rollback criteria. Until then, keep the partner domain unpublished, production traffic unchanged, live quoting disabled for unverified rates, and outbound messages/ad spend behind human approval.


### Existing-dump migration bootstrap

The production dump has been restored and the repository migration SQL has been replayed on an isolated PostgreSQL 18 database. For an existing database whose baseline tables already exist but whose Drizzle journal is absent, the verified sequence is: restore the dump into an isolated PostgreSQL 18 database; apply `drizzle/repair/0000_reconcile_partial_baseline.sql`; run `ATOLL_MARK_EXISTING_BASELINE=true ATOLL_EXPECTED_DATABASE_NAME=<exact-db-name> npm run db:mark-existing-baseline`; then run `npm run db:migrate`. The marker script parses the immutable baseline SQL, checks every baseline table and column exists, and refuses to rewrite a non-empty migration history. It records only the baseline marker; it does not alter commercial data. Do not run this against production until a fresh recovery point, approved maintenance window and active database are confirmed.

## Live gate evidence checked 2026-12-03

- PR #3 (partner-go-live-resolution) is open, non-draft and mergeable at 3bac367; CI passed. PR #4 (property-promotion-resolution) is open, non-draft and mergeable. CI is required on every pushed commit; see the PR checks for the latest run. The repository has no collaborator other than the PR author, so an independent GitHub reviewer is not available yet. Neither PR has been merged.
- The production Cloud SQL instance ai-studio-3ca8daf3 is STOPPED, Developer edition, with automated backups disabled. No production migration or database write was performed.
- The 2026-12-02 logical dump checksum matched its manifest. It restored successfully into isolated PostgreSQL 18. The baseline repair, explicit baseline journal marker, all 17 subsequent migrations, and the PostgreSQL promotion/rate integration test then passed against that restored copy. The rehearsed database had 39 public tables, both platform/partner tenants and the 50/50 commission terms. This validates the logical restore-and-migration procedure, not managed PITR or a fresh production recovery point.
- The real platform and partner admin Firebase identities remain unverified; the production identity acceptance cannot be completed until each owner verifies their account and signs in. Staging-only fixtures are not production identity acceptance.
- reservationsandsales.atolldesk.xyz still has no DNS record or Cloud Run domain mapping. No DNS or TLS changes were made.
- TimelinesAI reports zero webhook subscriptions. The production service has no verified webhook secret/allowlist configuration, so inbound webhook acceptance is not complete.
- ChatGPT Ads Manager returned no accessible ad accounts. Google Ads/Yandex provider adapters are read-only and fail closed without credentials; neither provider has passed account-level reporting acceptance. No ad spend or campaign writes were made.
- The latest supplier response located was a Hummingbird client-specific offer dated 2026-11-30 for 5–12 February 2027, covering Anantara Dhigu, Pullman Maldives Maamutaa, Atmosphere Kanifushi and RAAYA by Atmosphere. Its terms said the offer was valid only on the issue date; it is expired and is not a current rate or standing supplier agreement. No resort entitlements or current sellable rates were approved from it.
- Production Cloud Run traffic remains on atoll-desk-00031-44q; atoll-desk-00058-geq was Ready but not serving at the last verified check. No deployment was performed.
