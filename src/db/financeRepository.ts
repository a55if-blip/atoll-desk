import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { getMaldivesTodayIsoDate, getMaldivesTimestamp } from '../utils/businessDate';
import { centsToUsd, roundUsd, toCents } from '../utils/money.ts';
import { validateBankFeedJournalMatch } from '../server/bankReconciliation.ts';
import { db, withTransientDbRetry } from './index.ts';
import {
  auditEvents,
  bankFeedLines,
  bookingFinanceLinks,
  journalEntries,
  journalLines,
  ledgerAccounts,
  refundCases,
  treasuryAccounts,
  tenantBookingAttributions,
} from './schema.ts';
import type {
  AuditEvent,
  BankFeedLine,
  BookingFinanceLink,
  JournalEntry,
  JournalLine,
  LedgerAccount,
  RefundCase,
  TreasuryAccount,
} from '../types/atoll.ts';


function round2(n: number): number {
  return roundUsd(n);
}

function nowStamp(): string {
  return getMaldivesTimestamp();
}

function formatUsd(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export function validateBalancedJournalLines(lines: JournalLine[]): {
  valid: boolean;
  totalDebits: number;
  totalCredits: number;
  error?: string;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      totalDebits: 0,
      totalCredits: 0,
      error: 'A double-entry journal requires at least two lines.',
    };
  }
  let debitCents = 0;
  let creditCents = 0;
  for (const line of lines) {
    const debit = toCents(Number(line.debitUsd ?? 0));
    const credit = toCents(Number(line.creditUsd ?? 0));
    if (debit === null || credit === null || debit < 0 || credit < 0) {
      return {
        valid: false,
        totalDebits: centsToUsd(debitCents),
        totalCredits: centsToUsd(creditCents),
        error: 'Journal line amounts must be valid non-negative USD cents.',
      };
    }
    if (debit === 0 && credit === 0) {
      return {
        valid: false,
        totalDebits: centsToUsd(debitCents),
        totalCredits: centsToUsd(creditCents),
        error: 'Each journal line must carry a non-zero debit or credit.',
      };
    }
    if (debit > 0 && credit > 0) {
      return {
        valid: false,
        totalDebits: centsToUsd(debitCents),
        totalCredits: centsToUsd(creditCents),
        error: 'A journal line cannot contain both a debit and a credit.',
      };
    }
    debitCents += debit;
    creditCents += credit;
    if (!Number.isSafeInteger(debitCents) || !Number.isSafeInteger(creditCents)) {
      return { valid: false, totalDebits: 0, totalCredits: 0, error: 'Journal totals exceed the supported USD range.' };
    }
  }
  const totalDebits = centsToUsd(debitCents);
  const totalCredits = centsToUsd(creditCents);
  if (debitCents <= 0 || creditCents <= 0) {
    return {
      valid: false,
      totalDebits,
      totalCredits,
      error: 'Journal totals must be strictly greater than zero.',
    };
  }
  if (debitCents !== creditCents) {
    return {
      valid: false,
      totalDebits,
      totalCredits,
      error: `Unbalanced journal blocked: Debits (${formatUsd(totalDebits)}) must equal Credits (${formatUsd(totalCredits)}).`,
    };
  }
  return { valid: true, totalDebits, totalCredits };
}

// Baseline double-entry seed data (pure TypeScript, zero asset imports)
const SEED_ACCOUNTS: LedgerAccount[] = [
  { code: '1010', name: 'Operating Bank Account (USD)', type: 'Asset', currency: 'USD' },
  { code: '1020', name: 'Operating Bank Account (EUR)', type: 'Asset', currency: 'EUR' },
  { code: '1030', name: 'Card Gateway Clearing Account', type: 'Asset', currency: 'USD' },
  { code: '1040', name: 'Controlled Digital Wallet Custody (USD/USDC)', type: 'Asset', currency: 'USD' },
  { code: '1050', name: 'Local Bank Account (MVR)', type: 'Asset', currency: 'MVR' },
  { code: '1200', name: 'Accounts Receivable — Guests & Agencies', type: 'Asset', currency: 'USD' },
  { code: '2010', name: 'Accounts Payable — Resort Suppliers', type: 'Liability', currency: 'USD' },
  { code: '2100', name: 'Refund Liability — Pending Settlement', type: 'Liability', currency: 'USD' },
  { code: '2200', name: 'TGST & Green Tax Remittance Payable', type: 'Liability', currency: 'USD' },
  { code: '3010', name: 'Owner Capital & Retained Earnings', type: 'Equity', currency: 'USD' },
  { code: '4010', name: 'Agency Commission Income', type: 'Revenue', currency: 'USD' },
  { code: '5010', name: 'Payment Gateway & FX Settlement Fees', type: 'Expense', currency: 'USD' },
];

