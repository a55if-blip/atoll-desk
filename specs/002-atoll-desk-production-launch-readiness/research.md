# Planning Research — Atoll Desk First-Partner Production Launch

**Date**: 2026-12-04
**Feature**: 002-atoll-desk-production-launch-readiness

## Evidence reviewed

- Feature specification: `specs/002-atoll-desk-production-launch-readiness/spec.md` (55 functional requirements, 15 success criteria, 11 user stories).
- Constitution: `.specify/memory/constitution.md`.
- Spec Kit plan template: `.specify/templates/plan-template.md`.
- Project package: `package.json`.
- Current source map: `server.ts`, `src/db/schema.ts`, `src/middleware/*`, `src/server/*`, `src/db/*`, `src/components/*`, `drizzle/*.sql`, `tests/*.test.ts`.
- Current worktree readback: branch `release/partner-self-registration-stack`; feature spec directory is untracked; no implementation files changed during planning.

## Decisions

1. **Retain the existing application stack.** The repository is a TypeScript Express + React/Vite app using Firebase Admin, PostgreSQL 18 and Drizzle. A platform rewrite would add risk without resolving the actual release gates.
2. **Recovery precedes migration.** A clean-schema migration run cannot establish safety for existing production data. The exact production export must be restored in isolation and the release migration chain applied to that restored copy.
3. **Migration history is reconciled, not reset.** Existing numbered migrations, metadata journal and repair migration must be compared with the deployed ledger. Never renumber or rewrite already-applied production migrations.
4. **Identity is a hard dependency for all tenant-facing features.** Tenant resolution must come from verified token identity and trusted server-side membership/domain binding. Hostnames and request payloads are hints only.
5. **Staging acceptance precedes DNS and production promotion.** API routing, required endpoints, schema, authentication, secret presence and immutable artifact identity must pass on the exact candidate first.
6. **Inventory is separate from registry data.** Ministry records remain review-only. Sellable property, supplier contract, current rate/availability and partner entitlement are distinct approval states.
7. **Provider connectivity requires behavior-level evidence.** Credential presence does not prove webhook delivery, Gmail encryption, ads reporting or spend-stop functionality.
8. **External effects are separated from implementation.** Production DB start, migration, DNS, provider credential/subscription changes, outbound customer sends, ad spend and traffic shift each require explicit authorization.
9. **No new paid resources.** Use existing resources and isolated local/test environments. If the existing stopped database must be started, request cost authorization before doing so.

## Known baseline to revalidate before execution

The specification's 2026-12-04 baseline reports a stopped Cloud SQL instance with stale recovery evidence; prior deployed route/schema drift; no partner DNS/mapping; no approved sellable inventory/rates/entitlements; empty TimelinesAI webhook subscriptions; incomplete Gmail/OpenPGP runtime; read-only Ads/Yandex clients without provider spend-stop proof; SPA fallback on API paths; and missing real administrator acceptance. These observations are not presumed current after this date. T001–T004 refresh them.

## Unresolved external dependencies (not planning questions)

- Cost approval if Cloud SQL must be started.
- Named production operator and change window.
- Actual verified administrator sessions for both platform and partner roles.
- Supplier/contract evidence and human catalogue/rate approvals.
- Provider-side credentials, webhook configuration, recipient keys and spend-stop controls.
- DNS ownership proof and explicit DNS publication approval.

Each remains a visible blocked gate until evidence is supplied; no default assumption is made.
