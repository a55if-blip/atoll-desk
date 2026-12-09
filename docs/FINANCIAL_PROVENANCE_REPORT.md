# Atoll Desk — Financial Provenance Report (Candidate)

Date: 2026-11-30. Status: read-only audit finding. No production data was accessed or altered.

## Conclusion

The financial figures shown on the live Atoll Desk dashboard are **not independently verified
financial state**. They are derived from hardcoded sample records that are inserted into Cloud SQL
when the finance tables are empty, and the frontend also starts from the same sample data before any
API response arrives. They must not be used for financial decisions.

## Data flow traced

1. UI: `src/components/OverviewModule.tsx` computes `openPayables` and `totalCommission` by reducing
   `bookingLinks` in React state; journal/refund/wallet/bank counts come from the same state.
2. State origin: `src/App.tsx`:
   - `useState(INITIAL_JOURNALS)`, `INITIAL_BOOKING_LINKS`, `INITIAL_REFUNDS`,
     `INITIAL_TREASURY_ACCOUNTS`, `INITIAL_BANK_FEED` — all defined in `src/data/seedData.ts`.
   - `refreshFinanceState()` fetches `/api/finance/state` and applies the response via
     `applyFinanceState()` when a user is signed in.
3. API: `server.ts` route `/api/finance/state` calls `getFinanceState()` in
   `src/db/financeRepository.ts`.
4. Repository: `getFinanceState()` calls `ensureFinanceSeeded()` first, then selects from
   `ledgerAccounts`, `journalEntries`, `journalLines`, `bookingFinanceLinks`, `refundCases`,
   `treasuryAccounts`, `bankFeedLines`, `auditEvents`.
5. Seeding: `ensureFinanceSeeded()` inserts `SEED_ACCOUNTS`, `SEED_TREASURY_ACCOUNTS`, `SEED_JOURNALS`,
   `SEED_BOOKING_LINKS`, `SEED_REFUNDS`, `SEED_BANK_FEED`, `SEED_AUDIT_EVENTS` — hardcoded constants in
   `src/db/financeRepository.ts` — when `ledgerAccounts` has no rows.

## Reported figures and their source

| Dashboard item | Reported value | Source in current code |
|---|---|---|
| Open payables | $16,338.33 | Sum of `supplierPayableUsd - supplierPaidUsd` over `SEED_BOOKING_LINKS` / `INITIAL_BOOKING_LINKS` |
| Commission | $1,554.60 | Sum of `commissionUsd` over the same sample booking links |
| GL journals | 6 | `SEED_JOURNALS` count (sample journal entries) |
| Refund cases | 2 | `SEED_REFUNDS` count |
| Wallet entries | Displayed | `SEED_TREASURY_ACCOUNTS` includes a `Digital Wallet` account with a hardcoded 30,000 USDC balance; journal line `1040` is sample data |
| Bank reconciliation | 1 unmatched | `SEED_BANK_FEED` item `BF-2611-03`, card deposit 1,664.49, `matchedJournalId: null`, `status: 'Unmatched'` |

Sample records contain example counterparty names (e.g. Tariq Al-Mansoor, Kenji Takahashi) and
illustrative bank/merchant institutions. They are not evidence of real transactions.

## Live check performed (read-only)

- `GET https://atolldesk.xyz/api/finance/state` returned **HTTP 200 anonymously** on the deployed
  revision. The security branch's `requireAuth + requireAnyRole('admin','finance')` guard is **not
  deployed** to production.
- Response shape: `accounts[11]`, `journals[6]`, `bookingLinks[2]`, `refunds[2]`,
  `treasuryAccounts[5]`, `bankFeed[3]`, `auditEvents[117]` — consistent with seeded sample records.
- `GET /api/finance/health` returned 200 anonymously (intended for infrastructure probes).

## Gaps requiring remediation before any financial use

1. Replace seeded finance records with a verified import/migration from authoritative source systems.
2. Enforce server-side authentication and role authorization on every finance endpoint in production.
3. Derive all dashboard balances from posted ledger entries, not React reductions over sample arrays.
4. Add decimal arithmetic for monetary calculations (current code uses `number`).
5. Implement maker/checker separation; the spec forbids self-approval of restricted transactions.
6. Provide immutable audit trail, idempotency keys, and reconciliation evidence for each workflow.
7. Re-run Gate C (staging) and Gate D (independent audit) before release authorization.

This report is evidence, not a claim that the candidate implements the required financial system.