const SEED_JOURNALS: JournalEntry[] = [
  {
    id: 'JRN-2026-001',
    date: '2026-11-20',
    reference: 'OPEN-CAP-01',
    memo: 'Opening treasury capitalization across operating bank and controlled wallet custody',
    postedBy: 'FIN-01 (General Ledger)',
    approvedBy: 'Mariyam Z. (Finance Controller)',
    lines: [
      { accountCode: '1010', description: 'USD Operating Bank opening balance', debitUsd: 145000, creditUsd: 0 },
      { accountCode: '1040', description: 'Controlled Wallet Custody allocation', debitUsd: 25000, creditUsd: 0 },
      { accountCode: '3010', description: 'Paid-in treasury capital', debitUsd: 0, creditUsd: 170000 },
    ],
  },
  {
    id: 'JRN-2026-002',
    date: '2026-11-28',
    reference: 'BK-2611-101-INV',
    memo: 'Booking BK-2611-101 (Milaidhoo Island) — Guest AR, Resort AP & Agency Commission',
    postedBy: 'FIN-02 / FIN-03',
    approvedBy: 'Hussain M. (Commercial Lead)',
    bookingRef: 'BK-2611-101',
    lines: [
      { accountCode: '1200', description: 'Guest Receivable — Tariq Al-Mansoor', debitUsd: 14563.96, creditUsd: 0 },
      { accountCode: '2010', description: 'Supplier Payable — Milaidhoo Direct', debitUsd: 0, creditUsd: 13273.96 },
      { accountCode: '4010', description: 'Agency Commission (15% base room)', debitUsd: 0, creditUsd: 1290.0 },
    ],
  },
  {
    id: 'JRN-2026-003',
    date: '2026-11-28',
    reference: 'BK-2611-101-PMT',
    memo: 'Guest full wire settlement received for BK-2611-101',
    postedBy: 'FIN-05 (Payment Allocation)',
    approvedBy: 'Mariyam Z. (Finance Controller)',
    bookingRef: 'BK-2611-101',
    lines: [
      { accountCode: '1010', description: 'SWIFT wire received into USD Operating Bank', debitUsd: 14563.96, creditUsd: 0 },
      { accountCode: '1200', description: 'Clear Guest Receivable BK-2611-101', debitUsd: 0, creditUsd: 14563.96 },
    ],
  },
  {
    id: 'JRN-2026-004',
    date: '2026-11-29',
    reference: 'BK-2611-102-INV',
    memo: 'Booking BK-2611-102 (Dhigurah Coral House) — Guest AR, Supplier AP & Commission',
    postedBy: 'FIN-02 / FIN-03',
    approvedBy: 'Hussain M. (Commercial Lead)',
    bookingRef: 'BK-2611-102',
    lines: [
      { accountCode: '1200', description: 'Guest Receivable — Kenji Takahashi', debitUsd: 3328.97, creditUsd: 0 },
      { accountCode: '2010', description: 'Supplier Payable — South Ari Collective', debitUsd: 0, creditUsd: 3064.37 },
      { accountCode: '4010', description: 'Agency Commission (18% base room)', debitUsd: 0, creditUsd: 264.6 },
    ],
  },
  {
    id: 'JRN-2026-005',
    date: '2026-11-29',
    reference: 'BK-2611-102-DEP',
    memo: 'Guest 50% card deposit captured via Card Gateway for BK-2611-102',
    postedBy: 'FIN-09 (Card Reconciliation)',
    approvedBy: 'Mariyam Z. (Finance Controller)',
    bookingRef: 'BK-2611-102',
    lines: [
      { accountCode: '1030', description: 'Card gateway clearing receipt', debitUsd: 1664.49, creditUsd: 0 },
      { accountCode: '1200', description: 'Apply 50% deposit to Guest AR BK-2611-102', debitUsd: 0, creditUsd: 1664.49 },
    ],
  },
  {
    id: 'JRN-2026-006',
    date: '2026-11-29',
    reference: 'WLT-SETTLE-01',
    memo: 'Regulated USDC wallet counterparty funding trace from Operating Bank',
    postedBy: 'FIN-12 (Wallet Monitor)',
    approvedBy: 'Mariyam Z. (Finance Controller)',
    lines: [
      { accountCode: '1040', description: 'Regulated custody wallet inflow (USDC 1:1)', debitUsd: 5000.0, creditUsd: 0 },
      { accountCode: '1010', description: 'USD Operating Bank counterpart outflow', debitUsd: 0, creditUsd: 5000.0 },
    ],
  },
];

const SEED_BOOKING_LINKS: BookingFinanceLink[] = [
  {
    bookingRef: 'BK-2611-101',
    enquiryId: 'ENQ-2611-085',
    guestName: 'Tariq Al-Mansoor',
    propertyId: 'prop-milaidhoo',
    propertyName: 'Milaidhoo Island Maldives',
    supplierName: 'Milaidhoo Direct Contracting',
    checkIn: '2026-12-10',
    nights: 4,
    guestInvoiceUsd: 14563.96,
    guestPaidUsd: 14563.96,
    arStatus: 'Paid',
    supplierPayableUsd: 13273.96,
    supplierPaidUsd: 0,
    apStatus: 'Pending Human Approval',
    commissionUsd: 1290.0,
    dueDate: '2026-12-03',
  },
  {
    bookingRef: 'BK-2611-102',
    enquiryId: 'ENQ-2611-087',
    guestName: 'Kenji Takahashi',
    propertyId: 'prop-dhigurah',
    propertyName: 'Dhigurah Coral House',
    supplierName: 'South Ari Local Island Collective',
    checkIn: '2026-12-11',
    nights: 6,
    guestInvoiceUsd: 3328.97,
    guestPaidUsd: 1664.49,
    arStatus: 'Deposit Received',
    supplierPayableUsd: 3064.37,
    supplierPaidUsd: 0,
    apStatus: 'Scheduled',
    commissionUsd: 264.6,
    dueDate: '2026-12-05',
  },
];

const SEED_REFUNDS: RefundCase[] = [
  {
    id: 'RFD-2026-019',
    bookingRef: 'BK-2610-094',
    guestName: 'Marcus Weber',
    propertyName: 'Baros Maldives',
    originalPaymentUsd: 6420.0,
    refundableAmountUsd: 5778.0,
    commissionAdjustmentUsd: 492.0,
    cancellationTerm: 'Cancelled 24 days prior — 10% supplier retention fee per contract',
    supplierRefundConfirmed: true,
    humanApproved: false,
    executed: false,
    reconciled: false,
    idempotencyKey: 'idem_rfd_bk2610094_v1',
    channel: 'Original Card Gateway',
    currentStep: 6,
  },
  {
    id: 'RFD-2026-014',
    bookingRef: 'BK-2610-081',
    guestName: 'Sofia Rossi',
    propertyName: 'Soneva Fushi',
    originalPaymentUsd: 9800.0,
    refundableAmountUsd: 9800.0,
    commissionAdjustmentUsd: 880.0,
    cancellationTerm: 'Free cancellation window (>30 days prior to arrival)',
    supplierRefundConfirmed: true,
    humanApproved: true,
    approvedBy: 'Mariyam Z. (Finance Controller)',
    executed: true,
    executedAt: '2026-11-22 15:42',
    reconciled: true,
    idempotencyKey: 'idem_rfd_bk2610081_v1',
    channel: 'SWIFT Bank Wire',
    currentStep: 10,
  },
];

