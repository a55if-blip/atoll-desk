# P0 Remediation Status

## Completed in the local remediation worktree

- Firebase Admin requires an explicit FIREBASE_PROJECT_ID. Token audience validation uses that verified project ID rather than a historical placeholder.
- Browser Firebase configuration is assembled from VITE_FIREBASE_* build values and fails closed when required values are missing or placeholders.
- The operational React workspace presents a sign-in gate before rendering protected dashboard content.
- The public lead-interception JSON was removed from public/. The backend exposes a private, no-store, role-gated endpoint instead. The original customer export is not included in the repository.
- Finance routes require a Firebase ID token plus admin or finance authorization. The health probe exposes health metadata only.
- WhatsApp status, QR, chat, message, and intelligence routes require a Firebase ID token plus admin, sales, or reservations authorization and use private no-store cache headers.
- AI chat and grounded intelligence endpoints require sign-in. Finance audit actor labels derive from verified Firebase identity, not caller-supplied body fields.
- Commercial Drizzle table definitions and indexes were aligned with the baseline SQL migration; database configuration helpers no longer silently default to a historical GCP project.
- A protected daily Ministry catalogue importer covers resorts, hotels, guesthouses, liveaboards, yacht marinas, and homestays. It discovers official CSV exports, validates source hosts, handles malformed multiline CSV fields, deduplicates identities, and stages records as pending_review. Firecrawl is optional; direct official Ministry HTML/CSV retrieval is available as a fallback.
- The Cloud Run Dockerfile builds the frontend, bundles the TypeScript server with esbuild, runs the generated Node 24 JavaScript bundle directly, and prunes development dependencies. Docker build context excludes docs, tests, graph output, local Firebase state, and migrations.
- GitHub Actions CI installs locked dependencies, applies migrations against ephemeral PostgreSQL, runs a real PostgreSQL/OpenPGP session-store rotation check, type-checks, builds, runs tests and npm audit, builds the AMD64 container, and smoke-tests its HTTP and auth gates.
- Ghidra, radare2, and JDK 25 are installed locally for authorized reverse-engineering and binary inspection.
- Graphify was refreshed and used to inspect the application graph and key flows.

## WhatsApp encrypted-session control

The previous plaintext Baileys multi-file session store has been removed from the live manager. Session credentials and Signal keys now use a single OpenPGP-encrypted payload in the PostgreSQL whatsapp_session_store table.

- No plaintext file store or environment-flag bypass remains.
- Every initial auth state, credential update, and Signal-key update is encrypted before persistence.
- A persistence failure closes the socket and suppresses reconnect rather than continuing with unsaved credentials.
- Key rotation is supported: the active private key is first in the keyring, previous private keys remain available for decryption, and the session is re-encrypted with the active public key on load.
- Tests cover encrypted round-trip, tamper rejection, rotation, missing old keys, and session clearing.
- Pairing remains disabled until migration 0004 and these runtime values are provisioned securely: WHATSAPP_SESSION_PGP_PUBLIC_KEY, WHATSAPP_SESSION_PGP_PRIVATE_KEYS (JSON array), and WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE.
- See docs/WHATSAPP_SESSION_SECURITY.md for provisioning, rotation, recovery, and runtime constraints.

## Ministry catalogue verification

A live official directory snapshot on 2026-12-01 yielded 1,314 valid source rows. Two duplicate identities were merged, and a local PostgreSQL end-to-end staging run confirmed 1,312 unique rows, all pending_review:

- 178 resorts
- 17 hotels
- 848 guesthouses
- 163 liveaboards
- 3 yacht marinas
- 103 homestays
- 0 bareboats in the current register

The importer does not publish rates, supplier contracts, or availability. Ministry registration is not proof of sellable inventory.

## Latest local verification

The latest reproducible results are recorded in docs/COMPLETION_GOAL_AND_RELEASE_GATE.md. The verification set includes:

- Locked Bun dependency installation, TypeScript/lint, Vite production build, and automated tests.
- npm audit with no reported vulnerabilities.
- Migrations 0000–0015 (16 migration-ledger records) applied successfully to disposable local PostgreSQL 16; the latest production-mode local integration smoke returned database health 200.
- Local production-mode server and Docker container smoke checks.
- ARM64 and AMD64 Docker image builds.
- Graphify structural diagnosis: no dangling endpoints, no collapsed edges, and no unconnected nodes. The one self-loop is the intentional WhatsApp reconnect callback.

