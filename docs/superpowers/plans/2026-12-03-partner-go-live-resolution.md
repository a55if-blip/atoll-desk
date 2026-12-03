# Partner go-live resolution implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make official Ministry catalogue collection resilient to individual category failures, expose a safe platform-owner staging action, and record the exact remaining partner launch gates so registered facilities and configured credentials are never mistaken for sellable inventory or accepted integrations.

**Architecture:** Separate network collection from persistence. Continue staging successful non-resort categories when another category fails, return partial/failedCategories, and keep the resort source mandatory. Add a small route module with injected auth, tenant-access and sync dependencies; it requires a platform tenant plus platform_superuser and writes only ministry_catalog_staging. Keep the existing secret-protected scheduled route unchanged. Update the operational runbook with current evidence and ordered production gates.

**Tech Stack:** TypeScript, Express, node:test, tsx, Drizzle, existing Cloud Run/GCP deployment.

**Spec:** docs/superpowers/specs/2026-12-03-partner-go-live-resolution-design.md

## Global Constraints
- No production database migration or DML, production DNS/domain mapping, Cloud Run traffic changes, push/merge/deploy, provider credential creation, external messages, or ad mutations.
- Never promote Ministry catalogue rows to commercial_properties or rate_records automatically.
- Never infer current rates or availability from public registry rows or historical correspondence.
- Never expose exception details, credentials, tokens, guest records, or private supplier data in the new endpoint response.
- Preserve the 50/50 partner/platform split of verified booking profit margin and the 60% platform-share cap.

## Review Focus
- Unauthenticated requests must be rejected before sync runs.
- Partner admins must receive 403 and must not trigger the sync.
- Sync failures must not disclose error text, secrets, or source payloads.
- A non-resort category failure must be reported explicitly, never represented as zero inventory; a resort-source failure remains fatal.
- Success must explicitly report review required and no sellable-rate mutation.
- Middleware ordering must not bypass the default-deny legacy API boundary.

---

### Task 1: Build resilient Ministry collection and a platform-owner-only staging route

**Files:** Modify src/server/ministryCatalogSync.ts; create src/server/ministryCatalogAdminRoute.ts; create tests/ministry-catalog-admin-route.test.ts; extend tests/ministry-catalog-sync.test.ts.

**Interfaces:** Export collectMinistryCatalog(options?) with records, categoryCounts, skippedCategories, failedCategories and partial; export registerMinistryCatalogAdminRoute(app: Application, deps?: { requireAuth?: RequestHandler; requireTenantAccess?: RequestHandler; sync?: typeof syncMinistryCatalog }): void.

- [x] **Step 1: Write failing tests** for non-resort CSV failure continuation, mandatory resort source, platform-owner success, partner denial, unauthenticated denial and generic sync failure. Assert failed categories are omitted from categoryCounts rather than represented as zero.
- [x] **Step 2: Run the focused tests** and confirm the new collector export/route behavior fails before implementation.
- [x] **Step 3: Implement collection and staging behavior.** A non-resort category failure is captured as a safe reasonCode and collection continues; resort-source failure remains fatal; partial and failedCategories are returned. Persistence still writes only ministry_catalog_staging.
- [x] **Step 4: Implement the route** with default production middleware requireAuth and requireTenantAccess, then require req.tenant.type === 'platform' and req.tenant.role === 'platform_superuser'. Invoke only syncMinistryCatalog(); return the summary plus reviewRequired=true and sellableRatesChanged=false. Catch failures, log only the error class/name, and return a generic 503.
- [x] **Step 5: Run focused collector, route and route-inventory tests.** Expected: all pass; partner/unauthenticated cases never call sync.

**Expected:** A platform owner can request a review-only registry staging run; non-resort feed failures are visible without discarding successful resort data; partner admins and unauthenticated callers cannot trigger sync.

### Task 2: Mount the route without weakening tenant boundaries

**Files:** Modify server.ts.

**Interfaces:** server.ts imports and calls registerMinistryCatalogAdminRoute(app) before the default-deny /api middleware.

- [x] **Step 1: Add the import and mount call** beside registerTenantDashboardRoutes(app) and registerTimelinesAiWebhook(app).
- [x] **Step 2: Run focused route tests and npm run lint.** Expected: route tests remain green and TypeScript reports no errors.
- [x] **Step 3: Inspect middleware order and route registration in the diff.** Expected: the new route is registered before the legacy default-deny guard and retains its own authentication and tenant authorization.