const SEED_TREASURY_ACCOUNTS: TreasuryAccount[] = [
  {
    id: 'tr-bml-usd',
    label: 'Operating Treasury (USD)',
    channel: 'Bank Account',
    institution: 'Bank of Maldives Corporate',
    currency: 'USD',
    ledgerAccountCode: '1010',
    nativeBalance: 154563.96,
    fxRateToUsd: 1.0,
    custodyControl: 'Dual-signature corporate banking token',
    humanSignoffRequired: true,
  },
  {
    id: 'tr-hsbc-eur',
    label: 'European Agency Clearing (EUR)',
    channel: 'Bank Account',
    institution: 'HSBC Continental Europe',
    currency: 'EUR',
    ledgerAccountCode: '1020',
    nativeBalance: 28400.0,
    fxRateToUsd: 1.08,
    custodyControl: 'Dual-signature SEPA/SWIFT approval',
    humanSignoffRequired: true,
  },
  {
    id: 'tr-bml-mvr',
    label: 'Local Tax & Operations (MVR)',
    channel: 'Bank Account',
    institution: 'Bank of Maldives Corporate',
    currency: 'MVR',
    ledgerAccountCode: '1050',
    nativeBalance: 385500.0,
    fxRateToUsd: 0.06485,
    custodyControl: 'MIRA tax remittance dual approval',
    humanSignoffRequired: true,
  },
  {
    id: 'tr-card-gw',
    label: 'Card Acquiring Settlement',
    channel: 'Card Gateway',
    institution: 'Cybersource / BML Merchant Gateway',
    currency: 'USD',
    ledgerAccountCode: '1030',
    nativeBalance: 1664.49,
    fxRateToUsd: 1.0,
    custodyControl: '3DS2 verified capture; human refund release',
    humanSignoffRequired: true,
  },
  {
    id: 'tr-wallet-usdc',
    label: 'Controlled Settlement Wallet',
    channel: 'Digital Wallet',
    institution: 'Regulated Qualified Custodian (Multi-Sig)',
    currency: 'USDC',
    ledgerAccountCode: '1040',
    nativeBalance: 30000.0,
    fxRateToUsd: 1.0,
    custodyControl: '2-of-3 human hardware MPC keys; zero AI key access',
    humanSignoffRequired: true,
  },
];

const SEED_BANK_FEED: BankFeedLine[] = [
  {
    id: 'BF-2611-01',
    date: '2026-11-28',
    accountId: 'tr-bml-usd',
    counterparty: 'Tariq Al-Mansoor (SWIFT MT103)',
    reference: 'BK-2611-101-PMT',
    amountUsd: 14563.96,
    direction: 'Inflow',
    matchedJournalId: 'JRN-2026-003',
    status: 'Reconciled',
  },
  {
    id: 'BF-2611-02',
    date: '2026-11-29',
    accountId: 'tr-wallet-usdc',
    counterparty: 'Custody Treasury Transfer',
    reference: 'WLT-SETTLE-01',
    amountUsd: 5000.0,
    direction: 'Inflow',
    matchedJournalId: 'JRN-2026-006',
    status: 'Reconciled',
  },
  {
    id: 'BF-2611-03',
    date: '2026-11-29',
    accountId: 'tr-card-gw',
    counterparty: 'Kenji Takahashi (Visa 3DS2 Deposit)',
    reference: 'BK-2611-102-DEP',
    amountUsd: 1664.49,
    direction: 'Inflow',
    matchedJournalId: null,
    status: 'Unmatched',
  },
];

const SEED_AUDIT_EVENTS: AuditEvent[] = [
  {
    id: 'AUD-901',
    timestamp: '2026-11-29 09:00',
    actor: 'Hussain M. (Commercial Lead)',
    domain: 'Sales',
    action: 'Approved Quotation ENQ-2611-087',
    detail: 'Verified contact, MV-TAX-2025-V1 rate RT-2026-006, and Available window; converted to BK-2611-102.',
  },
  {
    id: 'AUD-902',
    timestamp: '2026-11-29 08:45',
    actor: 'FIN-12 (Wallet Monitor)',
    domain: 'Treasury',
    action: 'Recorded Counterpart Wallet Trace',
    detail: 'Posted balanced JRN-2026-006 ($5,000.00) with Mariyam Z. sign-off.',
  },
  {
    id: 'AUD-903',
    timestamp: '2026-11-29 02:05',
    actor: 'JEV-SECURITY',
    domain: 'Rates',
    action: 'Blocked Source-Tier Overwrite',
    detail: 'Rejected public_bar attempt to overwrite supplier_contract RT-2026-001 on Baros Maldives.',
  },
  {
    id: 'AUD-904',
    timestamp: '2026-11-28 16:05',
    actor: 'Mariyam Z. (Finance Controller)',
    domain: 'Accounting',
    action: 'Reconciled SWIFT Wire BK-2611-101',
    detail: 'Matched BF-2611-01 ($14,563.96) to JRN-2026-003 with $0.00 variance.',
  },
];

let seedPromise: Promise<void> | null = null;

