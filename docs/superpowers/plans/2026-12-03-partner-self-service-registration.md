# Partner Self-Service Registration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Let a verified partner register and configure a pending Atoll Desk workspace with themselves as the first administrator, without granting operational access or commercial approval.

**Architecture:** Add a focused domain service and Express route module with injectable repository functions. Add an additive tenant-registration identity migration, then wire the existing partner UI to show registration and pending-setup states. Reuse Firebase identity, Drizzle and current tenant access policy.

**Tech Stack:** TypeScript, Node.js, Express, Firebase Admin, Drizzle ORM, PostgreSQL, React, Vite, node:test.

**Spec:** `specs/001-partner-self-service-registration/spec.md`

## Global Constraints

- A verified Firebase ID token and `email_verified === true` are mandatory.
- Firebase UID and email come from the verified token; never from request body.
- Tenant begins in `pending_setup`; workspace hostname is unverified.
- Normal tenant access requires active tenant, verified domain and active membership.
- Platform share is based on verified booking profit margin and may not exceed 60%; registration creates no commission terms.
- No supplier rates, property entitlements, provider sessions, external sends, ad spend, DNS/Cloud Run changes, production migrations or deployments.
- Registration and profile changes are atomic and audited.
- Every behavior change follows RED → GREEN → REFACTOR.

## Review Focus

- Concurrent requests for the same Firebase UID: only one registration may persist.
- Slugs containing reserved words, malformed DNS labels, uppercase characters or trailing hyphens: reject safely.
- Conflicting WhatsApp contact already used by another tenant: return generic conflict without tenant disclosure.
- Pending admin on the unverified workspace hostname: normal tenant authorization remains denied.
- Database failure at any insert: transaction rolls back all tenant, domain, membership, contact and audit rows.

---

### Task 1: Registration Domain and Database Identity

**Files:**
- Modify: `src/db/schema.ts` (tenants table)
- Create: `drizzle/0018_partner_self_registration.sql`
- Modify: `drizzle/meta/_journal.json`
- Create: `src/server/partnerRegistration.ts`
- Test: `tests/partner-registration.test.ts`
- Modify: `tests/tenant-dashboard-architecture.test.ts`

**Interfaces:**
- Produces `validatePartnerRegistration(input, baseDomain): ValidatedPartnerRegistration`.
- Produces `buildPartnerRegistrationRows(input, now, idFactory): PartnerRegistrationRows`.
- Adds `tenants.registeredByUid: text | null` with a unique partial index for non-null values.

- [x] **Step 1: Write failing validation tests** for valid registration, display-name length, malformed/reserved slug, invalid E.164 phone, invalid base domain and derived hostname.
- [x] **Step 2: Run** `node --import tsx --test tests/partner-registration.test.ts`; **Expected:** FAIL because the registration module is missing.
- [x] **Step 3: Implement** the pure validation and row-building functions. Validate slug length 3–50, lowercase DNS-label syntax, reserved names, display name 2–120, E.164 `+` followed by 8–15 digits, and normalized base domain. Derive `<slug>.<baseDomain>`; default base domain `atolldesk.xyz`.
- [x] **Step 4: Add schema/migration** for nullable `registered_by_uid` and unique partial index; register migration as index 16. Do not execute the migration against any database.
- [x] **Step 5: Add tests** asserting the generated tenant has UUID ID, type `partner`, status `pending_setup`, registered UID, domain type `partner_subdomain` and `verifiedAt=null`; no commercial terms or entitlements are in the row bundle.
- [x] **Step 6: Run** `node --import tsx --test tests/partner-registration.test.ts tests/tenant-dashboard-architecture.test.ts`; **Expected:** all targeted tests PASS.
- [x] **Step 7: Commit** `feat: add partner self-registration model`.

### Task 2: Authenticated Registration and Pending Onboarding API

**Files:**
- Create: `src/server/partnerRegistrationRoutes.ts`
- Modify: `server.ts`
- Create: `tests/partner-registration-routes.test.ts`
- Modify: `tests/tenant-dashboard-architecture.test.ts`

**Interfaces:**
- `registerPartnerRegistrationRoutes(app, dependencies?)` registers `GET /api/partners/onboarding`, `POST /api/partners/register`, and `PATCH /api/partners/onboarding`.
- Dependencies allow injecting `requireAuth`, `createRegistration`, `getRegistration`, and `updateRegistration` for route tests.
- The production repository implementation performs one Drizzle transaction for tenant, domain, first-admin membership, WhatsApp contact and audit event.