**Expected:** The authenticated staging route is reachable only through its explicit auth/tenant checks; no legacy partner bypass is introduced.

### Task 3: Publish the operational partner go-live runbook

**Files:** Create docs/PARTNER_GO_LIVE_RUNBOOK.md.

- [x] **Step 1: Record the current evidence snapshot**: production prior revision still at 100%; candidate Ready at 0%; staging authorization suite 11/11; both real Firebase admin accounts exist but emailVerified=false; partner hostname has no A/CNAME and no Cloud Run mapping; TimelinesAI QR account is active but webhook subscriptions are empty; live Ministry collection returned 1,314 rows / 1,312 unique, not yet persisted to DB.
- [x] **Step 2: Document the migration gate**: fresh checksum-matched recovery point, isolated PostgreSQL 18 restore, exact migration rehearsal, approved production window and rollback, migration, tenant/domain/membership/commission seeding, then real production admin and partner login/tenant-isolation acceptance.
- [x] **Step 3: Document the DNS gate**: create partner domain row, create TXT challenge, publish TXT, verify challenge, create Cloud Run mapping, publish only provider-returned DNS records, wait for TLS, then test Host-to-tenant resolution.
- [x] **Step 4: Document the catalogue/rate gate**: Ministry sync to review queue; deduplicate; verify official property identity/operating status; collect supplier contract and current rate confirmations; validate tax, transfer, meal plan, occupancy, cancellation/payment, stop-sale, availability and expiry; approve partner property entitlement and rate with provenance.
- [x] **Step 5: Document external integration acceptance**: TimelinesAI signed webhook and inbound/duplicate/retry tests; Google Ads read-only OAuth/report; Yandex Direct read-only report; Gmail OAuth plus OpenPGP encrypted send/receive with plaintext fallback rejected. No outbound messages or ad spend before human approval.

**Expected:** The runbook distinguishes source facts, staging evidence, production acceptance and owner-controlled actions.

### Task 4: Full verification and local commit

- [x] **Step 1: Run npm run build with the CI placeholder Firebase and Maps values.** Expected: exit code 0; record any non-fatal bundle warnings.
- [x] **Step 2: Run focused tests** with npx tsx --test tests/ministry-catalog-sync.test.ts tests/ministry-catalog-admin-route.test.ts tests/api-route-inventory.test.ts.
- [x] **Step 3: Run the full test suite** with the project's documented CI placeholder environment values; record exact pass/skip counts. The build must run first because two existing tests inspect dist/assets.
- [x] **Step 4: Run npm run lint.** Expected: exit code 0.
- Verification result: build succeeded with one non-fatal 583.5 kB 3D bundle warning; full suite 210 tests (200 passed, 0 failed, 10 skipped); focused suite 35 passed; lint passed.
- [x] **Step 5: Run git diff --check, inspect git status and the complete diff.** Expected: no whitespace errors, no secrets, no production configuration changes.
- [x] **Step 6: Commit locally** with message feat: add authenticated ministry catalogue staging.
- [x] **Step 7: Do not push, merge, deploy, alter DNS, or migrate production** as part of this plan.

**Expected:** Local branch is clean after commit; behavioral changes are resilient review-only Ministry collection/staging and an authenticated platform-owner trigger.

## Interfaces and dependencies
- Task 1 produces collectMinistryCatalog(options?) and registerMinistryCatalogAdminRoute(app, deps?).
- Task 2 consumes the route export and mounts it before the default-deny /api middleware.
- Task 3 documents partial sync behavior and operational gates; it does not call the route.
- Task 4 verifies the exact implementation from Tasks 1–3.

## Spec coverage self-review
- Resilient Ministry category collection with explicit partial/failure state: Task 1.
- Authenticated staging route: Task 1.
- Tenant boundary and middleware order: Tasks 1–2.
- Review-only catalogue import, no live-rate promotion: Tasks 1 and 3.
- Migration, DNS, verified rates, and external integrations: Task 3 runbook; these external actions remain gated and are not represented as completed by local code/tests.
- Build, test, lint, diff and commit verification: Task 4.
