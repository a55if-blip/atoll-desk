# Tasks: Partner Self-Service Registration

## Phase 1 — Domain and data model

- [x] T001 Add failing unit tests for partner registration input validation and generated registration rows.
- [x] T002 Implement pure validation/hostname derivation and deterministic row builder.
- [x] T003 Add `registered_by_uid` nullable unique index migration and Drizzle schema field.
- [x] T004 Verify domain, tenant and migration constraints; do not run production migration.

## Phase 2 — Registration API

- [x] T005 Add failing Express route tests for identity verification, registration, conflicts and owner-scoped pending profile.
- [x] T006 Implement injectable partner registration routes and transactional persistence.
- [x] T007 Add GET/PATCH pending onboarding endpoints, immutable UID ownership and audit events.
- [x] T008 Register routes in server startup and add regression tests proving no commercial activation.

## Phase 3 — Partner UI

- [x] T009 Add failing UI architecture tests for registration and pending setup.
- [x] T010 Add first-time registration mode to PartnerPlatformModule.
- [x] T011 Add pending profile update and readiness checklist UI.
- [x] T012 Preserve existing invitation, platform and active partner flows.

## Phase 4 — Verification

- [x] T013 Run targeted test suite and full `npm test`.
- [x] T014 Run `npm run lint` and `npm run build`.
- [x] T015 Perform read-only security and code review; address Critical/Important findings.
- [x] T016 Record final local verification; keep merge, push, production migration and deployment gated.