export async function ensureFinanceSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const existingAccounts = await withTransientDbRetry(() =>
        db.select().from(ledgerAccounts).limit(1)
      );
      if (existingAccounts.length > 0) return;

      await withTransientDbRetry(() =>
        db.transaction(async (tx) => {
        for (const acc of SEED_ACCOUNTS) {
          await tx
            .insert(ledgerAccounts)
            .values({
              code: acc.code,
              name: acc.name,
              type: acc.type,
              currency: acc.currency,
            })
            .onConflictDoNothing();
        }

        for (const tr of SEED_TREASURY_ACCOUNTS) {
          await tx
            .insert(treasuryAccounts)
            .values({
              id: tr.id,
              label: tr.label,
              channel: tr.channel,
              institution: tr.institution,
              currency: tr.currency,
              ledgerAccountCode: tr.ledgerAccountCode || null,
              nativeBalance: tr.nativeBalance,
              fxRateToUsd: tr.fxRateToUsd,
              custodyControl: tr.custodyControl,
              humanSignoffRequired: tr.humanSignoffRequired,
            })
            .onConflictDoNothing();
        }

        for (const j of SEED_JOURNALS) {
          const inserted = await tx
            .insert(journalEntries)
            .values({
              id: j.id,
              entryDate: j.date,
              reference: j.reference,
              memo: j.memo,
              postedBy: j.postedBy,
              approvedBy: j.approvedBy,
              bookingRef: j.bookingRef ?? null,
              isReversal: Boolean(j.isReversal),
              reversesEntryId: j.reversesEntryId ?? null,
              reversedByEntryId: j.reversedByEntryId ?? null,
            })
            .onConflictDoNothing()
            .returning({ id: journalEntries.id });

          if (inserted.length > 0) {
            for (const line of j.lines) {
              await tx.insert(journalLines).values({
                journalId: j.id,
                accountCode: line.accountCode,
                description: line.description,
                debitUsd: line.debitUsd,
                creditUsd: line.creditUsd,
              });
            }
          }
        }

        for (const b of SEED_BOOKING_LINKS) {
          await tx
            .insert(bookingFinanceLinks)
            .values({
              bookingRef: b.bookingRef,
              enquiryId: b.enquiryId,
              guestName: b.guestName,
              propertyId: b.propertyId,
              propertyName: b.propertyName,
              supplierName: b.supplierName,
              checkIn: b.checkIn,
              nights: b.nights,
              guestInvoiceUsd: b.guestInvoiceUsd,
              guestPaidUsd: b.guestPaidUsd,
              arStatus: b.arStatus,
              supplierPayableUsd: b.supplierPayableUsd,
              supplierPaidUsd: b.supplierPaidUsd,
              apStatus: b.apStatus,
              commissionUsd: b.commissionUsd,
              dueDate: b.dueDate,
            })
            .onConflictDoNothing();
        }

        for (const rf of SEED_REFUNDS) {
          await tx
            .insert(refundCases)
            .values({
              id: rf.id,
              bookingRef: rf.bookingRef,
              guestName: rf.guestName,
              propertyName: rf.propertyName,
              originalPaymentUsd: rf.originalPaymentUsd,
              refundableAmountUsd: rf.refundableAmountUsd,
              commissionAdjustmentUsd: rf.commissionAdjustmentUsd,
              cancellationTerm: rf.cancellationTerm,
              supplierRefundConfirmed: rf.supplierRefundConfirmed,
              humanApproved: rf.humanApproved,
              approvedBy: rf.approvedBy ?? null,
              executed: rf.executed,
              executedAt: rf.executedAt ?? null,
              reconciled: rf.reconciled,
              idempotencyKey: rf.idempotencyKey,
              channel: rf.channel,
              currentStep: rf.currentStep,
            })
            .onConflictDoNothing();
        }

        for (const bf of SEED_BANK_FEED) {
          await tx
            .insert(bankFeedLines)
            .values({
              id: bf.id,
              lineDate: bf.date,
              accountId: bf.accountId,
              counterparty: bf.counterparty,
              reference: bf.reference,
              amountUsd: bf.amountUsd,
              direction: bf.direction,
              matchedJournalId: bf.matchedJournalId,
              status: bf.status,
            })
            .onConflictDoNothing();
        }

        for (const ev of SEED_AUDIT_EVENTS) {
          await tx
            .insert(auditEvents)
            .values({
              id: ev.id,
              eventTimestamp: ev.timestamp,
              actor: ev.actor,
              domain: ev.domain,
              action: ev.action,
              detail: ev.detail,
            })
            .onConflictDoNothing();
        }
      })
      );
    })().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}

async function nextJournalId(tx: any): Promise<string> {
  const rows = await tx.select({ id: journalEntries.id }).from(journalEntries);
  let maxNum = 0;
  for (const r of rows) {
    const match = String(r.id).match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  }
  return `JRN-2026-${String(maxNum + 1).padStart(3, '0')}`;
}

async function nextAuditId(tx: any): Promise<string> {
  const rows = await tx.select({ id: auditEvents.id }).from(auditEvents);
  let maxNum = 904;
  for (const r of rows) {
    const match = String(r.id).match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  }
  return `AUD-${maxNum + 1}`;
}

async function nextBookingRef(tx: any): Promise<string> {
  const rows = await tx.select({ bookingRef: bookingFinanceLinks.bookingRef }).from(bookingFinanceLinks);
  let maxNum = 102;
  for (const r of rows) {
    const match = String(r.bookingRef).match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  }
  return `BK-2611-${maxNum + 1}`;
}

