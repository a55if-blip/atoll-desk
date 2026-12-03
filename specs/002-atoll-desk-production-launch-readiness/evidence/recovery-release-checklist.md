# Atoll Desk — production recovery release evidence checklist

Date: 2026-12-04 (UTC)

## Recovery gate

- [x] Fresh production PostgreSQL 18 logical export captured by the dedicated one-shot recovery runner.
- [x] Export and manifest uploaded with generation preconditions and read-back checksum verification.
- [x] Exact export restored into an isolated, ephemeral PostgreSQL 18.7 sidecar with no production write path.
- [x] Restored schema fingerprint matched source; public table count matched (18).
- [x] Typed restore attestation passed its own contract validation.
- [x] Detached RSA-SHA256 signature created by the dedicated recovery service identity and verified against the Google service-account X.509 certificate.
- [x] Attestation, signature and human-readable restore report each read back at their recorded GCS generation.

## Private evidence reference

The exact bucket URI, object paths, generations, dump and manifest hashes, signer email, and signing key ID are intentionally excluded from this public repository. They are retained in the operator-only SDD evidence ledger and the private recovery bucket. The evidence set contains:

- One PostgreSQL 18 custom-format dump and its manifest.
- One typed recovery attestation bound to the dump generation, byte size, SHA-256 and schema fingerprint.
- One detached RSA-SHA256 signature over the exact attestation bytes.
- One human-readable restore report.

All four evidence objects were independently read back. The detached signature was verified using the matching Google-managed service-account X.509 certificate. The ephemeral PostgreSQL 18.7 restore container shut down at job completion.

## Boundaries and remaining release gates

- The production application service identity and its existing project-level permissions were not changed.
- Production Cloud Run traffic was not changed; the service remains 100% on the existing active revision.
- No production migration, partner DNS change, domain mapping, provider write, customer message, or advertising spend/write was performed.
- This logical export/restore does not provide managed Cloud SQL PITR or replace the need to resolve the Developer-edition backup limitation.
- Remaining launch tasks: production candidate source-image provenance (T001), deployed migration ledger/schema reconciliation (T003), authenticated partner/admin and provider acceptance (T004), then migration rehearsal and subsequent dependent release tasks.
