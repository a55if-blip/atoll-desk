# Execution Quickstart — Atoll Desk First-Partner Launch

## Local prerequisites

- Use the existing feature worktree: `/Users/asifm/atoll-desk-github-work/.worktrees/partner-self-registration-stack`.
- Confirm the intended branch and clean/known worktree state before edits.
- Use the lockfile and installed dependencies; do not install new dependencies unless a task proves they are needed.
- Do not read or use retired local prototype paths.
- Do not start production Cloud SQL or create billable resources.

## Local verification

```bash
npm test
npm run lint
npm run build
```

For focused tests, use the relevant file, for example:

```bash
npx tsx --test tests/recovery-integrity.test.ts
npx tsx --test tests/release-migration-chain.test.ts
npx tsx --test tests/auth-middleware.test.ts
npx tsx --test tests/tenant-policy.test.ts
npx tsx --test tests/timelinesai-webhook.test.ts
npx tsx --test tests/openpgp-email.test.ts
npx tsx --test tests/ads-policy.test.ts
npx tsx --test tests/readiness.test.ts
```

## Environment safety

- Local tests must use synthetic identities and fixtures.
- Restore rehearsals must use a disposable isolated PostgreSQL database created from the exact private recovery export.
- Never put production credentials in shell history, source files, fixtures, CI logs or evidence documents.
- Never point staging tests at production identities or production data.
- Provider acceptance must use provider-approved test/sandbox capability where available.
- Real customer sends, production DNS, provider credential writes, campaign spend, production migration and traffic changes are not part of local quickstart.

## Evidence folder

Use a private, access-controlled evidence location outside Git for exports, restore dumps, logs, screenshots and provider payloads. In the repository, retain only sanitized evidence metadata, checksums, timestamps and references. Do not commit customer records, attachments, secrets, tokens, keys or raw database exports.

## Phase exit

A phase is complete only when its task checkboxes are backed by command output or target-environment evidence and the corresponding launch gate is current. A passing local test does not satisfy a provider or production acceptance gate.
