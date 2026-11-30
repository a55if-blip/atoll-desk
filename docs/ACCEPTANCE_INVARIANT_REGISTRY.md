# Atoll Desk — Acceptance Invariant Registry (Candidate)

Date: 2026-11-30. Source: `src/engine/atollEngine.ts` `runAutomatedAcceptanceSuite()` and
`src/App.tsx` `handleRunAcceptanceSuite()`. No external test suite is executed by this code.

## Nature of the "15-point acceptance suite"

`runAutomatedAcceptanceSuite()` computes 15 booleans from in-memory React state passed from `App.tsx`.
The "Run" handler simply counts `acceptanceResults.filter(r => r.passed).length`, writes a UI audit
event, and sets a banner message. It does **not** run staging tests, call an external service, or
create reproducible evidence. It is a local deterministic precheck over workspace state.

## Failing invariant — established, not inferred

**Invariant #12 — "Bank and gateway transactions reconcile without unexplained differences."**

Implementation (`src/engine/atollEngine.ts`):
```
const reconciledFeedCount = bankFeed.filter((f) => f.status === 'Reconciled').length;
const t12 = bankFeed.length > 0 && reconciledFeedCount === bankFeed.length;
```
Cause: `SEED_BANK_FEED` in `src/db/financeRepository.ts` contains `BF-2611-03`
(`tr-card-gw`, card deposit 1,664.49, `matchedJournalId: null`, `status: 'Unmatched'`).
UI banner in `App.tsx` explicitly says: "Reconcile the unmatched card deposit in Treasury to
achieve 15/15." Therefore the 14/15 result is a deterministic consequence of seeded sample data.

## Registry of the current 15 checks

| ID | Statement (abbreviated) | Source condition | Category (spec mapping) |
|---|---|---|---|
| 1 | Resort rate traceable to source | `verifiedRates` non-empty, all `sourceUrl` starts with http | Verified rate integrity |
| 2 | Stale rate blocked | `t2`: stale check returns `BLOCKED_UNVERIFIED_RATE` | Verified rate integrity |
| 3 | Supplier contract cannot be overwritten by lower tier | `tierCheck.tierViolation === true` | Verified rate integrity |
| 4 | Missing stop-sale never establishes availability | `t4`: Unknown + quote blocked | Stop-sale enforcement |
| 5 | Confirmed stop-sale blocks room/date | `t5`: Stop Sale + quote blocked | Stop-sale enforcement |
| 6 | Guest contact verified independently | `enquiries.some(contactVerified)` | Data privacy / integrity |
| 7 | Quotation includes taxes, transfers, meal plan | `sampleQuote` components > 0 | Tax / quote integrity |
| 8 | Guest payments reconcile against invoices | `guestPaidUsd <= guestInvoiceUsd` | AR integrity |
| 9 | Supplier liabilities reconcile | `invoice - commission - payable` near zero | AP integrity |
| 10 | Refunds require approval and cannot execute twice | unique idempotency keys, `!executed || humanApproved` | Refund integrity |
| 11 | Every posted journal balances | `validateJournalLines(j.lines).valid` | Journal balancing |
| 12 | Bank/gateway transactions reconcile | all `bankFeed` rows `Reconciled` | Treasury reconciliation — **FAILING (seeded)** |
| 13 | Wallet transactions have traceable counterpart | wallet account + journal account `1040` exist | Wallet balance integrity |
| 14 | Agent failures produce incidents and recovery records | `incidents` all have diagnosis + actionTaken | Integration reliability |
| 15 | No agent bypasses human financial authorization | 49 bots, all `canAuthorizeFunds === false`, treasury signoff required | Approval boundary |

## Coverage gaps versus the proposed 15 areas

The current registry does **not** directly test authentication, role-based authorization,
cross-user record isolation, audit attribution, sensitive-data protection, property data integrity,
or production configuration/release readiness. These are covered only by separate offline test files
(`tests/`) and require staging evidence. Do not map the current 15 checks 1:1 to the proposed
coverage list without an explicit mapping exercise.

## Required before release

1. Preserve the existing registry; add the missing coverage areas explicitly.
2. Execute all 15 invariants in isolated staging with synthetic records and signed identities.
3. Record test ID, environment, input, expected/actual result, evidence, and cleanup result.
4. Fail closed if the staging target is not on the explicit allowlist.
5. Produce reproducible Gate C evidence. Until then, 14/15 is a local workspace precheck only.