export async function getFinanceState(): Promise<{
  accounts: LedgerAccount[];
  journals: JournalEntry[];
  bookingLinks: BookingFinanceLink[];
  refunds: RefundCase[];
  treasuryAccounts: TreasuryAccount[];
  bankFeed: BankFeedLine[];
  auditEvents: AuditEvent[];
}> {
  await ensureFinanceSeeded();

  const [acctRows, jrnRows, lineRows, linkRows, refundRows, treasuryRows, feedRows, auditRows] =
    await withTransientDbRetry(() =>
      Promise.all([
        db.select().from(ledgerAccounts).orderBy(asc(ledgerAccounts.code)),
        db.select().from(journalEntries).orderBy(desc(journalEntries.createdAt), desc(journalEntries.id)),
        db.select().from(journalLines).orderBy(asc(journalLines.id)),
        db.select().from(bookingFinanceLinks).orderBy(desc(bookingFinanceLinks.createdAt)),
        db.select().from(refundCases).orderBy(desc(refundCases.id)),
        db.select().from(treasuryAccounts).orderBy(asc(treasuryAccounts.id)),
        db.select().from(bankFeedLines).orderBy(desc(bankFeedLines.id)),
        db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt), desc(auditEvents.id)),
      ])
    );

  const linesByJournal = new Map<string, JournalLine[]>();
  for (const l of lineRows) {
    const arr = linesByJournal.get(l.journalId) || [];
    arr.push({
      accountCode: l.accountCode,
      description: l.description,
      debitUsd: Number(l.debitUsd),
      creditUsd: Number(l.creditUsd),
    });
    linesByJournal.set(l.journalId, arr);
  }

  return {
    accounts: acctRows.map((a) => ({
      code: a.code,
      name: a.name,
      type: a.type as LedgerAccount['type'],
      currency: a.currency as LedgerAccount['currency'],
    })),
    journals: jrnRows.map((j) => ({
      id: j.id,
      date: j.entryDate,
      reference: j.reference,
      memo: j.memo,
      postedBy: j.postedBy,
      approvedBy: j.approvedBy,
      bookingRef: j.bookingRef ?? undefined,
      isReversal: j.isReversal,
      reversesEntryId: j.reversesEntryId ?? undefined,
      reversedByEntryId: j.reversedByEntryId ?? undefined,
      lines: linesByJournal.get(j.id) || [],
    })),
    bookingLinks: linkRows.map((b) => ({
      bookingRef: b.bookingRef,
      enquiryId: b.enquiryId,
      guestName: b.guestName,
      propertyId: b.propertyId,
      propertyName: b.propertyName,
      supplierName: b.supplierName,
      checkIn: b.checkIn,
      nights: b.nights,
      guestInvoiceUsd: Number(b.guestInvoiceUsd),
      guestPaidUsd: Number(b.guestPaidUsd),
      arStatus: b.arStatus as BookingFinanceLink['arStatus'],
      supplierPayableUsd: Number(b.supplierPayableUsd),
      supplierPaidUsd: Number(b.supplierPaidUsd),
      apStatus: b.apStatus as BookingFinanceLink['apStatus'],
      commissionUsd: Number(b.commissionUsd),
      dueDate: b.dueDate,
    })),
    refunds: refundRows.map((r) => ({
      id: r.id,
      bookingRef: r.bookingRef,
      guestName: r.guestName,
      propertyName: r.propertyName,
      originalPaymentUsd: Number(r.originalPaymentUsd),
      refundableAmountUsd: Number(r.refundableAmountUsd),
      commissionAdjustmentUsd: Number(r.commissionAdjustmentUsd),
      cancellationTerm: r.cancellationTerm,
      supplierRefundConfirmed: r.supplierRefundConfirmed,
      humanApproved: r.humanApproved,
      approvedBy: r.approvedBy ?? undefined,
      executed: r.executed,
      executedAt: r.executedAt ?? undefined,
      reconciled: r.reconciled,
      idempotencyKey: r.idempotencyKey,
      channel: r.channel as RefundCase['channel'],
      currentStep: r.currentStep,
    })),
    treasuryAccounts: treasuryRows.map((t) => ({
      id: t.id,
      label: t.label,
      channel: t.channel as TreasuryAccount['channel'],
      institution: t.institution,
      currency: t.currency as TreasuryAccount['currency'],
      ledgerAccountCode: t.ledgerAccountCode || undefined,
      nativeBalance: Number(t.nativeBalance),
      fxRateToUsd: Number(t.fxRateToUsd),
      custodyControl: t.custodyControl,
      humanSignoffRequired: t.humanSignoffRequired,
    })),
    bankFeed: feedRows.map((bf) => ({
      id: bf.id,
      date: bf.lineDate,
      accountId: bf.accountId,
      counterparty: bf.counterparty,
      reference: bf.reference,
      amountUsd: Number(bf.amountUsd),
      direction: bf.direction as BankFeedLine['direction'],
      matchedJournalId: bf.matchedJournalId,
      status: bf.status as BankFeedLine['status'],
    })),
    auditEvents: auditRows.map((ev) => ({
      id: ev.id,
      timestamp: ev.eventTimestamp,
      actor: ev.actor,
      domain: ev.domain as AuditEvent['domain'],
      action: ev.action,
      detail: ev.detail,
    })),
  };
}

export async function postJournalEntryTx(payload: {
  reference: string;
  memo: string;
  approvedBy: string;
  lines: JournalLine[];
  userId?: number | null;
}) {
  await ensureFinanceSeeded();
  const check = validateBalancedJournalLines(payload.lines);
  if (!check.valid) {
    throw new Error(check.error || 'Unbalanced journal entry.');
  }

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const id = await nextJournalId(tx);
    await tx.insert(journalEntries).values({
      id,
      entryDate: getMaldivesTodayIsoDate(),
      reference: payload.reference.trim().slice(0, 80),
      memo: payload.memo.trim().slice(0, 300),
      postedBy: 'FIN-01 (General Ledger)',
      approvedBy: payload.approvedBy.trim().slice(0, 120),
      isReversal: false,
      createdByUserId: payload.userId ?? null,
    });

    for (const line of payload.lines) {
      await tx.insert(journalLines).values({
        journalId: id,
        accountCode: line.accountCode,
        description: line.description.slice(0, 240),
        debitUsd: round2(Number(line.debitUsd || 0)),
        creditUsd: round2(Number(line.creditUsd || 0)),
      });
    }

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: payload.approvedBy.trim().slice(0, 120),
      domain: 'Accounting',
      action: `Posted Balanced Journal ${id}`,
      detail: `${payload.reference}: ${formatUsd(check.totalDebits)} DR / ${formatUsd(check.totalCredits)} CR.`,
    });

    return { journalId: id };
  })
  );
}

