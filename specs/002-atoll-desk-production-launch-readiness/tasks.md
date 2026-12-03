# Atoll Desk First-Partner Production Launch Readiness — Executable Tasks

**Source**: [spec.md](./spec.md)
**Plan**: [plan.md](./plan.md)
**Task format**: Dependency-ordered checkboxes. Do not skip blocked prerequisites. All production-side actions remain separate approval-gated operations.

## Dependency graph

```text
T001-T004 Baseline
    |
T005-T009 Recovery
    |
T010-T014 Migration reconciliation and restore rehearsal
    |
T015-T020 Identity, tenant isolation, real admin acceptance
    |
T021-T024 Artifact, API routing, staging release acceptance
    |
T025-T027 Partner domain and tenant routing
    |
T028-T032 Property, supplier rate and partner entitlement
    |
T033-T038 Leads, WhatsApp, secure email
    |
T039-T043 Ads attribution, spend controls, operations
    |
T044-T048 Launch evidence, cutover approval, production activation, rollback
```

## Phase 0 — Baseline inventory (read-only)

- [ ] **T001 — Refresh source and release baseline.** Inspect current branch, worktree status, PR, CI, candidate commit, Cloud Run revisions and artifact provenance. Record exact SHAs and timestamps in `specs/002-atoll-desk-production-launch-readiness/evidence/baseline.md`. **Verify:** `git status --short --branch`; `git rev-parse HEAD`; GitHub PR/workflow readback; Cloud Run revision readback. No merge/deploy.
- [x] **T002 — Inventory production database and recovery state.** Read Cloud SQL instance state, activation policy, engine/version, backup/export inventory, latest object generation and IAM without starting the instance. Record cost implications. **Verify:** read-only provider output captured; no start/stop or activation-policy change issued. Developer-edition managed backup listing limitation is documented; fresh logical export and isolated restore are separately recorded in T007/T008.
- [ ] **T003 — Reconcile migration source, journal and deployed schema.** Compare `drizzle/*.sql`, `drizzle/meta/_journal.json`, deployed migration ledger and actual required tables/constraints. Identify partial baseline, duplicate IDs, missing journal entries and drift. **Verify:** migration reconciliation report with ordered proposed set; no database writes.
- [ ] **T004 — Inventory auth, domains, providers and data acceptance.** Record Firebase project/audience/service-account separation, partner membership state, DNS/TLS/mapping, catalogue/rate entitlements, TimelinesAI webhook, Gmail/PGP, Google Ads/Yandex and API routing. **Verify:** every gate has owner, evidence timestamp, status and remediation; unknown stays unknown.

## Phase 1 — Recovery prerequisite

- [x] **T005 — Implement recovery-attestation contract and freshness policy.** Add typed attestation validation in `src/server/recoveryIntegrity.ts` and `src/server/readiness.ts`; include environment, capture time, object identity/generation, size, checksum, schema identity and restore result. **Tests:** `tests/recovery-integrity.test.ts` covers missing fields, wrong environment, checksum mismatch and stale age; focused command `npm test -- --test-name-pattern=recovery` (or direct `npx tsx --test tests/recovery-integrity.test.ts`).
- [x] **T006 — Harden private recovery export handling.** Review `src/server/recoveryExport.ts`; enforce private storage, least-privilege access, checksum/manifest, no secret/customer-data logging and bounded retention. **Tests:** extend `tests/recovery-integrity.test.ts`; verify unauthenticated/public access is denied and logs omit sensitive values.
- [x] **T007 — Capture fresh production recovery export (approval-gated).** After named cost/operations approval if the stopped database must be started, capture a fresh export without changing application data. Record exact object generation, checksum, schema and operator. **Verify:** independent checksum recomputation matches; export remains private. Do not start DB without explicit cost approval.
- [x] **T008 — Restore exact export into isolated PostgreSQL 18.** Restore to a disposable, access-restricted environment with no production write path. **Verify:** restore command exits 0; schema/table counts and key invariants match; manifest points to the same export checksum; no production connection string is used.
- [x] **T009 — Sign recovery gate evidence.** A restore-linked JSON attestation was signed with the dedicated recovery service identity using Google IAM Credentials `signBlob`; the detached RSA-SHA256 signature was independently verified against the Google service-account certificate. Attestation, signature and restore report were uploaded to the private recovery bucket and each was read-back verified. Evidence metadata is linked in `evidence/recovery-release-checklist.md`. **Verify:** readiness marks recovery pass only for a fresh attestation with successful restore; missing/stale/corrupt fixtures remain blocked. Maps: FR-001, FR-002, FR-006; SC-001.

