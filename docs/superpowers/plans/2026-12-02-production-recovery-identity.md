# Production Recovery and Identity Isolation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Establish a verified production recovery point and prove that staging identities, credentials, and test-token paths cannot authenticate against production.

**Architecture:** Use the existing production Cloud Run service and private recovery bucket for a one-shot logical PostgreSQL export, with no production traffic shift or schema migration. Keep staging on its dedicated Firebase project, use a distinct Firebase audience for real staging ID tokens, and keep synthetic test JWTs confined to the exact staging service.

**Tech Stack:** TypeScript, Node.js 24, PostgreSQL 18, Cloud Run, Cloud SQL, Cloud Storage, Firebase Authentication, Cloud Build.

**Spec:** `docs/superpowers/plans/2026-12-01-platform-partner-launch.md` and `docs/superpowers/plans/2026-12-01-platform-partner-launch-progress.md`.

## Global Constraints
- Do not shift production traffic, run migrations, change DNS, send external messages, or modify production finance data.
- Do not copy production customer data into staging or third-party systems.
- Use existing Cloud SQL, Cloud Run, Cloud Build and private GCS resources; create no new billable resources.
- Production Firebase project remains `maldives-live-6424`; staging Firebase project is `dddd-ace72` (no billing account attached).
- Staging test issuer is enabled only when `K_SERVICE=atoll-desk-staging` and `STAGING_TEST_AUTH_ENABLED=true`.
- Never log secrets, tokens, customer data, or plaintext recovery content.
- No PR merge until recovery and identity checks pass.

## Review Focus
- Production recovery export must use the production database and service identity, never staging credentials.
- Recovery object creation must be private, generation-protected, checksummed, and restorable.
- Staging Firebase ID-token audience must equal the staging Firebase project ID, not the synthetic test audience.
- Synthetic test JWTs must fail on production even if their signing secret is accidentally present.
- No acceptance test may use a real customer identity or customer data. A balanced synthetic finance fixture may be written and reversed only in isolated staging.

---

### Task 1: Staging identity isolation
**Files:** `src/lib/firebase-config.ts`, `src/lib/stagingTestAuth.ts`, `src/middleware/auth.ts`, staging Cloud Run revision configuration, `tests/staging-test-auth.test.ts`.

- [x] Verify staging Firebase project and Auth API are separate from production and have no billing attachment.
- [x] Set staging Firebase audience to `dddd-ace72`; set synthetic test audience to `atoll-desk-staging`.
- [x] Diagnose the HMAC mismatch using fingerprints only; never log the key or JWT.
- [x] Verify nine synthetic identities exist only in the dedicated staging Firebase project.
- [x] Run role, revocation, cross-user, tenant-boundary, finance-boundary, and privilege-escalation acceptance tests (11/11 passed; zero skipped).
- [x] Verify a real staging Firebase ID token is accepted by staging and rejected by production (2026-12-02T11:15:58Z; staging HTTP 200, production HTTP 401; temporary staging identity deleted).

### Task 2: Production recovery point
**Files:** `src/server/recoveryExport.ts`, `server.ts`, `Dockerfile`, build configuration.

- [x] Build a production-configured image containing the one-shot exporter and PostgreSQL 18 client.
- [x] Deploy a tagged, zero-traffic production revision with the export flag enabled.
- [x] Verify the startup-triggered export on the tagged revision through Cloud Run revision logs.
- [x] Verify the private GCS object and manifest, SHA-256, generation, database identity, archive entry count and timestamp.
- [x] Download only to a mode-0600 temporary file on the authorized Mac; restore to an isolated local PostgreSQL 18 database; verify the complete restore and schema/object counts; stop the test server and remove the temporary dump and restore directory.
- [x] Remove the one-shot export flag from the production service template after success.

### Task 3: Readiness and release evidence
**Files:** `src/server/readiness.ts`, tests, `docs/superpowers/plans/2026-12-02-production-recovery-identity-progress.md`.

- [x] Add secret-safe readiness checks for verified recovery and Firebase identity isolation.
- [x] Run full build, lint, tests, and staging acceptance suite (193 local tests passed; 11 deployed staging checks passed with zero skips; 10 staging-only checks remain skipped in the local unit suite and are covered by the deployed acceptance run).
- [x] Verify production remains on the existing revision at 100% traffic and no schema/DNS changes occurred.
- [x] Verify real Firebase cross-project token evidence and populate the final readiness attestation (staging 200 / production 401; readiness evaluator passed on production revision `00058-geq` and identity readiness passed on staging revision `00023-toj`).
- [x] Update draft PR #2 with exact recovery/identity evidence, candidate revisions, traffic safeguards and separate outstanding launch gates (`00329f76b85df0569fd900d57857999827d25274`).
- [x] Complete a separate self-review: exact-service/one-shot recovery guard, generation-pinned object writes, SHA-256 read-back verification, temporary dump cleanup, staging-only synthetic issuer routing, production Firebase revocation verification, and secret-safe readiness output.