export async function reverseJournalEntryTx(payload: {
  entryId: string;
  approvedBy: string;
  userId?: number | null;
}) {
  await ensureFinanceSeeded();

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const targetRows = await tx
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, payload.entryId));
    const target = targetRows[0];
    if (!target) throw new Error('Journal entry not found.');
    if (target.reversedByEntryId) {
      throw new Error(`Journal ${target.id} was already reversed by ${target.reversedByEntryId}.`);
    }
    const reconciledBankLines = await tx.select({ id: bankFeedLines.id }).from(bankFeedLines).where(and(
      eq(bankFeedLines.matchedJournalId, target.id), eq(bankFeedLines.status, 'Reconciled'),
    ));
    if (reconciledBankLines.length) {
      throw new Error('Journal cannot be reversed while reconciled bank statement lines are linked. Use a reviewed correcting journal.');
    }
    if (target.bookingRef) {
      const verifiedAttributions = await tx.select({ id: tenantBookingAttributions.id })
        .from(tenantBookingAttributions).where(eq(tenantBookingAttributions.bookingRef, target.bookingRef)).limit(1);
      if (verifiedAttributions.length) {
        throw new Error('Journal cannot be reversed after a finance-verified partner booking attribution. Use a reviewed correcting journal.');
      }
    }

    const origLines = await tx
      .select()
      .from(journalLines)
      .where(eq(journalLines.journalId, target.id))
      .orderBy(asc(journalLines.id));

    const revId = await nextJournalId(tx);
    await tx.insert(journalEntries).values({
      id: revId,
      entryDate: getMaldivesTodayIsoDate(),
      reference: `REV-${target.reference}`,
      memo: `Formal reversal of ${target.id}: ${target.memo}`,
      postedBy: 'FIN-01 (Immutable Reversal Engine)',
      approvedBy: payload.approvedBy,
      bookingRef: target.bookingRef,
      isReversal: true,
      reversesEntryId: target.id,
      createdByUserId: payload.userId ?? null,
    });

    for (const l of origLines) {
      await tx.insert(journalLines).values({
        journalId: revId,
        accountCode: l.accountCode,
        description: `Reversal: ${l.description}`,
        debitUsd: Number(l.creditUsd),
        creditUsd: Number(l.debitUsd),
      });
    }

    await tx
      .update(journalEntries)
      .set({ reversedByEntryId: revId })
      .where(eq(journalEntries.id, target.id));

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Posted Formal Reversal ${revId} for ${target.id}`,
      detail: 'Immutable ledger preserved; reversal entry balanced and linked.',
    });

    return { reversalId: revId };
  })
  );
}

export async function createBookingFinanceTx(payload: {
  enquiryId: string;
  guestName: string;
  propertyId: string;
  propertyName: string;
  supplierName: string;
  checkIn: string;
  nights: number;
  guestInvoiceUsd: number;
  supplierPayableUsd: number;
  commissionUsd: number;
  defaultCommissionPct: number;
  approvedBy: string;
  userId?: number | null;
}) {
  await ensureFinanceSeeded();

  const lines: JournalLine[] = [
    {
      accountCode: '1200',
      description: `Guest Receivable — ${payload.guestName}`,
      debitUsd: round2(payload.guestInvoiceUsd),
      creditUsd: 0,
    },
    {
      accountCode: '2010',
      description: `Supplier Payable — ${payload.supplierName}`,
      debitUsd: 0,
      creditUsd: round2(payload.supplierPayableUsd),
    },
    {
      accountCode: '4010',
      description: `Agency Commission (${payload.defaultCommissionPct}% base room)`,
      debitUsd: 0,
      creditUsd: round2(payload.commissionUsd),
    },
  ];

  const check = validateBalancedJournalLines(lines);
  if (!check.valid) throw new Error(check.error || 'Booking journal unbalanced.');

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const bookingRef = await nextBookingRef(tx);
    const journalId = await nextJournalId(tx);

    await tx.insert(bookingFinanceLinks).values({
      bookingRef,
      enquiryId: payload.enquiryId,
      guestName: payload.guestName,
      propertyId: payload.propertyId,
      propertyName: payload.propertyName,
      supplierName: payload.supplierName,
      checkIn: payload.checkIn,
      nights: payload.nights,
      guestInvoiceUsd: round2(payload.guestInvoiceUsd),
      guestPaidUsd: 0,
      arStatus: 'Outstanding',
      supplierPayableUsd: round2(payload.supplierPayableUsd),
      supplierPaidUsd: 0,
      apStatus: 'Scheduled',
      commissionUsd: round2(payload.commissionUsd),
      dueDate: payload.checkIn,
    });

    await tx.insert(journalEntries).values({
      id: journalId,
      entryDate: getMaldivesTodayIsoDate(),
      reference: `${bookingRef}-INV`,
      memo: `Booking ${bookingRef} (${payload.propertyName}) — Guest AR, Resort AP & Commission`,
      postedBy: 'FIN-02 / FIN-03',
      approvedBy: payload.approvedBy,
      bookingRef,
      isReversal: false,
      createdByUserId: payload.userId ?? null,
    });

    for (const l of lines) {
      await tx.insert(journalLines).values({
        journalId,
        accountCode: l.accountCode,
        description: l.description,
        debitUsd: l.debitUsd,
        creditUsd: l.creditUsd,
      });
    }

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: 'FIN-01 / FIN-02',
      domain: 'Accounting',
      action: `Converted ${payload.enquiryId} to Booking ${bookingRef}`,
      detail: `Posted balanced ${journalId}: AR ${formatUsd(payload.guestInvoiceUsd)}, AP ${formatUsd(payload.supplierPayableUsd)}, Comm ${formatUsd(payload.commissionUsd)}.`,
    });

    return { bookingRef, journalId };
  })
  );
}

export async function recordGuestPaymentTx(payload: {
  bookingRef: string;
  approvedBy: string;
  userId?: number | null;
}) {
  await ensureFinanceSeeded();

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(bookingFinanceLinks)
      .where(eq(bookingFinanceLinks.bookingRef, payload.bookingRef));
    const link = rows[0];
    if (!link) throw new Error('Booking finance record not found.');

    const remaining = round2(Number(link.guestInvoiceUsd) - Number(link.guestPaidUsd));
    if (remaining <= 0) throw new Error('Guest receivable is already fully paid.');

    const journalId = await nextJournalId(tx);
    await tx.insert(journalEntries).values({
      id: journalId,
      entryDate: getMaldivesTodayIsoDate(),
      reference: `${payload.bookingRef}-AR-CLR`,
      memo: `Guest payment collected for ${payload.bookingRef} (${link.guestName})`,
      postedBy: 'FIN-05 (Payment Allocation)',
      approvedBy: payload.approvedBy,
      bookingRef: payload.bookingRef,
      isReversal: false,
      createdByUserId: payload.userId ?? null,
    });

    await tx.insert(journalLines).values([
      {
        journalId,
        accountCode: '1010',
        description: `USD Operating Bank receipt (${payload.bookingRef})`,
        debitUsd: remaining,
        creditUsd: 0,
      },
      {
        journalId,
        accountCode: '1200',
        description: `Clear Guest AR (${link.guestName})`,
        debitUsd: 0,
        creditUsd: remaining,
      },
    ]);

    await tx
      .update(bookingFinanceLinks)
      .set({
        guestPaidUsd: Number(link.guestInvoiceUsd),
        arStatus: 'Paid',
        updatedAt: new Date(),
      })
      .where(eq(bookingFinanceLinks.bookingRef, payload.bookingRef));

    const bankRows = await tx
      .select()
      .from(treasuryAccounts)
      .where(eq(treasuryAccounts.id, 'tr-bml-usd'));
    if (bankRows[0]) {
      await tx
        .update(treasuryAccounts)
        .set({
          nativeBalance: round2(Number(bankRows[0].nativeBalance) + remaining),
          updatedAt: new Date(),
        })
        .where(eq(treasuryAccounts.id, 'tr-bml-usd'));
    }

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Collected Guest AR for ${payload.bookingRef}`,
      detail: `Posted ${journalId} (${formatUsd(remaining)}) into Operating Bank USD.`,
    });

    return { journalId, amountUsd: remaining };
  })
  );
}