## Phase 2 — Migration reconciliation and rehearsal

- [ ] **T010 — Build migration-chain validator.** Add a read-only validator for migration filenames, journal ordering, duplicate timestamps/IDs, absent files, checksum drift and deployed ledger conflicts. **Files:** new `src/server/migrationReadiness.ts`; tests `tests/release-migration-chain.test.ts`. **Verify:** valid chain passes; every collision/partial state fails closed.
- [ ] **T011 — Reconcile additive migration history.** Correct source journal/migration ordering only after T003 evidence; preserve applied migration identity and add explicit forward-repair migrations where necessary. **Files:** `drizzle/*.sql`, `drizzle/meta/_journal.json`, `src/db/schema.ts`. **Tests:** `tests/release-migration-chain.test.ts`, schema bootstrap tests. No production execution.
- [ ] **T012 — Rehearse exact migrations on restored data.** Apply the candidate's exact ordered migrations to a fresh clone from T008, using the same migration runner and settings intended for release. **Verify:** all migrations apply once; no destructive operation; journal and database ledger agree.
- [ ] **T013 — Validate production-shaped invariants and rollback/forward recovery.** Check legacy tenant, user, domain, lead, property, supplier-rate and audit records; validate FK/unique constraints and backfills. Rehearse recovery after an interrupted migration. **Verify:** invariant report has zero unexplained losses/violations; restore/forward recovery completes in isolation.
- [ ] **T014 — Publish migration rehearsal attestation.** Record exact restore checksum, migration commit, ordered migration IDs, start/end, result, invariant counts and recovery result. **Verify:** readiness rejects clean-schema-only evidence and requires this restore-linked attestation. Maps: FR-003–FR-005; SC-002.

## Phase 3 — Identity, tenancy and administrator acceptance

- [ ] **T015 — Trace and harden verified identity boundary.** Review `src/middleware/auth.ts`, `src/middleware/tenantAccess.ts`, `src/server/tenantPolicy.ts` and `src/db/tenantRepository.ts`; verify token issuer/audience/project, revoked/disabled identity and trusted workspace lookup. **Tests:** `tests/auth-middleware.test.ts`, `tests/tenant-policy.test.ts`.
- [ ] **T016 — Enforce server-derived tenant context everywhere.** Audit route handlers, repositories, searches, exports, attachments, background jobs and provider events; remove authorization decisions based on request body, Host alias or client role/owner fields. **Tests:** extend `tests/tenant-policy.test.ts`, `tests/tenant-dashboard-architecture.test.ts` and route-specific tests.
- [ ] **T017 — Enforce environment isolation.** Separate Firebase projects/audiences, service accounts and secrets; reject staging token/service identity in production and production identity in staging. **Tests:** `tests/staging-authorization.test.ts`, `tests/staging-test-auth.test.ts`, plus production-config contract fixtures.
- [ ] **T018 — Verify least-privilege roles and pending-partner lifecycle.** Review `src/server/partnerRegistration.ts`, `src/server/partnerRegistrationRoutes.ts`; ensure self-registration creates pending workspace only and cannot grant domain, inventory, provider or booking access. **Tests:** `tests/partner-registration.test.ts`, `tests/partner-registration-routes.test.ts`.
- [ ] **T019 — Run cross-tenant and cross-environment negative acceptance.** Test forged tenant IDs, host aliases, role claims, owner UID/email, revoked/disabled identities, suspended partner and staging tokens against protected API routes, list/search/export/attachment paths. **Verify:** all denied with no record-existence leakage; retain sanitized report.
- [ ] **T020 — Complete real platform-owner and partner-admin acceptance.** In intended staging environment, both designated administrators sign in and exercise permitted/forbidden actions. Record identity verification, role, environment, approver and evidence. **Verify:** both real-user acceptance records pass; synthetic tests are not substituted. Maps: FR-007–FR-013; SC-003, SC-004.

## Phase 4 — Release artifact, API routing and staging acceptance

