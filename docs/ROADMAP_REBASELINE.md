# Atoll Desk roadmap re-baseline

## Repository tracking is authoritative

Use GitHub pull-request numbers from `a55if-blip/atoll-desk` as the only PR tracking identifiers. Planning identifiers such as PR #17–#37 are not repository PR numbers and must not be used as merge or release references.

Current stacked release sequence at the time of this branch:

- PR #2 — partner dashboard release candidate.
- PR #3 — Ministry catalogue staging for partner go-live.
- PR #4 — evidence-backed property promotion and supplier-rate approval; head branch `property-promotion-resolution`, latest verified fix `19e2568`, base `partner-go-live-resolution`.
- Asset-correlation hardening is developed as a child of PR #4 so the temporal invariant, accounting and asset controls can be reviewed before the stack is merged. Its pull request must target `property-promotion-resolution`, not bypass the stack.

Do not merge stacked PRs out of order. A green CI run is evidence for the exact commit and target branch only; it is not production acceptance or deployment authorization.

## Test provenance stays separate

Never aggregate test counts across unrelated artifacts. Record the artifact, commit or snapshot, command, environment and result for each suite. The current Atoll Desk branch result is 251 tests, 240 passed, 0 failed and 11 skipped. The skipped tests are individually classified in `TEST_SKIP_CLASSIFICATION.md`. The frozen ZIP, Python pipeline and React starter retain their own independent test evidence.
