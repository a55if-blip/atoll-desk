# Read-only Code Review: Partner Self-Service Registration

**Date:** 2026-12-03
**Branch:** `feat/partner-self-service-registration`
**Base:** `partner-go-live-resolution` at `3bac367` (stacked after open PR #3)
**Scope:** Verified partner registration, pending profile API, isolated first-time UI, schema/migration and platform visibility.

## Review Result

**No critical defects found in the local implementation.** The new registration path is fail-closed and does not activate a partner or grant commercial/operational privileges.

## Verified Controls

- `requireAuth` verifies the Firebase ID token; registration explicitly requires `email_verified === true`, Firebase UID, normalized token email and server-resolved DB user ID.
- Registration is available only on configured Atoll Desk platform hostnames.
- Client-supplied `tenantId`, admin email, user ID, hostname, role, tenant status, commission terms and contract references are ignored.
- One PostgreSQL transaction inserts tenant, reserved primary domain, first-admin membership, WhatsApp contact and audit event.
- `registered_by_uid` has a partial unique index to prevent duplicate self-registration. Same-identity retries return the existing registration.
- Pending profile reads and updates require the registering UID plus matching active `partner_admin` membership; profile writes are limited to business display name and WhatsApp E.164 number.
- Normal tenant authorization remains unchanged and rejects `pending_setup` tenants and unverified domains.
- Platform dashboard query includes all partner tenants and exposes their status, so pending registrations are visible to the platform owner.
- Registration creates no commission terms, property entitlements, supplier rates, bookings, provider sessions, DNS records or Cloud Run mappings.
- The first-time UI is isolated from the operational workspace shell and is reachable from the public landing page.

## Findings / Release Conditions

1. **Production migration not applied.** `0016_partner_self_registration.sql` is additive and registered in the local migration journal. It must be applied only after the production recovery prerequisites are met.
2. **Partner activation is intentionally not implemented in this slice.** A pending tenant must remain inaccessible until platform review, domain verification, Cloud Run mapping readiness, a real contract/commission record and evidence-backed property inventory are confirmed.
3. **Supplier-rate entitlement safety is not present on this base branch.** The current `partner-go-live-resolution` branch's platform property-entitlement route grants an active entitlement without checking a current supplier rate. Do not use it to activate or sell inventory. PR #4 (`property-promotion-resolution`) is open and contains the newer evidence-backed workflow, but its recorded past-check-in validation defect must be fixed and retested before use.
4. **Database transaction not exercised against a live PostgreSQL instance in this local run.** Transaction structure is verified by source/architecture tests and route behavior by injected repository tests. Staging/production database acceptance remains separate.
5. **Ten existing staging acceptance tests are skipped** in the full suite because they require staging credentials/fixtures. No new test failure was observed.
6. **Existing build-size warning remains:** `MaldivesVilla3D` chunk is 583.52 kB after minification. Build succeeds; this warning predates the feature.

## Verification Evidence

- Full repository tests: 242 total, 232 passed, 0 failed, 10 skipped.
- `npm run lint`: passed (`tsc --noEmit`).
- `npm run build`: passed.
- `git diff --check`: passed.
- `specify integration status`: OK; no missing/modified managed files.
- `specify check`: CLI ready.

## Review Decision

Suitable for a **draft pull request** targeting `partner-go-live-resolution`. Do not merge, deploy, apply production migrations, change DNS/Cloud Run, enable provider integrations or claim partner go-live from this feature alone.
