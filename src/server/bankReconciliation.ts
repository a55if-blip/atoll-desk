import { centsToUsd, sumCents, toCents } from '../utils/money.ts';

export interface BankFeedJournalMatchInput {
  feed: { amountUsd: number; direction: string; status: string; matchedJournalId?: string | null };
  treasuryAccount: { ledgerAccountCode?: string | null; ledgerAccountType?: string | null };
  journal: { isReversal: boolean; reversedByEntryId?: string | null };
  journalLines: Array<{ accountCode: string; debitUsd: number; creditUsd: number }>;
  previouslyMatchedAmountUsd: number;
}

export interface BankFeedJournalMatchResult {
  valid: boolean;
  error?: string;
  journalCashAmountUsd?: number;
  matchedAmountAfterUsd?: number;
}

/** Validate a statement line against a balanced journal and its mapped bank ledger account. */
export function validateBankFeedJournalMatch(input: BankFeedJournalMatchInput): BankFeedJournalMatchResult {
  const { feed, treasuryAccount, journal, journalLines } = input;
  const amountCents = toCents(Number(feed.amountUsd));
  if (feed.status !== 'Unmatched' || feed.matchedJournalId) return { valid: false, error: 'BANK_LINE_ALREADY_RECONCILED' };
  if (amountCents === null || amountCents <= 0 || !['Inflow', 'Outflow'].includes(feed.direction)) {
    return { valid: false, error: 'BANK_LINE_AMOUNT_OR_DIRECTION_INVALID' };
  }
  if (!treasuryAccount.ledgerAccountCode || treasuryAccount.ledgerAccountType !== 'Asset') {
    return { valid: false, error: 'BANK_ACCOUNT_LEDGER_MAPPING_REQUIRED' };
  }
  if (journal.isReversal || journal.reversedByEntryId) return { valid: false, error: 'JOURNAL_REVERSED' };
  if (journalLines.length < 2) return { valid: false, error: 'JOURNAL_LINES_MISSING' };

  let debitCents = 0;
  let creditCents = 0;
  for (const line of journalLines) {
    const debit = toCents(Number(line.debitUsd));
    const credit = toCents(Number(line.creditUsd));
    if (debit === null || credit === null || debit < 0 || credit < 0 ||
        (debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      return { valid: false, error: 'JOURNAL_LINE_INVALID' };
    }
    debitCents = sumCents(debitCents, debit);
    creditCents = sumCents(creditCents, credit);
  }
  if (debitCents !== creditCents) return { valid: false, error: 'JOURNAL_NOT_BALANCED' };

  const cashLines = journalLines.filter((line) => line.accountCode === treasuryAccount.ledgerAccountCode);
  const cashDebitsCents = cashLines.reduce((sum, line) => sumCents(sum, toCents(Number(line.debitUsd))!), 0);
  const cashCreditsCents = cashLines.reduce((sum, line) => sumCents(sum, toCents(Number(line.creditUsd))!), 0);
  const journalCashAmountCents = feed.direction === 'Inflow' ? cashDebitsCents : cashCreditsCents;
  const oppositeSideCents = feed.direction === 'Inflow' ? cashCreditsCents : cashDebitsCents;
  if (journalCashAmountCents <= 0 || oppositeSideCents !== 0) {
    return { valid: false, error: 'BANK_LINE_DIRECTION_DOES_NOT_MATCH_JOURNAL' };
  }

  const previouslyMatchedCents = toCents(Number(input.previouslyMatchedAmountUsd || 0));
  if (previouslyMatchedCents === null || previouslyMatchedCents < 0) {
    return { valid: false, error: 'PREVIOUS_BANK_MATCH_TOTAL_INVALID' };
  }
  const matchedAmountAfterCents = sumCents(previouslyMatchedCents, amountCents);
  if (matchedAmountAfterCents > journalCashAmountCents) {
    return { valid: false, error: 'BANK_MATCH_EXCEEDS_JOURNAL_AMOUNT' };
  }

  return {
    valid: true,
    journalCashAmountUsd: centsToUsd(journalCashAmountCents),
    matchedAmountAfterUsd: centsToUsd(matchedAmountAfterCents),
  };
}