Eight staging authorization tests remain skipped because no allowlisted staging URL and real staging identities/tokens are configured.

## Current release blockers — refreshed 2026-12-01

This section supersedes the earlier pre-refresh status below. The account now has billing enabled and existing Cloud Run / Cloud SQL resources are visible; billing enablement is not spending or deployment authorization.

- `maldives-live-6424` and `maldivesagent-72de7-492913` both report billing enabled. Existing resources may incur charges; no new resources were created during the local verification.
- Existing Cloud Run service `atoll-desk` still serves 100% traffic from healthy revision `atoll-desk-00014-7wk`, but its latest template references a missing Artifact Registry image (`atoll-staging/atoll-desk:d2d4313`) and is not Ready. Do not replace the active revision or route traffic without an approved release plan.
- Existing Cloud SQL instances include `atoll-desk-staging-pg` and `ai-studio-3ca8daf3`; neither is verified as the dedicated production database. Local disposable PostgreSQL validation is not production recovery evidence.
- Production runtime secret references are incomplete: the latest service template references `prod-*` secrets absent from the current Secret Manager name listing. Secret values were not read.
- Firebase Hosting serves the SPA, and `/api/*` still falls through to `/index.html`; no verified backend rewrite is configured.
- WhatsApp webhook registration, OpenPGP production keys, media ingestion and human-approved outbound workflow activation remain outstanding. Email ingestion/thread correlation and OpenPGP delivery are not live.
- Google Ads and Yandex reporting adapters are read-only; provider credentials and lead-to-booking attribution are not connected. No campaign mutation or spend is enabled.
- Partner tenancy foundation is implemented locally, but DNS verification, resort entitlements, partner onboarding and live domain routing remain unconfigured.
- The 8 staging-only authorization tests remain skipped until real staging identities and an allowlisted staging target are supplied.
- PR #1 remains open; the local worktree contains uncommitted changes. No push, merge, approval, production deployment, traffic change, DNS change or live customer message has been performed.

The project is locally validated, not production-ready. See `docs/COMPLETION_GOAL_AND_RELEASE_GATE.md`, `docs/REMAINING_LIVE_DEPENDENCIES.md` and `docs/CLOUD_RUN_RECOVERY.md` for the detailed gates.

## Live release warning — 2026-12-01

A fresh unauthenticated check of the currently serving Cloud Run URL returned HTTP 200 from `/api/finance/state` and `/api/whatsapp/bridge-status`; both responses lacked the expected `no-store` directive. The finance response exposed ledger/account metadata and the WhatsApp response exposed bridge host/port and connection-state metadata. These routes are protected in the current local worktree and covered by anonymous-route tests, so the public service is not yet aligned with the locally verified revision. Do not use the live URL for operational or sensitive data until an authorized staging release and anonymous/authenticated route verification are complete. No live settings or data were changed during this check.

## Production security hotfix — 2026-12-01

Production Cloud Run traffic has been promoted to `atoll-desk-00025-jj4` (100%). The main Cloud Run URL returns 200 for the homepage and database-health probe; anonymous finance read/write, WhatsApp bridge and tenant-context requests return 401 with private/no-store headers. The prior exposed revision remains retained for rollback, but has 0% traffic.

The release includes a narrowly scoped exact-platform-host compatibility path while PostgreSQL `tenant_domains` is missing. It is not a substitute for migrations: partner domains remain fail-closed, and authenticated tenant dashboard requests still require tenant schema. The PostgreSQL 18 Developer instance has automated backups disabled and backup listing unsupported, so no tenant/finance production migrations were run. No authenticated user login was tested in this session.

Live application: https://atoll-desk-rhiad5tcea-uw.a.run.app
Artifact Registry image tag: `security-hotfix-2-20261201`
Cloud Run revision: `atoll-desk-00025-jj4`

Full local tests after the patch: 147 passed, 8 staging-only skipped, 0 failed; TypeScript, build, `npm audit` (0 vulnerabilities), and `git diff --check` passed. The Vite build currently uses a Maps placeholder. PR #1 remains open; no commit, push, merge or independent external security review was performed.
