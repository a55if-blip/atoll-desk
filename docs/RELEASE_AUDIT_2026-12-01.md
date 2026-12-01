# Atoll Desk Release and Security Audit — 2026-12-01

## Release decision

**NOT APPROVED FOR PUBLIC PRODUCTION USE.** The application source in the local worktree passes its current automated checks, but the deployed Cloud Run service was serving an older, unauthenticated revision and its latest template references a missing image. The public Firebase Hosting site is a frontend shell with no backend API rewrite. Production database recoverability and required runtime secrets are not verified.

The two public Cloud Run services have been placed behind the Cloud Run Invoker IAM check as emergency containment. This intentionally makes the direct Cloud Run URL return HTTP 403 to anonymous visitors until a properly authenticated release and public routing path are deployed.

## Source and local verification

- Repository: `a55if-blip/atoll-desk`
- Worktree: `/Users/asifm/atoll-desk-pr1-work`
- Branch: `fix/p0-auth-hardening`
- HEAD: `88adf050fb1db3b8cefa9f6c37c74aed288bbba8`
- Existing uncommitted work preserved; no commit, push, PR merge or deletion performed.
- `git diff --check`: passed.
- `bun run lint`: passed.
- `bun run test`: 145 passed, 8 staging-only authorization tests skipped, 0 failed (153 total).
- `bun run build`: passed using the registered Firebase web app configuration; the Maps key was a local verification placeholder, not a deployable production key.
- `docker compose config --quiet`: passed.
- `npm audit --audit-level=moderate`: 0 vulnerabilities.
- Frontend build warning: lazy-loaded Maldives villa 3D chunk is 583.52 kB raw / 145.24 kB gzip.

The 8 skipped tests require a staging URL and dedicated test identities. They are not counted as passed.

## Live incident and containment

Cloud Run service: `atoll-desk`, project `maldivesagent-72de7-492913`, region `us-west1`.

Before containment, anonymous requests to:
- `/api/finance/state` returned HTTP 200 with finance account, journal, booking-link, refund, treasury, bank-feed and audit payloads.
- `/api/whatsapp/bridge-status` returned HTTP 200 with bridge status/configuration metadata.

Root cause:
- The service had Cloud Run Invoker IAM checking disabled.
- 100% traffic was pinned to old revision `atoll-desk-00014-7wk` (image digest `sha256:9bb6b81b78b235e07adc5b8429265dfb4bd113a26d0cdded5f26a35bcd9ec043`).
- The latest service template referenced `us-west1-docker.pkg.dev/maldivesagent-72de7-492913/atoll-staging/atoll-desk:d2d4313`, which does not exist in Artifact Registry. The newer template was not ready and was not receiving traffic.
- The local source already places finance routes behind Firebase authentication and role authorization, and mounts WhatsApp routes behind authentication; those protections were simply not present in the revision serving traffic.

Containment action:
- Updated the Cloud Run v2 service field `invokerIamDisabled=false` on `atoll-desk` and `atoll-desk-1` using narrowly scoped update masks.
- Verified anonymous requests to `/`, `/api/finance/state`, `/api/whatsapp/bridge-status`, `/api/finance/health` and `/api/tenant/context` now return HTTP 403.
- No container image was uploaded and no new revision or service was created by this containment operation.
- The public Cloud Run URL is therefore not available to anonymous browser users until a complete authenticated release and routing arrangement is in place.

## Hosting and database findings

