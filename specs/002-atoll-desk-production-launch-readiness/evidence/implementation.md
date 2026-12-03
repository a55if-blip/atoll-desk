# Implementation evidence — T005

## T005 — Recovery attestation contract and freshness policy

**Status:** Implemented and locally verified. Production recovery evidence remains unconfigured until an actual private export and isolated restore are performed.

### Changes

- Added typed `RecoveryAttestation` and `RecoveryAttestationValidation` contracts in `src/server/recoveryIntegrity.ts`.
- Added fail-closed validation for explicit production environment, capture/restore timestamps, private object bucket/name identity, positive object generation, positive safe size, SHA-256 format, PostgreSQL 18 schema identity, matching source/restore schema fingerprints, successful isolated restore, and positive restored public-table count.
- Enforced bounded freshness (24 hours by default; no more than seven days), clock-skew tolerance, and timestamp ordering.
- Wired `src/server/readiness.ts` to require explicit environment, engine, object, schema, restore, and manifest evidence. Missing evidence remains not configured; invalid or stale evidence is blocked.
- Readiness output continues to omit hashes, object identifiers and secret values.
- Added unit tests for valid evidence, missing fields, wrong environment, non-isolated restore, failed restore, schema mismatch, checksum mismatch, stale timestamps and future timestamps.

### Verification

- `npm run lint` — passed (`tsc --noEmit`).
- Focused recovery/readiness tests — 23 passed, 0 failed.
- Full local suite — 290 tests total, 279 passed, 0 failed, 11 environment-gated integration/staging tests skipped.
- `npm run build` — passed. Build used a local-only placeholder Maps key solely to satisfy the repository's bundle-verification test; no image was deployed and no production secret was read or changed. Existing large 3D bundle warning remains non-fatal.
- `git diff --check` — passed.

### Boundary

No production database was started, no export was captured, no Cloud Run service was changed, and no production readiness flag was written. T005 is code-complete; T006 hardening and T007–T009 actual export/restore/attestation remain separate tasks.


## T006 — Private recovery export hardening

**Status:** Implemented, locally verified, and live preflight verified against the dedicated recovery runner and private recovery bucket.

### Changes

- Added a preflight check before any database query or dump: Cloud Storage bucket public-access prevention must be enforced and uniform bucket-level access enabled.
- Requires a bounded lifecycle delete rule scoped to the Atoll Desk recovery prefix; configured soft-delete and object-retention periods are included in the maximum-retention calculation (30 days by default, configurable only within 1–90 days).
- Reads the bucket IAM policy and rejects public principals. The runtime service account must have exactly bucket-scoped `roles/storage.objectCreator` and `roles/storage.objectViewer` grants; project-wide Owner, Editor and Storage roles are rejected.
- Requires a dedicated project custom role `atollRecoveryBucketAuditor` with exactly `resourcemanager.projects.getIamPolicy`, `storage.buckets.get`, and `storage.buckets.getIamPolicy`, assigned to the recovery runner. A separate conditional `atollRecoveryBucketObjectTransfer` role provides only object create/read on the dedicated prefix. Cloud SQL client access is conditional on the single PostgreSQL 18 instance; Secret Manager access is scoped to the SQL password secret.
- Preserves generation-preconditioned object creation, dump and manifest read-back checksum verification, and temporary-file cleanup.
- Provider error bodies are no longer included in thrown upload/download errors; export failures emit only a bounded error code and a generic message. Operational logs no longer include database or bucket names.
- Added policy tests for private access, uniform access, bounded retention, scoped roles, public grants and broad project-level storage access.

### Verification

- `npm run lint` — passed.
- Focused recovery/readiness tests — 25 passed, 0 failed.
- Full suite after T006 — 293 tests, 282 passed, 0 failed, 11 environment-gated tests skipped.
- `git diff --check` — passed.

### Deployment boundary

The one-shot recovery runner and dedicated private bucket are provisioned and the live preflight passes. The production app service identity and production service configuration remain unchanged; the exporter is inert unless explicitly invoked by the dedicated Cloud Run Job or by the exact service name with its explicit flag.


### Live configuration and recovery execution — 2026-12-04

- The existing production app identity remains unchanged; its pre-existing project-level Editor grant was not removed or modified. A separate least-privilege recovery identity was created for one-shot recovery operations.
- The runner has the exact read-only bucket-audit custom role, prefix-conditional object create/read permissions, Cloud SQL client access conditionally scoped to the production PostgreSQL 18 instance, and Secret Manager access scoped to the existing SQL password secret. No service-account key was created.
- The original recovery bucket was left untouched because the active operator identity could not update its lifecycle metadata. A new dedicated bucket was created with public-access prevention enforced, uniform bucket-level access enabled, a 30-day delete lifecycle restricted to `atoll-desk/production/`, and soft-delete/retention periods set to zero. The recovery runner's object permissions are conditionally restricted to that bucket prefix.
- Cloud Run Job `atoll-desk-recovery-export` passed bucket preflight, captured a PostgreSQL 18 custom-format dump, uploaded it with generation preconditions, and independently read back both dump and manifest. Dump size: 56,655 bytes; archive entries: 97; source database size: 9,279,167 bytes; public table count: 18. SHA-256 and object generations are retained in the local ignored SDD evidence ledger and private recovery manifest.
- Cloud Run Job `atoll-desk-recovery-restore-verify` restored that exact dump into an ephemeral PostgreSQL 18.7 sidecar. The source and restored schema fingerprints matched, and the public table count matched at 18. The job generated a restore-linked JSON attestation and a human-readable Markdown report; both objects passed read-back verification.
- T007, T008 and T009 are complete. The detached RSA-SHA256 signature was created using IAM Credentials `signBlob`, verified against the Google service-account certificate, and read-back verified alongside the attestation and report. The signing key is Google-managed; no user-managed key material or service-account key was created. Evidence metadata is linked in `evidence/recovery-release-checklist.md`.
- The production app service, service identity, revision traffic allocation, DNS, migrations and partner domain mapping were not changed. Cloud SQL was already RUNNABLE with activation policy ALWAYS before this session; this session did not start, stop or change its activation policy.
