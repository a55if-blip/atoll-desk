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
- Production recovery revision `atoll-desk-00056-pav` completed the isolated restore verification; final attestation revision `atoll-desk-00058-geq` is Ready and tagged `production-recovery-verified`; one-shot export flag has been removed from the service template.
- Production traffic remains 100% on `atoll-desk-00031-44q`; the recovery revision receives 0% production traffic.

## Identity isolation — project and synthetic test suite verified

- Staging Firebase project: `dddd-ace72`; billing disabled.
- Production Firebase project: `maldives-live-6424`.
- Nine synthetic test identities are present only in staging; none were found in the production Auth project.
- The staging runtime service account has Firebase Auth viewer access only on `dddd-ace72`; the production runtime service account has it only on `maldives-live-6424`.
- Secret Manager access is environment-scoped: the staging runtime can read only the staging SQL password secret, and the production runtime can read only the production SQL password secret.
- Production revision explicitly records `ATOLL_STAGING_SYNTHETIC_AUTH_DISABLED_IN_PROD=true` and `ATOLL_STAGING_SYNTHETIC_USERS_ABSENT_FROM_PROD=true`.
- Staging revision `atoll-desk-staging-00023-toj` is Ready with Firebase project/audience `dddd-ace72`, synthetic audience `atoll-desk-staging`, and the final real-token cross-project attestation.
- Staging acceptance attestation: 11 passed, 0 skipped, recorded at `2026-12-02T10:22:50Z` against revision `atoll-desk-staging-00021-wey`. Cloud Run logs confirm one synthetic finance journal POST returned 201, its reversal returned 201, and 21 unauthorized finance-write attempts returned 403. Final readiness revision `atoll-desk-staging-00023-toj` uses the same immutable image digest `sha256:575be09c98c50dbe923e21cce51639301ad769a47cbd56264350398f816fc2ab`; only evidence environment variables were updated.
- The staging candidate remains tagged/no-traffic; the existing staging service traffic was not shifted.

## Final real-Firebase cross-project proof — passed

- At `2026-12-02T11:15:58Z`, a short-lived Firebase ID token was minted for a synthetic identity in the dedicated staging Auth project `dddd-ace72`.
- Firebase Admin verified the token with revocation checking enabled. The same token was accepted by the staging candidate (`/api/me` HTTP 200) and rejected by the production candidate (`/api/me` HTTP 401).
- The test used the existing dedicated staging runtime identity and existing Firebase signing permission. No new IAM grant was added, no production identity was created or modified, and no production data was written.
- The temporary staging test identity was deleted immediately after the check. The token remained in memory and was not printed or persisted.
- The real-token acceptance and production-rejection results and timestamps are recorded in both candidate revisions.

## Final readiness attestation — passed

- Production readiness revision: `atoll-desk-00058-geq`, Ready, image `sha256:23775ca2cea314dceda050e9b210d4dadbe49f6cf31c3b1242b572b259b8939c`.
- Staging readiness revision: `atoll-desk-staging-00023-toj`, Ready, image `sha256:575be09c98c50dbe923e21cce51639301ad769a47cbd56264350398f816fc2ab`.
- The same pure readiness evaluator was run against the exact environment of each deployed revision using the corresponding Cloud Run server clock. Production returned `production-recovery=passed` and `firebase-identity-isolation=passed`; staging returned `firebase-identity-isolation=passed` (production recovery is intentionally evaluated only on the production service).
- All required identity-evidence fields were present on both candidate revisions. The checks verified the 9-identity inventory, project and audience separation, runtime Firebase IAM isolation, SQL-secret IAM isolation, 11/11 staging authorization acceptance, and real-token cross-project rejection.
- Production traffic remains 100% on `atoll-desk-00031-44q`; candidate revision `00058-geq` receives 0% traffic. Staging traffic remains 100% on `atoll-desk-staging-00003-qjw`; candidate revision `00023-toj` receives 0% traffic.

## Final verification and release controls

