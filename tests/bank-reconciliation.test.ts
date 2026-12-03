import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateBankFeedJournalMatch } from '../src/server/bankReconciliation.ts';

const base = {
  feed: { amountUsd: 100, direction: 'Inflow', status: 'Unmatched', matchedJournalId: null },
  treasuryAccount: { ledgerAccountCode: '1010', ledgerAccountType: 'Asset' },
  journal: { isReversal: false, reversedByEntryId: null },
  journalLines: [
    { accountCode: '1010', debitUsd: 100, creditUsd: 0 },
    { accountCode: '1200', debitUsd: 0, creditUsd: 100 },
  ],
  previouslyMatchedAmountUsd: 0,
};

test('bank inflow must match a balanced journal debit to the mapped asset account', () => {
  assert.equal(validateBankFeedJournalMatch(base).valid, true);
});

test('bank outflow must match a balanced journal credit to the mapped asset account', () => {
  const outflow = {
    ...base,
    feed: { ...base.feed, direction: 'Outflow' },
    journalLines: [
      { accountCode: '2010', debitUsd: 100, creditUsd: 0 },
      { accountCode: '1010', debitUsd: 0, creditUsd: 100 },
    ],
  };
  assert.equal(validateBankFeedJournalMatch(outflow).valid, true);
});

test('bank reconciliation fails closed for missing mappings, wrong direction, unbalanced or reversed journals', () => {
  assert.equal(validateBankFeedJournalMatch({ ...base, treasuryAccount: { ledgerAccountCode: null, ledgerAccountType: null } }).error, 'BANK_ACCOUNT_LEDGER_MAPPING_REQUIRED');
  assert.equal(validateBankFeedJournalMatch({ ...base, feed: { ...base.feed, direction: 'Outflow' } }).error, 'BANK_LINE_DIRECTION_DOES_NOT_MATCH_JOURNAL');
  assert.equal(validateBankFeedJournalMatch({ ...base, journalLines: [{ accountCode: '1010', debitUsd: 100, creditUsd: 0 }, { accountCode: '1200', debitUsd: 0, creditUsd: 90 }] }).error, 'JOURNAL_NOT_BALANCED');
  assert.equal(validateBankFeedJournalMatch({ ...base, journal: { isReversal: true, reversedByEntryId: null } }).error, 'JOURNAL_REVERSED');
});

test('bank reconciliation prevents duplicate, over-amount and already-matched statements', () => {
  assert.equal(validateBankFeedJournalMatch({ ...base, previouslyMatchedAmountUsd: 40, feed: { ...base.feed, amountUsd: 70 } }).error, 'BANK_MATCH_EXCEEDS_JOURNAL_AMOUNT');
  assert.equal(validateBankFeedJournalMatch({ ...base, feed: { ...base.feed, status: 'Reconciled' } }).error, 'BANK_LINE_ALREADY_RECONCILED');
  assert.equal(validateBankFeedJournalMatch({ ...base, feed: { ...base.feed, matchedJournalId: 'JRN-1' } }).error, 'BANK_LINE_ALREADY_RECONCILED');
  const partial = validateBankFeedJournalMatch({ ...base, feed: { ...base.feed, amountUsd: 40 }, previouslyMatchedAmountUsd: 30 });
  assert.equal(partial.valid, true);
  assert.equal(partial.matchedAmountAfterUsd, 70);
});


test('treasury account ledger mapping migration assigns seeded bank, card and wallet accounts', () => {
  const migration = readFileSync(new URL('../drizzle/0015_treasury_bank_ledger_mapping.sql', import.meta.url), 'utf8');
  for (const mapping of ["'tr-bml-usd' THEN '1010'", "'tr-hsbc-eur' THEN '1020'", "'tr-card-gw' THEN '1030'", "'tr-wallet-usdc' THEN '1040'", "'tr-bml-mvr' THEN '1050'"]) assert.ok(migration.includes(mapping));
  assert.match(migration, /INSERT INTO ledger_accounts/);
  assert.match(migration, /EXISTS \(SELECT 1 FROM ledger_accounts WHERE code <> '1050'\)/);
  assert.match(migration, /EXISTS \(SELECT 1 FROM treasury_accounts WHERE id = 'tr-bml-mvr'\)/);
  assert.match(migration, /treasury_accounts_ledger_account_code_idx/);
});


test('finance-verified or bank-reconciled journals cannot be reversed after partner attribution', () => {
  const repository = readFileSync(new URL('../src/db/financeRepository.ts', import.meta.url), 'utf8');
  const reversal = repository.slice(repository.indexOf('export async function reverseJournalEntryTx'), repository.indexOf('export async function createBookingFinanceTx'));
  assert.match(reversal, /reconciledBankLines/);
  assert.match(reversal, /tenantBookingAttributions/);
  assert.match(reversal, /Journal cannot be reversed while reconciled bank statement lines are linked/);
  assert.match(reversal, /Journal cannot be reversed after a finance-verified partner booking attribution/);
});


test('bank reconciliation rejects sub-cent statements and journal lines without tolerance', () => {
  assert.equal(validateBankFeedJournalMatch({
    ...base,
    feed: { ...base.feed, amountUsd: 10.005 },
    journalLines: [
      { accountCode: '1010', debitUsd: 10, creditUsd: 0 },
      { accountCode: '1200', debitUsd: 0, creditUsd: 10 },
    ],
  }).error, 'BANK_LINE_AMOUNT_OR_DIRECTION_INVALID');
  assert.equal(validateBankFeedJournalMatch({
    ...base,
    journalLines: [
      { accountCode: '1010', debitUsd: 10.005, creditUsd: 0 },
      { accountCode: '1200', debitUsd: 0, creditUsd: 10 },
    ],
  }).error, 'JOURNAL_LINE_INVALID');
});