- [ ] **T021 — Repair API/frontend route separation.** Inspect `server.ts`, `src/utils/publicRouting.ts`, `firebase.json`, `vite.config.ts`; ensure `/api/*` reaches Express and unknown API paths return structured 404, never SPA HTML. **Tests:** `tests/api-route-inventory.test.ts`, `tests/anonymous-api.test.ts`, add deployed-routing contract tests.
- [ ] **T022 — Build immutable release provenance.** Update build/release scripts only as needed so candidate evidence binds source commit, image digest, build config, runtime config identity and test results. Never log secret values. **Verify:** digest and source commit are independently retrievable and match.
- [ ] **T023 — Deploy candidate to staging only and run acceptance.** Validate health, required routes (including Ministry review route), auth, tenant isolation, DB compatibility, secret presence, cache headers, provider-disabled defaults and no customer sends. **Verify:** staging smoke suite passes on the exact digest; production traffic unchanged.
- [ ] **T024 — Rehearse failed rollout and rollback.** Exercise candidate failure and rollback to known-good staging revision; prove API route and DB compatibility after rollback. **Verify:** traffic returns to prior revision; no data loss; evidence is attached to release candidate. Maps: FR-016–FR-019; SC-013.

## Phase 5 — Partner domain and tenant routing

- [ ] **T025 — Validate domain ownership and binding model.** Review existing domain verification migrations/routes and ensure each hostname has owner proof, normalized hostname, tenant, intended service, verification state and TLS state. **Tests:** domain route/policy tests for unverified, duplicate, conflicting and spoofed host.
- [ ] **T026 — Publish partner DNS and Cloud Run mapping (approval-gated).** Only after domain ownership proof and explicit DNS/change approval, apply provider-returned records and map `reservationsandsales.atolldesk.xyz` to the verified service. **Verify:** authoritative DNS answers and Cloud Run mapping read back exactly; no guessed record values.
- [ ] **T027 — Verify TLS and host-to-tenant isolation.** Test valid HTTPS, certificate chain, redirect, canonical host, unknown/unverified Host header, alternate host and forged forwarded-host headers. **Verify:** partner hostname resolves only to Reservations & Sales tenant; all other hosts fail closed. Maps: FR-014–FR-015; SC-005.

## Phase 6 — Property catalogue, supplier rates and entitlements

- [ ] **T028 — Keep Ministry catalogue review-only and approve property provenance.** Review `src/server/ministryCatalogAdminRoute.ts`, `src/server/ministryCatalogSync.ts`, `src/db/commercialRepository.ts`; require duplicate/operating-status/source review and attributable human decision. **Tests:** `tests/property-catalog-provenance.test.ts`, `tests/ministry-catalog-admin-route.test.ts`.
- [ ] **T029 — Validate supplier authority and rate evidence.** Review `src/server/partnerEntitlementPolicy.ts`, rate schema and commercial repository; require all FR-022 fields including validity, room, meal plan, occupancy, currency, taxes, transfer, cancellation/payment, stop-sale and availability. **Tests:** extend `tests/partner-entitlement-policy.test.ts` and rate evidence tests.
- [ ] **T030 — Enforce quote freshness and availability gates.** Block quote/booking when rate, source, taxes, transfers, stop-sale or availability is unknown, stale, conflicting or expired. **Tests:** add quote-path tests for each missing/stale field and ensure no seeded fixture can appear live.
- [ ] **T031 — Approve explicit partner property/rate entitlements.** Create only platform-approved Reservations & Sales entitlements; prove no implicit all-property access. **Tests:** partner A/B isolation, entitlement revocation and export denial.
- [ ] **T032 — Verify commercial split invariants.** Enforce effective-dated contract basis, default 50/50 realized booking profit margin, and platform maximum 60% of realized margin (never gross booking value). **Tests:** money precision, boundary, retroactive-term and audit-history cases. Maps: FR-020–FR-026; SC-006, SC-007.

## Phase 7 — Leads, WhatsApp and protected email