- Focused readiness suite: 14 passed, 0 failed, 0 skipped.
- Full local suite: 193 passed, 0 failed, 10 staging-only checks skipped by design; the deployed staging authorization suite is separately attested at 11 passed, 0 skipped.
- Vite production build passed; TypeScript lint passed; `git diff --check` passed. Vite emitted only the existing large 3D chunk advisory.
- Production recovery dump SHA-256 and restore SHA-256 match; the archive contains 97 entries and the isolated PostgreSQL 18 restore verified 18 public tables and 24 restored database objects.
- Self-review confirmed: the recovery exporter is inert outside the exact production service and one-shot flag; object writes use generation preconditions and read-back SHA-256 verification; temporary dumps are removed; synthetic HMAC auth requires the exact staging service, enabled flag and dedicated issuer; production uses Firebase `verifyIdToken(token, true)`; readiness output excludes secrets and hashes.
- No PR merge, DNS update, database migration, customer messaging, production finance write, or production traffic shift was performed.
- **Recovery and identity-isolation layer: COMPLETE.** It is ready as a prerequisite for the next controlled release gate; this does not certify the separate tenant-migration, partner-domain, portfolio, or integration launch gates.


## Revalidation against current deployed candidates — 2026-12-02

This revalidation supersedes the earlier staging candidate references above.

- Current production recovery attestation: `atoll-desk-00058-geq`, Ready, image digest `sha256:23775ca2cea314dceda050e9b210d4dadbe49f6cf31c3b1242b572b259b8939c`; recovery hash, generation, restore timestamp, 18 restored tables, 97 archive entries, and 24-hour maximum age are recorded on the revision.
- Current staging candidate: `atoll-desk-staging-00025-fit`, Ready, image digest `sha256:42b33762653ca3454a4a5e809c3e29045fb0ea9505aec9a0031439feea34b878`; Firebase project `dddd-ace72`, production project `maldives-live-6424`, nine synthetic staging identities, Firebase IAM isolation, SQL-secret IAM isolation, and real-token cross-project acceptance/rejection attestations are present.
- Staging traffic is 100% on `atoll-desk-staging-00025-fit`; prior staging revisions `00003-qjw` and `00009-dus` receive 0%. The current candidate was tested directly through the authenticated Cloud Run proxy.
- Current staging authorization suite: **11 passed, 0 failed, 0 skipped**. The controlled finance fixture was a synthetic balanced USD 1.00 journal (1010 debit / 3010 credit); the test created and formally reversed it in the isolated staging database. No production finance operation was performed.
- Current production candidate read-only smoke: homepage 200; `/api/finance/health` returned `200 {"ok":true}`; unauthenticated `/api/me`, `/api/tenant/context`, and `/api/partner/dashboard` returned 401 with private/no-store headers.
- Independent recovery restore repeated against the exact GCS object: local mode-0600 download SHA-256 matched `1192a2216e5946730383456bb10a076a8fe846a393ecc285161b39a43b6cdb64`; PostgreSQL 18.7 restore completed with 18 public tables, 23 indexes, and 97 archive entries. The temporary PostgreSQL 18 instance and restore directory were removed; the pre-existing local PostgreSQL cluster was not changed.
- The recovery object is not publicly readable (anonymous GET returned 401). Resource-level Secret Manager policies list only the staging runtime identity for the staging SQL secret and only the production runtime identity for the production SQL secret. Project-level IAM review found no project-wide Secret Manager accessor grant to the staging runtime identity; the production Editor role does not include secret-version access.
- Production traffic remains 100% on `atoll-desk-00031-44q`; production candidate `00058-geq` receives 0%. No production migration, traffic shift, DNS change, customer message, or production finance write was made.

**Final disposition remains: recovery and identity-isolation layer COMPLETE and ready for the next controlled release gate.** Native Cloud SQL PITR remains unavailable on the Developer edition and is explicitly not claimed as enabled; the verified logical recovery path is subject to its recorded 24-hour freshness gate.
