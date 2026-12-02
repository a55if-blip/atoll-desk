# Production Recovery and Identity Isolation — Progress

**Last verified:** 2026-12-02 UTC

## Production recovery

- [x] Built the production-configured image with the one-shot PostgreSQL recovery exporter and PostgreSQL 18 client.
- [x] Deployed a tagged production revision with zero traffic and exported from the production Cloud SQL instance.
- [x] Wrote a private GCS custom-format archive and manifest using create-only object generation preconditions.
- [x] Read both objects back and verified byte length, SHA-256, object generations, database identity, archive entries and table count.
- [x] Downloaded the archive to a mode-0600 temporary file on the authorized Mac.
- [x] Restored the complete archive into an isolated local PostgreSQL 18 database; verified 18 public tables and 24 restored database objects.
- [x] Dropped the temporary restore database, stopped the temporary PostgreSQL 18 server, deleted the local production dump and removed temporary user read access.
- [x] Removed the one-shot export flag from the production candidate template.
- [x] Confirmed production traffic remains 100% on the existing revision; the recovery candidate remains at 0%.

The current Cloud SQL Developer edition still does not provide managed PITR. The verified logical backup is a manual recovery point and must be refreshed within the configured 24-hour window.

## Firebase identity isolation

- [x] Production uses Firebase project/audience `maldives-live-6424`.
- [x] Staging uses the separate Firebase project/audience `dddd-ace72`; its project has billing disabled.
- [x] Nine synthetic test identities exist in staging and all nine are absent from production.
- [x] Synthetic HMAC tokens are selected only for the exact staging Cloud Run service and dedicated test issuer; production has no staging verifier or staging test secret.
- [x] The deployed staging candidate passed all 11 authorization checks, including role boundaries, expired/revoked token rejection, tenant boundaries, privilege-escalation rejection and a controlled synthetic finance write.
- [ ] Complete a real Firebase ID-token cross-project test: staging must accept the token and production must reject it. The one-time test command is awaiting the user's approval in the Remote Desktop review panel; no pass is claimed yet.

## Build and release checks

- [x] `npm run build` passed.
- [x] `npm test`: 190 passed, 0 failed, 10 staging-only integration checks skipped locally; the separate deployed staging suite passed 11/11.
- [x] `npm run lint` passed.
- [x] `git diff --check` passed.
- [ ] Commit and push the completed recovery/readiness work, update PR #2 with exact evidence, and perform the final independent review.
- [ ] Mark this layer fully ready only after the real Firebase token acceptance/rejection evidence is recorded.