export async function settleSupplierPayableTx(payload: {
  bookingRef: string;
  approvedBy: string;
  userId?: number | null;
}) {
  await ensureFinanceSeeded();

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(bookingFinanceLinks)
      .where(eq(bookingFinanceLinks.bookingRef, payload.bookingRef));
    const link = rows[0];
    if (!link) throw new Error('Booking finance record not found.');

    const remaining = round2(Number(link.supplierPayableUsd) - Number(link.supplierPaidUsd));
    if (remaining <= 0) throw new Error('Supplier payable is already settled.');

    const journalId = await nextJournalId(tx);
    await tx.insert(journalEntries).values({
      id: journalId,
      entryDate: getMaldivesTodayIsoDate(),
      reference: `${payload.bookingRef}-AP-SET`,
      memo: `Human-approved resort settlement for ${payload.bookingRef} (${link.supplierName})`,
      postedBy: 'FIN-03 (Accounts Payable)',
      approvedBy: payload.approvedBy,
      bookingRef: payload.bookingRef,
      isReversal: false,
      createdByUserId: payload.userId ?? null,
    });

    await tx.insert(journalLines).values([
      {
        journalId,
        accountCode: '2010',
        description: `Settle Resort AP — ${link.supplierName}`,
        debitUsd: remaining,
        creditUsd: 0,
      },
      {
        journalId,
        accountCode: '1010',
        description: `USD Operating Bank outbound wire (${payload.bookingRef})`,
        debitUsd: 0,
        creditUsd: remaining,
      },
    ]);

    await tx
      .update(bookingFinanceLinks)
      .set({
        supplierPaidUsd: Number(link.supplierPayableUsd),
        apStatus: 'Settled',
        updatedAt: new Date(),
      })
      .where(eq(bookingFinanceLinks.bookingRef, payload.bookingRef));

    const bankRows = await tx
      .select()
      .from(treasuryAccounts)
      .where(eq(treasuryAccounts.id, 'tr-bml-usd'));
    if (bankRows[0]) {
      await tx
        .update(treasuryAccounts)
        .set({
          nativeBalance: round2(Number(bankRows[0].nativeBalance) - remaining),
          updatedAt: new Date(),
        })
        .where(eq(treasuryAccounts.id, 'tr-bml-usd'));
    }

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Treasury',
      action: `Approved & Settled Resort Payable ${payload.bookingRef}`,
      detail: `Executed authorized wire ${formatUsd(remaining)} to ${link.supplierName} (${journalId}).`,
    });

    return { journalId, amountUsd: remaining };
  })
  );
}

