# Atoll Desk First-Partner Production Launch Readiness Implementation Plan

**Branch**: `release/partner-self-registration-stack` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/002-atoll-desk-production-launch-readiness/spec.md`

## Summary

Deliver a controlled first-partner launch for Reservations & Sales. Work is dependency-ordered: (1) prove a fresh production recovery point and isolated restore; (2) reconcile and rehearse the complete migration chain against restored production-shaped data; (3) prove real identity, role and tenant isolation; (4) validate deployed API/frontend routing and immutable release provenance; (5) verify partner domain and TLS; (6) approve property, supplier, rate and entitlement data; (7) accept lead, WhatsApp and email workflows; (8) accept read-only advertising attribution and provider spend stops; and only then (9) conduct a separately authorized production cutover with rollback.

The repository already uses TypeScript, Express, React/Vite, Firebase Admin authentication, PostgreSQL 18, Drizzle migrations and Node's test runner. Extend those patterns; do not introduce a replacement platform. Every phase produces an evidence artifact and an explicit gate state. A code test, clean-schema migration or CI pass is not production acceptance.

## Technical Context

**Language/Version**: TypeScript (project tsconfig), Node.js runtime as defined by Cloud Run image.
**Primary Dependencies**: Express 4, React 19, Vite 8, Firebase Admin 14, Drizzle ORM 0.45, pg 8, OpenPGP 6, Baileys 7 RC, libphonenumber-js.
**Storage**: Cloud SQL PostgreSQL 18; protected object storage for recovery artifacts and attachments; Firebase identity.
**Testing**: `npm test` (tsx --test), `npm run lint` (tsc --noEmit), `npm run build`; isolated PostgreSQL integration/recovery rehearsals.
**Target Platform**: Existing Cloud Run service, Cloud SQL instance and Firebase Hosting/API routing; partner hostname `reservationsandsales.atolldesk.xyz`.
**Project Type**: Single TypeScript web application with Express API and React/Vite frontend.
**Performance Goals**: No new latency target is specified. Preserve current service SLOs; measure API health and webhook processing during acceptance.
**Constraints**: No new paid resources or subscriptions; no production mutation without separate approval; no plaintext fallback; fail closed on unknown/stale evidence; preserve current production data.
**Scale/Scope**: First partner only; no public multi-partner auto-activation.

## Constitution Check

- Tenant scope must be server-derived from verified identity; client claims never authorize tenant access.
- Commercial claims require current traceable supplier/property/rate/availability evidence.
- Customer sends, campaign writes/spend, commercial approvals, production migrations, DNS, deployment and traffic changes require explicit human authorization.
- Recovery and identity separation precede production activation.
- Tests follow Red-Green-Refactor; run full test, lint and build suites before completion claims.
- Secrets and protected customer content must not appear in logs.
- No paid resource creation or subscription; starting stopped Cloud SQL is cost-gated.
- Partner profit sharing uses realized booking profit margin; Reservations & Sales default is 50/50, platform share capped at 60%.
- **Gate result**: Plan is constitution-aligned. Production operations are deliberately excluded from implementation tasks and require a later, separately approved release runbook.

## Dependency Order and Release Gates

| Phase | Work | Exit gate | Depends on |
|---|---|---|---|
| 0 | Baseline inventory and evidence refresh | Known code/revision/schema/resource state; blockers and cost impacts recorded | None |
| 1 | Recovery and restore | Fresh checksum-verified production export restored in isolation; restore validation signed | Phase 0; explicit cost approval if DB must be started |
| 2 | Migration reconciliation and rehearsal | Exact ordered migrations pass on restored production-shaped data; invariants and recovery path pass | Phase 1 |
| 3 | Identity, tenancy and administrator acceptance | Actual platform and partner admins pass intended-environment acceptance; negative isolation suite passes | Phases 1-2 |
| 4 | Release artifact, API routing and staging acceptance | Immutable artifact, API routing, auth, schema, secrets and rollback checks pass in staging | Phases 2-3 |
| 5 | Domain and tenant routing | Ownership, DNS, TLS, service mapping and Host-to-tenant isolation verified | Phases 3-4; separate DNS authorization |
| 6 | Catalogue, supplier rates and entitlements | Human-approved properties, current rates/availability and explicit partner entitlements | Phases 3-5 |
| 7 | Leads, WhatsApp and email | Tenant-safe intake accepted; replay-safe webhooks; encrypted session recovery; protected email; outbound approval gates | Phases 3-6 |
| 8 | Ads, attribution, spend controls and operations | Read-only provider acceptance, reconciled attribution, USD 15 per-property stop proof, alerts and emergency stop | Phases 3-7 |
| 9 | Controlled production activation | All mandatory gates current/pass; separate approvals; controlled cutover and rollback evidence | Phases 1-8 |

No later phase may override an earlier blocked, stale, unknown or unconfigured gate. A blocked prerequisite stops dependent work; it does not get converted to a warning.

## Implementation Architecture and File Ownership

Follow the current single-project layout; split modules only where the existing code has a clear boundary.

- Database schema and migrations: `src/db/schema.ts`, `drizzle/*.sql`, `drizzle/meta/_journal.json`.
- Authentication and authorization: `src/middleware/auth.ts`, `src/middleware/tenantAccess.ts`, `src/server/tenantPolicy.ts`, `src/db/tenantRepository.ts`.
- Partner onboarding and domain: `src/server/partnerRegistration.ts`, `src/server/partnerRegistrationRoutes.ts`, domain verification modules and tenant dashboard routes.
- Recovery and release readiness: `src/server/recoveryExport.ts`, `src/server/recoveryIntegrity.ts`, `src/server/readiness.ts`, `src/components/ReleaseReadinessModule.tsx`.
- Catalogue and commercial controls: `src/server/ministryCatalogAdminRoute.ts`, `src/server/ministryCatalogSync.ts`, `src/server/partnerEntitlementPolicy.ts`, `src/server/tenantDashboardRoutes.ts`, `src/db/commercialRepository.ts`.
- Leads and contact privacy: `src/server/tenantLeadIdentity.ts`, `src/server/tenantLeadContactCrypto.ts`, `src/utils/msraEnquiryParser.ts`, `src/utils/contactIdentity.ts`.
- WhatsApp: `src/server/timelinesAiWebhook.ts`, `src/server/whatsappEncryptedAuthState.ts`, `src/server/whatsappSecurityPolicy.ts`, `src/server/whatsappWebManager.ts`.
- Email: `src/server/openPgpEmail.ts` plus new Gmail adapter/service modules under `src/server/`.
- Ads: `src/server/adsPolicy.ts`, `src/server/adsProviderClients.ts`, `src/components/AdsChannelsModule.tsx`.
- API and frontend routing: `server.ts`, `src/utils/publicRouting.ts`, `firebase.json`, `vite.config.ts`, `Dockerfile`, `cloudbuild*.yaml`.
- Tests: existing focused `tests/*.test.ts`; add unit, route, integration and environment-gated acceptance tests alongside the current convention.

The plan does not prescribe unverified new table or API names. Phase 0/1 inventory must inspect actual schema and migration journal before any additive migration is designed.

## Task Execution Rules

1. Execute tasks in `tasks.md` order unless the dependency graph explicitly permits parallel work.
2. For code tasks, write the focused failing test first, observe the intended failure, implement the minimum change, then rerun the focused test.
3. Keep all database work local or in isolated test infrastructure until a separately approved production change window.
4. Never start the stopped production database, create paid resources, write provider credentials, publish DNS, send customer messages, enable campaign writes or change production traffic as part of this plan.
5. Store recovery evidence only in approved private locations; do not commit exports, customer records, secrets, private keys or provider tokens.
6. Every gate artifact records environment, source/revision, timestamp, owner, evidence URI or checksum, freshness, result and remediation.
7. If a test needs real identity/provider credentials, mark it environment-gated and provide a synthetic test for deterministic local coverage; synthetic success cannot substitute for real acceptance.
8. Each task ends with focused tests. At phase boundaries run `npm test`, `npm run lint`, and `npm run build` when code has changed.

## Global Constraints

- Existing stack only: TypeScript, Express, React/Vite, Firebase Admin, PostgreSQL 18 and Drizzle.
- Production recovery evidence must be no older than the configured 24-hour freshness gate at time of production change and must include a successful isolated restore.
- All tenant access is derived server-side from verified identity and trusted workspace resolution.
- Pending self-registration never grants operational access or activates external services.
- No seeded, Ministry-review-only, stale or unverified data may be quoted or shown as sellable.
- Outbound WhatsApp/email requires explicit human approval of recipient and content.
- Protected email and WhatsApp session material have no plaintext fallback.
- Ads campaign mutation stays disabled until provider write authorization, approval workflow, audit and stop controls pass.
- USD 15 per-property stop controls must be provider-verified for both Google Ads and Yandex before campaign activation.
- Platform share is at most 60% of realized booking profit margin; current Reservations & Sales terms are 50/50.
- Unknown, blocked, stale or not-configured gates are never pass.
- No unapproved paid resources, production writes, DNS changes, sends, spend or traffic shifts.

## Review Focus

1. **Stopped database / cost gate** — prove planning does not start Cloud SQL or incur charges; test the readiness gate with a stopped instance.
2. **Production-shaped legacy data** — restore and migrate representative legacy rows, not just an empty schema; test duplicates, nulls and conflicting historical records.
3. **Identity/environment confusion** — test revoked, disabled, staging-audience, forged tenant and mismatched host identities against protected endpoints.
4. **Provider retries and ambiguous events** — test duplicate, out-of-order, malformed and partially accepted webhook/provider events for idempotency and safe recovery.
5. **Stale commercial and attribution evidence** — test expired rates, unknown stop-sales, currency/timezone mismatch and unverified revenue; no quote/ROAS may be asserted.

## Completion Definition

The plan is complete only when all mandatory acceptance criteria SC-001 through SC-015 pass with evidence from the intended target environment, all FR-001 through FR-055 are mapped to completed tasks, both real administrators accept their roles, and the controlled production release is separately authorized and verified. Until then the release status remains not activated.