- Firebase Hosting site `atoll-1c113.web.app` serves the homepage with HTTP 200.
- `/api/finance/state` and `/api/whatsapp/bridge-status` on that Firebase host return HTML SPA content, not backend API responses. The current Hosting rewrite is not an API proxy to Cloud Run.
- The registered Firebase web app is `1:183385031114:web:162281b0103acfb696cf33` in project `maldives-live-6424`. Its browser config was retrieved locally; the API key was not copied into this report.
- Firebase CLI reports no authorized Firebase CLI account, so no Hosting deployment was attempted.
- The production Cloud Run revision is connected to Cloud SQL instance `ai-studio-3ca8daf3`, labelled for AI Studio and using a Developer-edition tier. Cloud SQL reports automated backups are unsupported for this Developer-edition instance. No production migrations were run.
- The separate `atoll-desk-staging-pg` instance is explicitly staging; it was not treated as production.
- A retired Cloud Run revision (`atoll-desk-00015-4bk`) contains database and Gemini credentials as inline environment values rather than Secret Manager references. Values are intentionally omitted; rotate these credentials before any new production deployment.
- The latest service template references `prod-*` Secret Manager entries not found in the inspected secret-name inventory. Secret values were not read.
- The newer runtime needs explicit Firebase project/audience, admin role allowlists, contact HMAC and AES keyring, webhook secrets and (when WhatsApp Web/email functions are enabled) OpenPGP key material. The currently inspected production configuration does not establish these as provisioned.

## Remaining release gates

1. Supply a production-restricted Maps browser key, publish the locally built immutable image from this exact worktree, and verify its digest and startup health.
2. Replace the broken Cloud Run template using verified runtime environment and secret references.
3. Establish a recoverable production PostgreSQL target; do not run schema migrations against the current Developer-edition DB without a verified backup/export and restore test.
4. Configure Firebase Hosting API routing to the authenticated backend; verify Firebase ID-token validation and role allowlists end to end.
5. Run all 8 staging authorization tests with dedicated Firebase test identities.
6. Configure the production WhatsApp webhook, attachment pipeline and OpenPGP session keys; outbound customer messages remain human-approved.
7. Configure Gmail OAuth and OpenPGP email keys; plaintext fallback remains disabled.
8. Connect Google Ads and Yandex accounts. The USD 15/property/day policy is currently code/UI policy only; it is not a provider-enforced hard stop. Maximize Conversions and approval-only non-bid changes are not yet configured in provider accounts.
9. Verify platform and partner domains, DNS TXT challenges, selected resort entitlements and partner subdomain inventory.
10. Complete a final security review, rollback drill and production smoke tests before restoring a public entry point.

## Change log and guardrails

- Cloud mutations made: emergency Cloud Run Invoker IAM check enabled on `atoll-desk` and `atoll-desk-1`.
- No production image upload, revision deployment, traffic reassignment, database migration, backup/export, DNS change, Firebase Hosting deployment, WhatsApp/email send, ad account mutation, GitHub push or PR merge was performed.
- No new Google Cloud resources were created.
- Existing worktree changes were preserved.


## Additional duplicate-service sweep and image smoke

- Found a second public service, `atoll-desk-1`, whose anonymous WhatsApp bridge-status route returned JSON. Applied the same narrowly scoped Cloud Run v2 Invoker IAM check update (`invokerIamDisabled=false`).
- Re-probed both `atoll-desk` and `atoll-desk-1`: anonymous homepage, finance state and WhatsApp bridge-status requests all return HTTP 403.
- `atoll-desk-staging` is already IAM-protected. `atoll-desk-preview` returns only static SPA HTML for the homepage and the two API paths; no backend JSON was observed.
- Built local candidate container image `atoll-desk:release-audit` for `linux/amd64` (175,703,016 bytes; image digest `sha256:88b115ef07322b89f4946b86be9ac91cdeaa47919aa1138cd9e83d0a2aca2330`). It embeds the registered Firebase web-app configuration; the Maps key is deliberately a local placeholder. It was not pushed to Artifact Registry.
- Container smoke using isolated test-only environment: `/` returned 200; `/api/finance/state` and `/api/whatsapp/bridge-status` returned 401 with `private, no-store, max-age=0`; `/api/finance/health` returned 503 because the smoke container intentionally had no database. This verifies the app gate and cache headers, not production DB readiness.
- Removed the smoke container; no Docker containers remain from this work.