- [ ] **T033 — Complete lead intake, normalization and deduplication.** Review `src/server/tenantLeadIdentity.ts`, `src/server/tenantLeadContactCrypto.ts`, `src/utils/msraEnquiryParser.ts`, `src/utils/contactIdentity.ts`; preserve source/event identity, idempotency and verified country-code rules. **Tests:** `tests/tenant-lead-identity.test.ts`, `tests/phone-country-validation.test.ts`, parser tests.
- [ ] **T034 — Prove customer-data tenant scoping and human qualification.** Audit conversations, attachments, quotes and bookings for view/search/export; preserve missing facts and children's-age prompt rule; no unsupported quote. **Tests:** cross-tenant lead/attachment tests and `tests/msraEnquiryParser.test.ts`.
- [ ] **T035 — Complete signed TimelinesAI webhook acceptance.** Review `src/server/timelinesAiWebhook.ts`; configure provider subscription only with explicit approval; validate signatures, event identity, retries, replay, ordering and tenant correlation. **Tests:** `tests/timelinesai-webhook.test.ts`; then provider-signed staging event acceptance.
- [ ] **T036 — Secure WhatsApp media and session lifecycle.** Review `src/server/whatsappEncryptedAuthState.ts`, `src/server/whatsappSecurityPolicy.ts`, `src/server/whatsappWebManager.ts`; validate media ownership/type/size/scanning/retention, encrypted backup and authorized restore. **Tests:** `tests/whatsapp-encrypted-auth-state.test.ts`, `tests/whatsapp-encryption-gate.test.ts`.
- [ ] **T037 — Enforce human approval for outbound communication.** Add server-side send authorization binding approved recipient and immutable content version; reject unapproved or stale approvals and audit provider outcome. **Tests:** no-send without approval; altered-recipient/content invalidates approval; retry is idempotent.
- [ ] **T038 — Complete Gmail/OpenPGP protected correspondence.** Integrate Gmail mailbox/thread/attachment ingestion with `src/server/openPgpEmail.ts`; trust recipient keys, reject revoked/unverified keys and block plaintext fallback. **Tests:** `tests/openpgp-email.test.ts` plus Gmail adapter tests; provider acceptance remains separate. Maps: FR-027–FR-036, FR-043–FR-045; SC-008, SC-009, SC-015.

## Phase 8 — Advertising, attribution, spend and operational control

- [ ] **T039 — Complete authenticated read-only Google Ads/Yandex reporting.** Review `src/server/adsProviderClients.ts`; prove account identity, period, currency, timezone, freshness and completeness; keep write scopes absent. **Tests:** `tests/ads-provider-clients.test.ts`.
- [ ] **T040 — Implement click-to-lead-to-booking attribution.** Bind click IDs/UTMs/subdomain/campaign to lead and verified booking; reconcile currencies, timezone, windows and duplicates; do not treat unverified booking value as revenue. **Tests:** attribution fixtures for missing click IDs, duplicates, timezone/currency mismatch.
- [ ] **T041 — Enforce ads approval and spend stop controls.** Review `src/server/adsPolicy.ts`; require human approval for any write and provider-side USD 15 per-property stop for both providers; stop/alert if confirmation unavailable. **Tests:** `tests/ads-policy.test.ts`, `tests/ads-safety.test.ts`; provider-side sandbox acceptance for pause/stop.
- [ ] **T042 — Complete launch readiness evidence and emergency stop.** Extend `src/server/readiness.ts` and `src/components/ReleaseReadinessModule.tsx` to show pass/blocked/stale/not-configured/NA, owner, freshness, evidence and remediation. Add emergency stop for sends, quotes, campaign writes and release promotion. **Tests:** `tests/readiness.test.ts`, `tests/readiness-ui-contract.test.ts`, stale/unknown gate cases.
- [ ] **T043 — Add privacy-safe observability and bounded recovery.** Ensure logs omit secrets, private keys, message bodies and unnecessary PII; expose bounded retries, dead-letter/manual replay, operator alerts and provider acceptance state. **Tests:** log redaction, retry cap, duplicate replay and emergency-stop tests. Maps: FR-037–FR-050; SC-010–SC-012.

## Phase 9 — Final launch gate and separately authorized production activation

