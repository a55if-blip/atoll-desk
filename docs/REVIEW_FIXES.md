# PR #1 review fixes (follow-up commit)

Static review findings addressed:

1. `requireAuth` now calls `adminAuth.verifyIdToken(token, true)` so revoked sessions and disabled accounts are rejected. C2 tests cover expired and revoked identities.
2. Staging tests no longer use `BASE.includes("staging")`. They require `STAGING_BASE_URL` on HTTPS plus an explicit `STAGING_ALLOWED_HOSTS` allowlist, and reject the known production hosts. If a base URL is set but not allowlisted, the test suite fails closed.
3. C4 no longer attempts an uncontrolled finance write. Unauthorized roles are asserted to return 403. An authorized write runs only when a controlled synthetic fixture is supplied via `STAGING_FINANCE_FIXTURE_JSON`.
4. C3 now uses a real chat-record endpoint (`/api/whatsapp/web/chats/:chatKey/messages`) with two synthetic chat keys from `STAGING_CHAT_KEY_A` / `STAGING_CHAT_KEY_B`, instead of the unsupported `recordId` query on chat history.
5. The committed `node_modules` symlink was removed from git. `.dockerignore` now excludes `node_modules` and `.env*`; the Dockerfile installs dependencies with `npm install --legacy-peer-deps --ignore-scripts`.
6. `maps-key-build.test.ts` now fails when either `VITE_GOOGLE_MAPS_API_KEY` or `RETIRED_MAPS_KEY` is absent, and asserts the retired key is absent from the built bundle.
7. Finance audit actors now use stable verified identity (`uid` plus verified email) via `verifiedActor(req)`; mutable display names are no longer used as the actor.
8. Independent maker/checker finance approval remains a separate release requirement and is not claimed as implemented.

Verification for this commit: `npm run lint` 0 errors; 30 offline tests pass, 8 staging-gated tests skipped; Maps key test passed with both key values supplied.
