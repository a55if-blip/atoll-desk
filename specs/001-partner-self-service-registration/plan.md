# Implementation Plan: Partner Self-Service Registration

**Branch**: `feat/partner-self-service-registration` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-partner-self-service-registration/spec.md`

## Summary

Implement partner-led signup using the existing verified Firebase identity, create a pending tenant and first-admin membership atomically, expose a narrowly scoped pending onboarding API, and add a first-time registration/pending-state UI. Tenant activation, DNS, Cloud Run, contracts, provider credentials and inventory remain separate platform-controlled gates.

## Technical Context

**Language/Version**: TypeScript 5.x, Node.js as declared by the project.
**Primary Dependencies**: Express, Firebase Admin/Auth, Drizzle ORM, PostgreSQL, React, Vite.
**Storage**: Existing PostgreSQL tenant tables plus one additive nullable unique identity column.
**Testing**: `node:test` through `tsx --test tests/*.test.ts`; TypeScript check via `npm run lint`; Vite production build via `npm run build`.
**Target Platform**: Existing Atoll Desk Cloud Run application; implementation and tests local only.
**Project Type**: Full-stack web application.
**Performance Goals**: Registration and onboarding status reads complete within the existing API request budget; no external network calls during registration.
**Constraints**: Verified Firebase identity required; no client-selected tenant ID or hostname; pending tenant cannot enter operational routes; no production migration or deployment.
**Scale/Scope**: One initial workspace per Firebase UID; existing tenant tables and current partner UI.

## Constitution Check

- Tenant isolation: PASS — registration owner UID and pending-only profile endpoints; normal access gate unchanged.
- Evidence before commercial claims: PASS — no rates or sellable inventory created.
- Human control of external effects: PASS — no sends, ad spend, provider connection or DNS/Cloud Run mutation.
- Recovery/security: PASS for local code; production migration remains gated by a separately verified recovery point.
- Test-first: REQUIRED for every behavior change.
- Auditability/least privilege: PASS — registration and profile changes audited; first-admin scoped by UID.
- Zero-claim automation: PASS — automation is an operator, not a legal owner or approver.

## Project Structure

```text
src/db/schema.ts
src/server/partnerRegistration.ts
src/server/partnerRegistrationRoutes.ts
server.ts
drizzle/0018_partner_self_registration.sql
drizzle/meta/_journal.json
src/components/PartnerPlatformModule.tsx
tests/partner-registration.test.ts
tests/partner-registration-routes.test.ts
tests/tenant-dashboard-architecture.test.ts
specs/001-partner-self-service-registration/{spec.md,plan.md,research.md,data-model.md,quickstart.md,contracts/,tasks.md}
```

**Structure Decision**: Add a focused registration service and route module rather than extending the large tenant dashboard route. Reuse existing UI module and auth provider.

## Phase 0 Research

See [research.md](research.md). Decisions are resolved; no external provider research or live cloud access is needed.

## Phase 1 Design

See [data-model.md](data-model.md), [contracts/partner-registration-api.md](contracts/partner-registration-api.md), and [quickstart.md](quickstart.md).

## Complexity Tracking

No constitution violations. One focused service/route split is justified to make the pre-tenant auth boundary independently testable.
