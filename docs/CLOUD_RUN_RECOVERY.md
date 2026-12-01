# Cloud Run image recovery — Atoll Desk

Updated: 2026-12-01. This is a read-only diagnosis and recovery procedure; no cloud mutation is authorized by this document.

## Current verified condition

- Project: `maldivesagent-72de7-492913`; region: `us-west1`.
- Service: `atoll-desk`.
- 100% current traffic: `atoll-desk-00014-7wk`, immutable image digest `sha256:9bb6b81b78b235e07adc5b8429265dfb4bd113a26d0cdded5f26a35bcd9ec043`.
- Latest service template references `us-west1-docker.pkg.dev/maldivesagent-72de7-492913/atoll-staging/atoll-desk:d2d4313`, which Artifact Registry does not list. Cloud Run reports that latest configuration not Ready.
- Staging service `atoll-desk-staging` is Ready on `atoll-staging/app:49e60d6`; it is not proven to be built from the current local worktree.
- Local branch `fix/p0-auth-hardening` has HEAD `88adf050fb1db3b8cefa9f6c37c74aed288bbba8` and a large uncommitted worktree. Do not build from a different directory or assume the remote image corresponds to this worktree.

## Local validation already performed

- `bun run lint`: passed.
- Production Vite build: passed using a synthetic, non-credential Maps test string.
- Full Bun tests: 141 passed, 8 staging-identity tests skipped, 0 failed (149 total).
- `git diff --check`: passed.
- One non-blocking Vite warning remains: lazy-loaded 3D villa model chunk is 583.52 kB raw / 145.24 kB gzip.

## Recovery requirements

1. Confirm the intended source commit and preserve the existing uncommitted worktree.
2. Produce an immutable image from that exact source and capture its digest. Never infer the intended image from a mutable tag.
3. Confirm runtime secret names, database target, service account IAM, Cloud SQL connectivity, Firebase project/audience and rollback plan. The latest service template's `prod-*` secret references were not found in the current Secret Manager name listing; secret values must never be printed.
4. Obtain explicit approval before any Artifact Registry upload or Cloud Run revision creation because billing is enabled and these operations may incur charges.
5. Obtain separate explicit approval before changing production traffic, DNS, Firebase Hosting rewrites or public access.
6. Validate the candidate on an explicitly allowlisted staging host with real synthetic identities and all 8 staging authorization tests before production consideration.

## Do not do

- Do not route traffic to the missing `d2d4313` tag.
- Do not assume `authorization-v2`, `containment-candidate`, `latest`, or the active production digest is equivalent to the current worktree.
- Do not use Firebase Hosting's catch-all `/index.html` rewrite as an API backend.
- Do not create a production database, upload images, deploy, change traffic, modify DNS or send live messages without the corresponding explicit approval.