- [ ] **T044 — Assemble final launch evidence pack.** Verify SC-001 through SC-015 against actual target-environment artifacts; map FR-001 through FR-055 to test/evidence; record each gate owner, freshness, approver and rollback path. **Verify:** no blocked, stale, unknown or not-configured gate is marked pass.
- [ ] **T045 — Hold production change-readiness review.** Review recovery checksum/restore, migration IDs, artifact digest, real admin acceptance, tenant tests, DNS/TLS, property/rate entitlements, provider acceptance, ad stop controls and rollback. **Verify:** signed go/no-go decision with exact change window and operator; no change yet.
- [ ] **T046 — Apply production migrations (separate explicit authorization).** Only after T045 and a distinct migration approval, apply the rehearsed migration set to production with pre/post invariants and operator audit. **Verify:** migration ledger, health, tenant/domain schema and data invariants match rehearsal.
- [ ] **T047 — Publish production domain/provider configuration (separate explicit authorization).** Only after their own approvals, publish DNS/mapping and provider subscriptions/credentials. **Verify:** authoritative DNS/TLS, signed webhook, read-only report acceptance and provider spend-stop state read back.
- [ ] **T048 — Controlled traffic activation, first-partner acceptance and rollback.** Only after all mandatory gates pass and separate traffic approval, shift traffic to immutable candidate; verify real admin login, isolation, approved catalogue/rates, lead intake and human-approved follow-up. Roll back immediately if any mandatory acceptance fails. **Verify:** post-release evidence, known-good rollback path and incident/audit record. Maps: FR-051–FR-055; SC-001–SC-015.

## Requirement-to-task traceability

| Requirement | Task(s) |
|---|---|
| FR-001 | T005–T009 |
| FR-002 | T005–T009 |
| FR-003 | T010–T014 |
| FR-004 | T010–T014 |
| FR-005 | T012–T014, T046 |
| FR-006 | T006–T009 |
| FR-007 | T015–T020 |
| FR-008 | T015–T019 |
| FR-009 | T015–T020 |
| FR-010 | T017–T020 |
| FR-011 | T018–T020 |
| FR-012 | T018–T020, T044–T045 |
| FR-013 | T018–T020, T042–T045 |
| FR-014 | T025–T027 |
| FR-015 | T025–T027 |
| FR-016 | T021–T024 |
| FR-017 | T022–T024 |
| FR-018 | T021–T024 |
| FR-019 | T024, T044–T048 |
| FR-020 | T028 |
| FR-021 | T028–T031 |
| FR-022 | T029–T030 |
| FR-023 | T030–T031 |
| FR-024 | T031–T032 |
| FR-025 | T032 |
| FR-026 | T032 |
| FR-027 | T033–T034 |
| FR-028 | T033 |
| FR-029 | T030, T033–T034 |
| FR-030 | T034 |
| FR-031 | T035 |
| FR-032 | T036 |
| FR-033 | T036 |
| FR-034 | T037 |
| FR-035 | T038 |
| FR-036 | T034, T038 |
| FR-037 | T039 |
| FR-038 | T040 |
| FR-039 | T040 |
| FR-040 | T041 |
| FR-041 | T041 |
| FR-042 | T041 |
| FR-043 | T035, T038–T039 |
| FR-044 | T035 |
| FR-045 | T038 |
| FR-046 | T039 |
| FR-047 | T042–T043 |
| FR-048 | T043 |
| FR-049 | T043 |
| FR-050 | T042–T043 |
| FR-051 | T042, T044–T045 |
| FR-052 | T042, T044 |
| FR-053 | T045–T048 |
| FR-054 | T044–T048 |
| FR-055 | T044–T048 |

## Success-criteria traceability

| Criterion | Evidence task |
|---|---|
| SC-001–SC-002 | T007–T014 |
| SC-003–SC-004 | T015–T020 |
| SC-005 | T025–T027 |
| SC-006–SC-007 | T028–T032 |
| SC-008–SC-009 | T035–T038 |
| SC-010–SC-011 | T039–T041 |
| SC-012 | T042–T045 |
| SC-013 | T024, T048 |
| SC-014 | T001–T048 audit of no unapproved external effects |
| SC-015 | T033–T038, T048 |

## Definition of done

- Every task T001–T048 has evidence and a reviewer-visible status.
- All FR-001–FR-055 and SC-001–SC-015 have a direct trace to tests or target-environment acceptance evidence.
- Full `npm test`, `npm run lint`, and `npm run build` pass on the release candidate.
- Actual platform-owner and partner-admin acceptance passes in the intended environment.
- No unapproved production mutation, billable resource, provider write, outbound send or campaign spend occurred.
- Production activation is a separately approved release operation, not an automatic consequence of completing implementation tasks.
