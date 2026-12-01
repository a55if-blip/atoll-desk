# Atoll Desk readiness and platform-access Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Restore safe authenticated platform-admin access during the missing tenant schema window and add a truthful live readiness dashboard.

**Architecture:** A pure exact-host/admin policy helper gates the existing tenant middleware fallback. A protected read-only API inspects database table presence and environment configuration flags. A lazy-loaded React module renders the server-derived result using the existing Tailwind and icon stack.

**Tech Stack:** TypeScript, Express, Drizzle/PostgreSQL, React, Tailwind CSS v4, Bun test runner.

**Spec:** docs/superpowers/specs/2026-12-01-atoll-desk-readiness-design.md

## Global Constraints
- Preserve the dirty worktree; do not reset, stash, stage, commit or push unrelated changes.
- Never expose secret values in API responses, logs or UI.
- Never grant partner hosts platform fallback.
- No production DB migration, DNS change, provider write, live message, commit, push, merge or deployment.
- The readiness API is authenticated and admin-only.
- Unknown/unverified provider state is not passed.

## Review Focus
- Attacker-controlled partner/custom host cannot use fallback.
- Unverified email or non-admin account cannot use fallback.
- PostgreSQL missing a different table does not use fallback.
- Partial/missing schema is reported blocked, not green.
- Unset provider credential is reported without leaking a secret.

### Task 1: Safe platform schema bootstrap
Files: src/server/tenantPolicy.ts, src/middleware/tenantAccess.ts, tests/tenant-schema-bootstrap.test.ts.
- [x] Add failing tests for exact host, verified admin email, unverified email, non-admin email, partner host, wildcard/subdomain and unrelated missing table.
- [x] Run focused test and confirm failure.
- [x] Implement pure helper canUsePlatformSchemaBootstrapFallback(input): boolean.
- [x] Use only in tenant_domains missing-schema catch; create synthetic platform context only if helper passes.
- [x] Run focused policy and middleware tests.

### Task 2: Read-only readiness API
Files: create src/server/readiness.ts; modify server.ts; test tests/readiness.test.ts.
- [x] Add failing tests for missing tenant tables, configured/absent encryption, WhatsApp and Ads keys, email not configured and database unavailable.
- [x] Implement buildReadinessChecks({tables, env, databaseOk}) with stable IDs, status, detail and remediation.
- [x] Register GET /api/system/readiness behind requireAuth and requireAnyRole('admin'); inspect information_schema only.
- [x] Verify responses contain no secret values.
- [x] Run focused and route inventory tests.

### Task 3: Readiness UI and navigation
Files: create src/components/ReleaseReadinessModule.tsx; modify src/types/atoll.ts, src/components/Sidebar.tsx, src/App.tsx; test tests/readiness-ui-contract.test.ts.
- [x] Add failing UI contract tests for route registration, lazy loading, admin-only nav and semantic statuses.
- [x] Implement responsive dashboard with summary counts, grouped checks, timestamp, remediation text and retry.
- [x] Fetch with Firebase ID token and cache no-store; distinguish loading, stale, unauthorized, error and empty states.
- [x] Keep partner-only navigation unchanged and hide readiness from non-platform-admins.
- [x] Run focused tests and production build.

### Task 4: Design context and verification
Files: DESIGN.md, UX-CONTRACT.md, spec and plan under docs/superpowers/.
- [x] Verify design tokens against src/index.css and the existing Tailwind palette.
- [x] Run designmd lint: zero errors and zero warnings.
- [x] Run bun run lint, bun run test, bun run build, npm audit --audit-level=moderate and git diff --check.
- [x] Run frontend-design-premium strict audit: zero errors, zero warnings, zero unresolved findings; add canonical ValidatedForm and migrate product forms.
- [x] Confirm no cloud, database, provider, DNS or GitHub writes occurred.
- [x] Record passed, blocked and externally gated items without marking external dependencies passed.
