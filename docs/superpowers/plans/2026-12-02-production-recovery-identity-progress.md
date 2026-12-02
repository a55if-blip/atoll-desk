# Production Recovery and Identity Isolation — Evidence

**Updated:** 2026-12-02
**Scope:** Recovery and identity-isolation layer only. No production traffic switch, schema migration, DNS change, customer messaging, or production finance write was performed.

## Recovery gate — verified

- Production Cloud SQL instance: `ai-studio-3ca8daf3` in `maldivesagent-72de7-492913/us-west1`.
- Source database: `cloud_sql_production_database`; PostgreSQL 18.6; database size at export: 9,279,167 bytes.
- Recovery object: `gs://atoll-desk-prod-recovery-89965565109/atoll-desk/production/2026-12-02T10-27-49-296Z/database.dump`.
- Manifest: same object path with `.manifest.json` suffix.
- Export timestamp: `2026-12-02T10:27:49.296Z`.
- Dump SHA-256: `1192a2216e5946730383456bb10a076a8fe846a393ecc285161b39a43b6cdb64`.
- Dump generation: `1796207269536470`; manifest generation: `1796207269928835`.
- PostgreSQL archive entries: 97; source public tables: 18.
- Independently downloaded the current GCS object to a mode-0600 file, matched the SHA-256, restored it with PostgreSQL 18.7, and verified 18 public tables and 24 restored database objects. No customer row contents were printed.
- The temporary restore database was dropped, the temporary PostgreSQL 18 server was stopped, and the local dump was removed after verification; the existing local PostgreSQL cluster was left intact.
- Production recovery revision `atoll-desk-00056-pav` is Ready and tagged for verification; one-shot export flag has been removed from the service template.
- Production traffic remains 100% on `atoll-desk-00031-44q`; the recovery revision receives 0% production traffic.

## Identity isolation — project and synthetic test suite verified

- Staging Firebase project: `dddd-ace72`; billing disabled.
- Production Firebase project: `maldives-live-6424`.
- Nine synthetic test identities are present only in staging; none were found in the production Auth project.
- The staging runtime service account has Firebase Auth viewer access only on `dddd-ace72`; the production runtime service account has it only on `maldives-live-6424`.
- Secret Manager access is environment-scoped: the staging runtime can read only the staging SQL password secret, and the production runtime can read only the production SQL password secret.
- Production revision explicitly records `ATOLL_STAGING_SYNTHETIC_AUTH_DISABLED_IN_PROD=true` and `ATOLL_STAGING_SYNTHETIC_USERS_ABSENT_FROM_PROD=true`.
- Staging revision `atoll-desk-staging-00021-wey` is Ready with Firebase project/audience `dddd-ace72` and synthetic audience `atoll-desk-staging`.
- Staging acceptance attestation: 11 passed, 0 skipped, recorded at `2026-12-02T10:22:50Z`. Coverage includes role access, revocation, cross-user access, tenant confinement, finance authorization, and client-side role-escalation rejection.
- The staging candidate remains tagged/no-traffic; the existing staging service traffic was not shifted.

## Remaining identity proof before this layer can be marked ready

- The readiness implementation requires a real Firebase ID token minted by the staging Auth project to succeed on staging and fail on production.
- The real-token check uses IAM-backed signing through the existing dedicated staging runtime service account. It does not grant new IAM permissions, create users, or write to production; the short-lived token remains in memory only.
- Until that cross-project token check passes and the readiness attestation is populated, the identity-isolation readiness state must remain incomplete.

## Release controls

- Production candidate image: `sha256:23775ca2cea314dceda050e9b210d4dadbe49f6cf31c3b1242b572b259b8939c`.
- Staging candidate image: `sha256:575be09c98c50dbe923e21cce51639301ad769a47cbd56264350398f816fc2ab`.
- Local verification: build passed; 190 tests passed; lint passed; `git diff --check` passed.
- No PR merge, DNS update, database migration, or production traffic change was performed.
