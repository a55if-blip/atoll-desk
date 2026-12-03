# Partner go-live resolution design

## Intent
Prepare Atoll Desk to onboard Reservations & Sales at reservationsandsales.atolldesk.xyz with tenant isolation, a verified partner/admin experience, a trustworthy Maldives property catalogue, and accepted external integrations. A partner must never see unapproved inventory, stale rates, or another tenant's leads.

## Current evidence (checked 2026-12-03)
- Release branch CI is green. Production still serves the prior revision; the newer candidate is Ready but receives no production traffic.
- Production recovery evidence is checksum-matched and an isolated PostgreSQL 18 restore completed. This does not authorize a production schema change by itself; rehearse the exact migration set against the restored copy first.
- The staging Firebase identity-isolation suite has 11/11 checks passing. This is not the same as acceptance by the actual Reservations & Sales and Atoll Desk administrators.
- Both real production Firebase administrator accounts exist, but both currently have emailVerified=false. Neither can complete the required authenticated acceptance until the owners verify their email addresses.
- reservationsandsales.atolldesk.xyz has no DNS A/CNAME answer and no Cloud Run domain mapping was listed.
- The TimelinesAI workspace has one active QR account connected on 2026-11-30, but its webhook subscription list is empty.
- Production Cloud Run has only WHATSAPP_BRIDGE_PORT among integration-related environment variables. The TimelinesAI webhook secret and source IDs, WhatsApp OpenPGP session keys, Google Ads developer/OAuth/customer credentials, Yandex Direct token/login, CATALOG_SYNC_SECRET and FIRECRAWL_API_KEY are absent.
- Google Ads and Yandex Direct read-only reporting clients exist in code. Gmail OAuth, mailbox ingestion, thread correlation, recipient-key registry and PGP/MIME delivery do not exist in the runtime; only the OpenPGP encryption helper exists.
- A direct collection run from the Ministry of Tourism registered-facilities CSVs on 2026-12-02T19:26:16Z returned 1,314 rows / 1,312 unique: 178 resorts, 17 hotels, 848 guesthouses, 163 liveaboards, 3 marinas and 103 homestays; bareboat had no rows and no categories failed. The collection was read-only and was not persisted to the database. The registry verifies facility registration/operating/property facts, not negotiated rates, availability, stop-sales, taxes, transfers or partner entitlement.
- The latest supplier-rate evidence located was a Veligandu offer dated 2026-11-17 for 1–14 Apr 2027: USD 630.20/night for Sunset Ocean Villa or USD 938.90/night for Sunset Ocean Pool Villa, plus USD 800 shared seaplane for two adults. The quote expired after 48 hours and no allocation was held. It is historical only; recent Gmail/WhatsApp and Library searches did not identify an unexpired supplier rate sheet.
- collectMinistryCatalog() now continues after a non-resort category failure and returns partial plus failedCategories; a resort-source failure remains fatal. Failed categories are omitted from categoryCounts rather than represented as zero. syncMinistryCatalog() stages successful Ministry records only in ministry_catalog_staging with pending_review status. It does not write commercial_properties or rate_records. Its existing internal endpoint requires CATALOG_SYNC_SECRET, which is absent from both Cloud Run services.
- There is no platform-admin UI/API yet to list, adjudicate or promote ministry_catalog_staging rows into commercial_properties. Existing tenantDashboardRoutes can grant entitlements only for already-created commercial properties. The readiness check reports no initial partner resort portfolio approved; a property-enrichment and promotion workflow remains a separate required gate.
- Historical supplier correspondence exists, but the latest availability evidence located was dated 2026-10-15 and is stale; it cannot be used as a live rate or current availability claim.

## Goals
1. Give a verified platform owner a safe authenticated way to stage the official Ministry catalogue without adding a static bearer secret to Cloud Run.
2. Keep imported Ministry facts in a review queue; do not promote them automatically into sellable commercial properties or rates.
3. Make partner go-live gates explicit and fail-closed: schema/migration, real partner/admin acceptance, DNS/TLS, approved property entitlements, valid supplier rates, and provider integration tests.
4. Keep production cutover, production database writes, DNS writes, provider credential changes, outbound WhatsApp/email, and ad spend behind their appropriate owner/security approvals.

## Non-goals
- Do not bulk-enable a partner resort portfolio from guest enquiries or the Ministry registry.
- Do not infer negotiated supplier net rates from public prices or historical email threads.
- Do not enable Gmail plaintext fallback, autonomous customer messages, financial actions, or advertising mutations.
- Do not switch production traffic or publish DNS until every required gate passes.

## Approaches considered
1. Keep the current static CATALOG_SYNC_SECRET endpoint and create/manage a new secret plus scheduler. Rejected for now: no secret is configured, it adds secret rotation and scheduler dependencies, and a manual review trigger is still needed.
2. Add a platform-owner-authenticated admin endpoint that invokes the existing staging-only Ministry sync. Chosen: it reuses Firebase identity and tenant access already in the app, adds no paid service or secret, and preserves the review-only boundary.
3. Import Ministry records directly into commercial_properties and seed rates. Rejected: the registry is not evidence of a resort contract, room inventory, rates, taxes, transfers, stop-sale status, or partner entitlement.

## Design decisions
- Add POST /api/platform/catalog/ministry-sync, protected by requireAuth, requireTenantAccess, and an explicit platform_superuser check.
- The endpoint returns the sync summary plus reviewRequired=true and sellableRatesChanged=false; it never returns guest data or secret values.
- The sync remains idempotent in ministry_catalog_staging; it does not change commercial_properties, rate_records, partner entitlements, or customer-facing quotes.
- A separate reviewer must verify each candidate against official resort sources and current supplier correspondence before a property can be approved for a partner.
- A rate is sellable only when a current authorized supplier source, validity window, room category, meal plan, occupancy, taxes/fees, transfer, cancellation/payment terms, stop-sale and availability checks are recorded.
- Partner DNS verification must complete through the existing TXT challenge flow before Cloud Run mapping and A/CNAME records are published.
- Real production acceptance must test both admin identities against the production Firebase project after the tenant migration; staging test identities remain isolated and cannot substitute for this.

## Constraints and safeguards
- No production migration until the verified restore is current and retrievable, the exact migration set is rehearsed against the isolated PostgreSQL 18 restore, and the production operator confirms the change window and rollback path.
- No production domain mapping/DNS until the tenant/domain rows exist and the partner host resolves to the correct tenant.
- No provider integration marked connected based only on credential presence. Require a successful real inbound WhatsApp event, a successful read-only Google Ads report, a successful read-only Yandex report, and explicit Gmail/OpenPGP acceptance with plaintext fallback rejected.
- Preserve the agreed commercial terms: partner/platform split 50/50 of verified booking profit margin, with Atoll Desk's share never above 60% of that margin, and record contractual basis plus audit history.

## Success criteria
- A platform owner can initiate Ministry catalogue staging using their verified identity; a partner admin cannot.
- Staging sync produces a reviewable provenance-backed registry without creating sellable rates.
- The go-live checklist has independent evidence for production migration, both admin identities, DNS/TLS/domain mapping, approved property/rate entitlements, and each external integration.
- Production traffic is cut over only after the complete checklist is green and rollback is tested.

## Builder calls
- Reuse existing auth middleware, tenant access middleware, the platform-owner check, and syncMinistryCatalog().
- Keep the current internal secret endpoint in place for backwards compatibility until an owner deliberately retires its scheduler.
- No new paid infrastructure, provider account, or resource is introduced by this change.