- [x] **Step 1: Write failing Express route tests** for missing auth, unverified email, valid registration, duplicate UID, invalid fields, duplicate conflict, status lookup, owner-only pending profile update and non-owner denial.
- [x] **Step 2: Run** `node --import tsx --test tests/partner-registration-routes.test.ts`; **Expected:** FAIL because the route module is missing.
- [x] **Step 3: Implement** the route module with no `requireTenantAccess` dependency; explicitly check verified email, Firebase UID and DB user. Never accept tenant ID, admin email, role, status, hostname or approval fields from the body.
- [x] **Step 4: Implement** transaction persistence using `tenants.registeredByUid`, generated hostname, active `partner_admin` membership linked to `req.dbUser.id`, primary WhatsApp contact and audit event. Catch uniqueness errors as generic `409`; other DB failures return generic `503`.
- [x] **Step 5: Implement** GET by authenticated registering UID and PATCH by that same UID; PATCH is allowed only while `pending_setup`, changes only display name and WhatsApp contact, clears contact verification and writes an audit event.
- [x] **Step 6: Wire** `registerPartnerRegistrationRoutes(app)` into `server.ts` without altering normal tenant access middleware.
- [x] **Step 7: Add architecture regression tests** confirming no commission terms, property entitlements, DNS verification or external integrations are created by registration.
- [x] **Step 8: Run** `node --import tsx --test tests/partner-registration-routes.test.ts tests/tenant-dashboard-architecture.test.ts`; **Expected:** all targeted tests PASS.
- [x] **Step 9: Commit** `feat: add verified partner registration api`.

### Task 3: Partner Registration and Pending Setup UI

**Files:**
- Modify: `src/components/PartnerPlatformModule.tsx`
- Test: `tests/partner-registration-ui.test.ts`
- Modify: `tests/tenant-dashboard-architecture.test.ts` if needed

**Interfaces:**
- UI calls the three endpoints from Task 2 using existing `getIdToken` helper.
- The module adds a first-time `onboarding` mode without changing platform/active-partner dashboard behavior.

- [x] **Step 1: Write failing UI architecture tests** asserting registration fields, verified-email explanation, pending status, derived hostname display, editable business/contact fields and no activation/commission controls in the pending view.
- [x] **Step 2: Run** `node --import tsx --test tests/partner-registration-ui.test.ts`; **Expected:** FAIL because the UI state is absent.
- [x] **Step 3: Implement** a fallback in `load()`: when tenant context is unavailable, request `/api/partners/onboarding`; render registration form if not registered, or pending status/profile form if registered.
- [x] **Step 4: Implement** form submission and profile update using `POST /api/partners/register` and `PATCH /api/partners/onboarding`; show safe status/errors and refresh state.
- [x] **Step 5: Preserve** invitation fallback, platform dashboard and active partner dashboard unchanged.
- [x] **Step 6: Run** `node --import tsx --test tests/partner-registration-ui.test.ts tests/tenant-dashboard-architecture.test.ts`; **Expected:** all targeted tests PASS.
- [x] **Step 7: Commit** `feat: add partner self-service onboarding ui`.

### Task 4: Full Verification and Review

**Files:**
- Review all changed files and generated artifacts.

- [x] **Step 1: Run** `npm test` with local non-production build placeholders; **Expected:** zero failures, existing staging-only skips preserved.
- [x] **Step 2: Run** `npm run lint`; **Expected:** TypeScript exits 0.
- [x] **Step 3: Run** `npm run build`; **Expected:** Vite build exits 0.
- [x] **Step 4: Run** `git diff --check`; **Expected:** no whitespace errors.
- [x] **Step 5: Perform read-only review** against this plan and spec; fix Critical/Important findings with TDD.
- [x] **Step 6: Record final verification** in the plan ledger; do not merge, migrate, provision DNS/Cloud Run or deploy; publish only a draft review branch after verification.

## Execution Notes

- Existing branch baseline: `3bac367`.
- Isolated worktree: `.worktrees/partner-self-registration`.
- Baseline local build and tests passed with placeholders: 213 tests, 203 pass, 0 fail, 10 skipped.
- Build emits an existing non-fatal 583.52 kB chunk warning for `MaldivesVilla3D`.
