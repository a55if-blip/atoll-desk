# Atoll Desk production launch baseline

Date: 2026-12-04 (UTC)

## Source and release

- Active work was performed in the existing partner self-registration feature worktree and branch; changes remain separate from the live production service.
- The related GitHub pull request remains open and draft. Its CI verification passed before this session's final recovery-runner changes; the updated source still requires the normal PR workflow after publication.
- The latest ready candidate has a tagged test URL but receives no percentage traffic. Production traffic remains 100% on the existing active revision. Exact project, revision, image and artifact identifiers are retained only in the operator-only evidence ledger.

## Database and recovery

- The production database is PostgreSQL 18 in the western US region. A historical snapshot reported STOPPED/NEVER; the fresh readback on 2026-12-04 reported RUNNABLE/ALWAYS. This session did not start, stop or change the activation policy; the origin of the state transition remains unattributed.
- The current Cloud SQL Developer edition does not support the managed backup listing/PITR workflow required by the release plan. This limitation is recorded separately from the successful logical export and isolated restore.
- A dedicated recovery runner and a new private recovery bucket were provisioned. The bucket has public-access prevention enforced, uniform bucket-level access, a 30-day prefix-scoped lifecycle, and no additional soft-delete/retention period. The earlier recovery bucket was left untouched.
- A fresh PostgreSQL 18 logical export completed. Dump and manifest were uploaded with generation preconditions and independently read back with checksum verification. The dump is 56,655 bytes, contains 97 archive entries, and the source reported 18 public tables.
- The exact dump was restored into an ephemeral PostgreSQL 18.7 sidecar in a separate one-task Cloud Run Job. The source and restored schema fingerprints matched, and the public table count matched at 18.
- A typed recovery attestation, detached service-identity signature, and human-readable restore report were uploaded to private storage. Each was read back at its recorded generation; the signature was verified against the Google-managed service-account certificate. Exact private object URIs, generations, hashes, and signer key ID are retained in the operator-only SDD evidence ledger and private bucket, not in this public repository.

## Identity, domains and providers

- The existing production application identity and its prior project-level permissions were not modified. Recovery uses a separate identity with read-only bucket audit, prefix-conditioned object transfer, instance-conditioned Cloud SQL connectivity, secret-scoped SQL credential access, and a narrowly scoped service-identity signing permission.
- The partner subdomain still has no DNS A/CNAME answer and no Cloud Run domain mapping. No DNS or domain mapping changes were made.
- The production migration ledger/schema was not read. The local migration journal contains 19 contiguous entries and the migration-chain test passes; this is not proof of deployed schema reconciliation.
- Authenticated partner/admin acceptance, provider webhooks, email/OpenPGP runtime acceptance, ad account acceptance, and verified resort/rate catalogue acceptance remain incomplete.

## Safety boundary

- No production application deployment, traffic shift, migration, DNS change, provider write, customer send, campaign write or advertising spend was performed.
- The recovery Cloud Run Jobs are one-shot resources and do not run continuously. The production Cloud SQL instance remains RUNNABLE/ALWAYS and may incur ongoing charges independently of this recovery work.
