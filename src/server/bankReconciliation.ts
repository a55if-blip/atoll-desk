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
  const amount = Number(feed.amountUsd);
  if (feed.status !== 'Unmatched' || feed.matchedJournalId) return { valid: false, error: 'BANK_LINE_ALREADY_RECONCILED' };
  if (!Number.isFinite(amount) || amount <= 0 || !['Inflow', 'Outflow'].includes(feed.direction)) {
    return { valid: false, error: 'BANK_LINE_AMOUNT_OR_DIRECTION_INVALID' };
  }
  if (!treasuryAccount.ledgerAccountCode || treasuryAccount.ledgerAccountType !== 'Asset') {
    return { valid: false, error: 'BANK_ACCOUNT_LEDGER_MAPPING_REQUIRED' };
  }
  if (journal.isReversal || journal.reversedByEntryId) return { valid: false, error: 'JOURNAL_REVERSED' };
  if (journalLines.length < 2) return { valid: false, error: 'JOURNAL_LINES_MISSING' };

  let debits = 0;
  let credits = 0;
  for (const line of journalLines) {
    const debit = Number(line.debitUsd);
    const credit = Number(line.creditUsd);
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0 || (debit > 0 && credit > 0)) {
      return { valid: false, error: 'JOURNAL_LINE_INVALID' };
    }
    debits += debit;
    credits += credit;
  }
  if (Math.abs(debits - credits) > 0.005) return { valid: false, error: 'JOURNAL_NOT_BALANCED' };

  const cashLines = journalLines.filter((line) => line.accountCode === treasuryAccount.ledgerAccountCode);
  const cashDebits = cashLines.reduce((sum, line) => sum + Number(line.debitUsd), 0);
  const cashCredits = cashLines.reduce((sum, line) => sum + Number(line.creditUsd), 0);
  const journalCashAmountUsd = feed.direction === 'Inflow' ? cashDebits : cashCredits;
  const oppositeSide = feed.direction === 'Inflow' ? cashCredits : cashDebits;
  if (journalCashAmountUsd <= 0 || oppositeSide > 0.005) return { valid: false, error: 'BANK_LINE_DIRECTION_DOES_NOT_MATCH_JOURNAL' };

  const previouslyMatched = Number(input.previouslyMatchedAmountUsd || 0);
  if (!Number.isFinite(previouslyMatched) || previouslyMatched < 0) return { valid: false, error: 'PREVIOUS_BANK_MATCH_TOTAL_INVALID' };
  const matchedAmountAfterUsd = Math.round((previouslyMatched + amount) * 100) / 100;
  if (matchedAmountAfterUsd > journalCashAmountUsd + 0.005) return { valid: false, error: 'BANK_MATCH_EXCEEDS_JOURNAL_AMOUNT' };

  return { valid: true, journalCashAmountUsd, matchedAmountAfterUsd };
}