export async function approveRefundCaseTx(payload: {
  refundId: string;
  approvedBy: string;
}) {
  await ensureFinanceSeeded();

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(refundCases)
      .where(eq(refundCases.id, payload.refundId));
    if (!rows[0]) throw new Error('Refund case not found.');

    await tx
      .update(refundCases)
      .set({
        humanApproved: true,
        approvedBy: payload.approvedBy,
        currentStep: Math.max(7, rows[0].currentStep),
        updatedAt: new Date(),
      })
      .where(eq(refundCases.id, payload.refundId));

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Approved Refund Case ${payload.refundId}`,
      detail: 'Step 7/10 authorized human financial sign-off recorded.',
    });

    return { refundId: payload.refundId };
  })
  );
}

export async function executeRefundCaseTx(payload: {
  refundId: string;
  approvedBy: string;
  userId?: number | null;
}): Promise<{ ok: boolean; message: string }> {
  await ensureFinanceSeeded();

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(refundCases)
      .where(eq(refundCases.id, payload.refundId));
    const rf = rows[0];
    if (!rf) return { ok: false, message: 'Refund case not found.' };

    if (!rf.humanApproved) {
      return {
        ok: false,
        message: 'Blocked: Authorized human finance approval is mandatory before refund execution.',
      };
    }

    if (rf.executed) {
      const audId = await nextAuditId(tx);
      await tx.insert(auditEvents).values({
        id: audId,
        eventTimestamp: nowStamp(),
        actor: 'FIN-07 / JEV-SECURITY',
        domain: 'Accounting',
        action: `Blocked Duplicate Refund Execution (${rf.id})`,
        detail: `Idempotency key ${rf.idempotencyKey} already settled at ${rf.executedAt}.`,
      });
      return {
        ok: false,
        message: `Idempotency guard active: ${rf.idempotencyKey} was already executed on ${rf.executedAt}. Duplicate payout prevented.`,
      };
    }

    const ts = nowStamp();
    const journalId = await nextJournalId(tx);
    const amount = round2(Number(rf.refundableAmountUsd));

    await tx.insert(journalEntries).values({
      id: journalId,
      entryDate: getMaldivesTodayIsoDate(),
      reference: `${rf.id}-EXEC`,
      memo: `Idempotent refund payout ${rf.id} (${rf.guestName}) via ${rf.channel}`,
      postedBy: 'FIN-07 (Refund Assessment)',
      approvedBy: rf.approvedBy || payload.approvedBy,
      bookingRef: rf.bookingRef,
      isReversal: false,
      createdByUserId: payload.userId ?? null,
    });

    await tx.insert(journalLines).values([
      {
        journalId,
        accountCode: '2100',
        description: `Clear Refund Liability (${rf.idempotencyKey})`,
        debitUsd: amount,
        creditUsd: 0,
      },
      {
        journalId,
        accountCode: '1010',
        description: `Refund disbursement via ${rf.channel}`,
        debitUsd: 0,
        creditUsd: amount,
      },
    ]);

    await tx
      .update(refundCases)
      .set({
        executed: true,
        executedAt: ts,
        reconciled: true,
        currentStep: 10,
        updatedAt: new Date(),
      })
      .where(eq(refundCases.id, rf.id));

    const bankRows = await tx
      .select()
      .from(treasuryAccounts)
      .where(eq(treasuryAccounts.id, 'tr-bml-usd'));
    if (bankRows[0]) {
      await tx
        .update(treasuryAccounts)
        .set({
          nativeBalance: round2(Number(bankRows[0].nativeBalance) - amount),
          updatedAt: new Date(),
        })
        .where(eq(treasuryAccounts.id, 'tr-bml-usd'));
    }

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: ts,
      actor: rf.approvedBy || payload.approvedBy,
      domain: 'Treasury',
      action: `Executed Idempotent Refund ${rf.id}`,
      detail: `Settled ${formatUsd(amount)} under ${rf.idempotencyKey} (${journalId}).`,
    });

    return {
      ok: true,
      message: `Refund ${rf.id} executed and reconciled (${formatUsd(amount)}) under key ${rf.idempotencyKey}.`,
    };
  })
  );
}

export async function reconcileBankFeedLineTx(payload: {
  feedId: string;
  journalId: string;
  actor: string;
}) {
  await ensureFinanceSeeded();

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const [feed] = await tx.select().from(bankFeedLines)
        .where(eq(bankFeedLines.id, payload.feedId)).for('update');
      if (!feed) throw new Error('Bank statement line not found.');

      const [journal] = await tx.select().from(journalEntries)
        .where(eq(journalEntries.id, payload.journalId)).for('update');
      if (!journal) throw new Error('Matched journal entry not found.');

      const [treasury] = await tx.select({
        ledgerAccountCode: treasuryAccounts.ledgerAccountCode,
        ledgerAccountType: ledgerAccounts.type,
      }).from(treasuryAccounts)
        .leftJoin(ledgerAccounts, eq(treasuryAccounts.ledgerAccountCode, ledgerAccounts.code))
        .where(eq(treasuryAccounts.id, feed.accountId)).limit(1);

      const lines = await tx.select({ accountCode: journalLines.accountCode,
        debitUsd: journalLines.debitUsd, creditUsd: journalLines.creditUsd })
        .from(journalLines).where(eq(journalLines.journalId, journal.id));
      const previousMatches = await tx.select({
        amountUsd: bankFeedLines.amountUsd, accountId: bankFeedLines.accountId, direction: bankFeedLines.direction,
      }).from(bankFeedLines).where(and(
        eq(bankFeedLines.matchedJournalId, journal.id), eq(bankFeedLines.status, 'Reconciled'),
      )).for('update');
      if (previousMatches.some((line) => line.accountId !== feed.accountId || line.direction !== feed.direction)) {
        throw new Error('BANK_MATCH_ACCOUNT_OR_DIRECTION_MISMATCH');
      }
      const previouslyMatchedAmountUsd = previousMatches.reduce((sum, line) => sum + Number(line.amountUsd), 0);
      const validation = validateBankFeedJournalMatch({
        feed, treasuryAccount: treasury || {}, journal,
        journalLines: lines.map((line) => ({ accountCode: line.accountCode, debitUsd: Number(line.debitUsd), creditUsd: Number(line.creditUsd) })),
        previouslyMatchedAmountUsd,
      });
      if (!validation.valid) throw new Error(validation.error || 'BANK_RECONCILIATION_VALIDATION_FAILED');

      const [updated] = await tx.update(bankFeedLines).set({
        status: 'Reconciled', matchedJournalId: payload.journalId, updatedAt: new Date(),
      }).where(and(eq(bankFeedLines.id, payload.feedId), eq(bankFeedLines.status, 'Unmatched'), isNull(bankFeedLines.matchedJournalId)))
        .returning({ id: bankFeedLines.id });
      if (!updated) throw new Error('BANK_LINE_ALREADY_RECONCILED');

      const audId = await nextAuditId(tx);
      await tx.insert(auditEvents).values({
        id: audId, eventTimestamp: nowStamp(), actor: payload.actor,
        domain: 'Treasury', action: `Reconciled Statement Line ${payload.feedId}`,
        detail: `Matched ${formatUsd(Number(feed.amountUsd))} against journal ${payload.journalId}; cumulative matched ${formatUsd(validation.matchedAmountAfterUsd || 0)} / ${formatUsd(validation.journalCashAmountUsd || 0)}.`,
      });
      return { feedId: payload.feedId, journalId: payload.journalId,
        matchedAmountUsd: validation.matchedAmountAfterUsd, journalCashAmountUsd: validation.journalCashAmountUsd };
    })
  );
}

type AuditTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function insertAuditEventRow(
  payload: {
    actor: string;
    domain: AuditEvent['domain'];
    action: string;
    detail: string;
  },
  tx?: AuditTx
) {
  const write = async (activeTx: AuditTx) => {
    const id = await nextAuditId(activeTx);
    const ts = nowStamp();
    await activeTx.insert(auditEvents).values({
      id,
      eventTimestamp: ts,
      actor: payload.actor.slice(0, 120),
      domain: payload.domain,
      action: payload.action.slice(0, 180),
      detail: payload.detail.slice(0, 500),
    });
    return { id, timestamp: ts };
  };

  // Callers inside an existing transaction pass it explicitly so the audit row
  // commits atomically with the business change. Never nest a new transaction.
  if (tx) return await write(tx);

  await ensureFinanceSeeded();
  return await withTransientDbRetry(() => db.transaction(write));
}
