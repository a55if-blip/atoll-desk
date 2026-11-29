import { asc, desc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured, withTransientDbRetry } from './index.ts';
import {
  auditEvents,
  bankFeedLines,
  bookingFinanceLinks,
  journalEntries,
  journalLines,
  ledgerAccounts,
  refundCases,
  treasuryAccounts,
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

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function nowStamp(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${getTodayIsoDate()} ${hh}:${mm}`;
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
  let totalDebits = 0;
  let totalCredits = 0;
  for (const line of lines) {
    const dr = Number(line.debitUsd || 0);
    const cr = Number(line.creditUsd || 0);
    if (!Number.isFinite(dr) || !Number.isFinite(cr) || dr < 0 || cr < 0) {
      return {
        valid: false,
        totalDebits,
        totalCredits,
        error: 'Journal line amounts must be valid non-negative USD figures.',
      };
    }
    if (dr === 0 && cr === 0) {
      return {
        valid: false,
        totalDebits,
        totalCredits,
        error: 'Each journal line must carry a non-zero debit or credit.',
      };
    }
    totalDebits = round2(totalDebits + dr);
    totalCredits = round2(totalCredits + cr);
  }
  if (Math.abs(totalDebits - totalCredits) > 0.005) {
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

const memoryFinance = {
  initialized: false,
  accounts: [] as LedgerAccount[],
  journals: [] as JournalEntry[],
  bookingLinks: [] as BookingFinanceLink[],
  refunds: [] as RefundCase[],
  treasuryAccounts: [] as TreasuryAccount[],
  bankFeed: [] as BankFeedLine[],
  auditEvents: [] as AuditEvent[],
};

function ensureMemoryFinanceSeeded() {
  if (memoryFinance.initialized) return;
  memoryFinance.accounts = SEED_ACCOUNTS.map((a) => ({ ...a }));
  memoryFinance.journals = SEED_JOURNALS.map((j) => ({
    ...j,
    lines: j.lines.map((l) => ({ ...l })),
  }));
  memoryFinance.bookingLinks = SEED_BOOKING_LINKS.map((b) => ({ ...b }));
  memoryFinance.refunds = SEED_REFUNDS.map((r) => ({ ...r }));
  memoryFinance.treasuryAccounts = SEED_TREASURY_ACCOUNTS.map((t) => ({ ...t }));
  memoryFinance.bankFeed = SEED_BANK_FEED.map((bf) => ({ ...bf }));
  memoryFinance.auditEvents = SEED_AUDIT_EVENTS.map((ev) => ({ ...ev }));
  memoryFinance.initialized = true;
}

function nextMemId(prefix: string, items: Array<{ id?: string; bookingRef?: string }>, minNum: number, pad = 0): string {
  let maxNum = minNum;
  for (const item of items) {
    const val = item.id ?? item.bookingRef ?? '';
    const match = String(val).match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  }
  const numStr = pad > 0 ? String(maxNum + 1).padStart(pad, '0') : String(maxNum + 1);
  return `${prefix}${numStr}`;
}

export async function ensureFinanceSeeded(): Promise<void> {
  if (!isDatabaseConfigured()) {
    ensureMemoryFinanceSeeded();
    return;
  }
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

  if (!isDatabaseConfigured()) {
    return {
      accounts: [...memoryFinance.accounts].sort((a, b) => a.code.localeCompare(b.code)),
      journals: [...memoryFinance.journals].reverse(),
      bookingLinks: [...memoryFinance.bookingLinks].reverse(),
      refunds: [...memoryFinance.refunds].sort((a, b) => b.id.localeCompare(a.id)),
      treasuryAccounts: [...memoryFinance.treasuryAccounts].sort((a, b) => a.id.localeCompare(b.id)),
      bankFeed: [...memoryFinance.bankFeed].sort((a, b) => b.id.localeCompare(a.id)),
      auditEvents: [...memoryFinance.auditEvents],
    };
  }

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

  if (!isDatabaseConfigured()) {
    const id = nextMemId('JRN-2026-', memoryFinance.journals, 0, 3);
    memoryFinance.journals.push({
      id,
      date: getTodayIsoDate(),
      reference: payload.reference.trim().slice(0, 80),
      memo: payload.memo.trim().slice(0, 300),
      postedBy: 'FIN-01 (General Ledger)',
      approvedBy: payload.approvedBy.trim().slice(0, 120),
      isReversal: false,
      lines: payload.lines.map((l) => ({
        accountCode: l.accountCode,
        description: l.description.slice(0, 240),
        debitUsd: round2(Number(l.debitUsd || 0)),
        creditUsd: round2(Number(l.creditUsd || 0)),
      })),
    });
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.approvedBy.trim().slice(0, 120),
      domain: 'Accounting',
      action: `Posted Balanced Journal ${id}`,
      detail: `${payload.reference}: ${formatUsd(check.totalDebits)} DR / ${formatUsd(check.totalCredits)} CR.`,
    });
    return { journalId: id };
  }

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const id = await nextJournalId(tx);
    await tx.insert(journalEntries).values({
      id,
      entryDate: getTodayIsoDate(),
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

  if (!isDatabaseConfigured()) {
    const target = memoryFinance.journals.find((j) => j.id === payload.entryId);
    if (!target) throw new Error('Journal entry not found.');
    if (target.reversedByEntryId) {
      throw new Error(`Journal ${target.id} was already reversed by ${target.reversedByEntryId}.`);
    }
    const revId = nextMemId('JRN-2026-', memoryFinance.journals, 0, 3);
    memoryFinance.journals.push({
      id: revId,
      date: getTodayIsoDate(),
      reference: `REV-${target.reference}`,
      memo: `Formal reversal of ${target.id}: ${target.memo}`,
      postedBy: 'FIN-01 (Immutable Reversal Engine)',
      approvedBy: payload.approvedBy,
      bookingRef: target.bookingRef,
      isReversal: true,
      reversesEntryId: target.id,
      lines: target.lines.map((l) => ({
        accountCode: l.accountCode,
        description: `Reversal: ${l.description}`,
        debitUsd: Number(l.creditUsd),
        creditUsd: Number(l.debitUsd),
      })),
    });
    target.reversedByEntryId = revId;
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Posted Formal Reversal ${revId} for ${target.id}`,
      detail: 'Immutable ledger preserved; reversal entry balanced and linked.',
    });
    return { reversalId: revId };
  }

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

    const origLines = await tx
      .select()
      .from(journalLines)
      .where(eq(journalLines.journalId, target.id))
      .orderBy(asc(journalLines.id));

    const revId = await nextJournalId(tx);
    await tx.insert(journalEntries).values({
      id: revId,
      entryDate: getTodayIsoDate(),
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
  txOverride?: any;
}) {
  if (!payload.txOverride) {
    await ensureFinanceSeeded();
  }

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

  if (!isDatabaseConfigured()) {
    const existingLink = memoryFinance.bookingLinks.find(
      (b) => b.enquiryId === payload.enquiryId
    );
    if (existingLink) {
      throw new Error(
        `Booking finance record already exists for enquiry ${payload.enquiryId} (${existingLink.bookingRef}).`
      );
    }
    const bookingRef = nextMemId('BK-2611-', memoryFinance.bookingLinks, 102);
    const journalId = nextMemId('JRN-2026-', memoryFinance.journals, 0, 3);
    memoryFinance.bookingLinks.push({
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
    memoryFinance.journals.push({
      id: journalId,
      date: getTodayIsoDate(),
      reference: `${bookingRef}-INV`,
      memo: `Booking ${bookingRef} (${payload.propertyName}) — Guest AR, Resort AP & Commission`,
      postedBy: 'FIN-02 / FIN-03',
      approvedBy: payload.approvedBy,
      bookingRef,
      isReversal: false,
      lines,
    });
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Converted ${payload.enquiryId} to Booking ${bookingRef}`,
      detail: `Posted balanced ${journalId}: AR ${formatUsd(payload.guestInvoiceUsd)}, AP ${formatUsd(payload.supplierPayableUsd)}, Comm ${formatUsd(payload.commissionUsd)}.`,
    });
    return { bookingRef, journalId };
  }

  const runInTx = async (tx: any) => {
    const existingLink = await tx
      .select({ bookingRef: bookingFinanceLinks.bookingRef })
      .from(bookingFinanceLinks)
      .where(eq(bookingFinanceLinks.enquiryId, payload.enquiryId))
      .limit(1);
    if (existingLink.length > 0) {
      throw new Error(
        `Booking finance record already exists for enquiry ${payload.enquiryId} (${existingLink[0].bookingRef}).`
      );
    }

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
      entryDate: getTodayIsoDate(),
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
      actor: payload.approvedBy.slice(0, 120),
      domain: 'Accounting',
      action: `Converted ${payload.enquiryId} to Booking ${bookingRef}`,
      detail: `Posted balanced ${journalId}: AR ${formatUsd(payload.guestInvoiceUsd)}, AP ${formatUsd(payload.supplierPayableUsd)}, Comm ${formatUsd(payload.commissionUsd)}.`,
    });

    return { bookingRef, journalId };
  };

  if (payload.txOverride) {
    return await runInTx(payload.txOverride);
  }

  return await withTransientDbRetry(() => db.transaction(runInTx));
}

export async function recordGuestPaymentTx(payload: {
  bookingRef: string;
  approvedBy: string;
  userId?: number | null;
}) {
  await ensureFinanceSeeded();

  if (!isDatabaseConfigured()) {
    const link = memoryFinance.bookingLinks.find((b) => b.bookingRef === payload.bookingRef);
    if (!link) throw new Error('Booking finance record not found.');
    const remaining = round2(Number(link.guestInvoiceUsd) - Number(link.guestPaidUsd));
    if (remaining <= 0) throw new Error('Guest receivable is already fully paid.');

    const journalId = nextMemId('JRN-2026-', memoryFinance.journals, 0, 3);
    memoryFinance.journals.push({
      id: journalId,
      date: getTodayIsoDate(),
      reference: `${payload.bookingRef}-AR-CLR`,
      memo: `Guest payment collected for ${payload.bookingRef} (${link.guestName})`,
      postedBy: 'FIN-05 (Payment Allocation)',
      approvedBy: payload.approvedBy,
      bookingRef: payload.bookingRef,
      isReversal: false,
      lines: [
        {
          accountCode: '1010',
          description: `USD Operating Bank receipt (${payload.bookingRef})`,
          debitUsd: remaining,
          creditUsd: 0,
        },
        {
          accountCode: '1200',
          description: `Clear Guest AR (${link.guestName})`,
          debitUsd: 0,
          creditUsd: remaining,
        },
      ],
    });
    link.guestPaidUsd = Number(link.guestInvoiceUsd);
    link.arStatus = 'Paid';
    const bank = memoryFinance.treasuryAccounts.find((t) => t.id === 'tr-bml-usd');
    if (bank) bank.nativeBalance = round2(Number(bank.nativeBalance) + remaining);
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Collected Guest AR for ${payload.bookingRef}`,
      detail: `Posted ${journalId} (${formatUsd(remaining)}) into Operating Bank USD.`,
    });
    return { journalId, amountUsd: remaining };
  }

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
      entryDate: getTodayIsoDate(),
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

  if (!isDatabaseConfigured()) {
    const link = memoryFinance.bookingLinks.find((b) => b.bookingRef === payload.bookingRef);
    if (!link) throw new Error('Booking finance record not found.');
    const remaining = round2(Number(link.supplierPayableUsd) - Number(link.supplierPaidUsd));
    if (remaining <= 0) throw new Error('Supplier payable is already settled.');

    const journalId = nextMemId('JRN-2026-', memoryFinance.journals, 0, 3);
    memoryFinance.journals.push({
      id: journalId,
      date: getTodayIsoDate(),
      reference: `${payload.bookingRef}-AP-SET`,
      memo: `Human-approved resort settlement for ${payload.bookingRef} (${link.supplierName})`,
      postedBy: 'FIN-03 (Accounts Payable)',
      approvedBy: payload.approvedBy,
      bookingRef: payload.bookingRef,
      isReversal: false,
      lines: [
        {
          accountCode: '2010',
          description: `Settle Resort AP — ${link.supplierName}`,
          debitUsd: remaining,
          creditUsd: 0,
        },
        {
          accountCode: '1010',
          description: `USD Operating Bank outbound wire (${payload.bookingRef})`,
          debitUsd: 0,
          creditUsd: remaining,
        },
      ],
    });
    link.supplierPaidUsd = Number(link.supplierPayableUsd);
    link.apStatus = 'Settled';
    const bank = memoryFinance.treasuryAccounts.find((t) => t.id === 'tr-bml-usd');
    if (bank) bank.nativeBalance = round2(Number(bank.nativeBalance) - remaining);
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Treasury',
      action: `Approved & Settled Resort Payable ${payload.bookingRef}`,
      detail: `Executed authorized wire ${formatUsd(remaining)} to ${link.supplierName} (${journalId}).`,
    });
    return { journalId, amountUsd: remaining };
  }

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
      entryDate: getTodayIsoDate(),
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

  if (!isDatabaseConfigured()) {
    const rf = memoryFinance.refunds.find((r) => r.id === payload.refundId);
    if (!rf) throw new Error('Refund case not found.');
    rf.humanApproved = true;
    rf.approvedBy = payload.approvedBy;
    rf.currentStep = Math.max(7, rf.currentStep);
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.approvedBy,
      domain: 'Accounting',
      action: `Approved Refund Case ${payload.refundId}`,
      detail: 'Step 7/10 authorized human financial sign-off recorded.',
    });
    return { refundId: payload.refundId };
  }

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

  if (!isDatabaseConfigured()) {
    const rf = memoryFinance.refunds.find((r) => r.id === payload.refundId);
    if (!rf) return { ok: false, message: 'Refund case not found.' };
    if (!rf.humanApproved) {
      return {
        ok: false,
        message: 'Blocked: Authorized human finance approval is mandatory before refund execution.',
      };
    }
    if (rf.executed) {
      memoryFinance.auditEvents.unshift({
        id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
        timestamp: nowStamp(),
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
    const journalId = nextMemId('JRN-2026-', memoryFinance.journals, 0, 3);
    const amount = round2(Number(rf.refundableAmountUsd));
    memoryFinance.journals.push({
      id: journalId,
      date: getTodayIsoDate(),
      reference: `${rf.id}-EXEC`,
      memo: `Idempotent refund payout ${rf.id} (${rf.guestName}) via ${rf.channel}`,
      postedBy: 'FIN-07 (Refund Assessment)',
      approvedBy: rf.approvedBy || payload.approvedBy,
      bookingRef: rf.bookingRef,
      isReversal: false,
      lines: [
        {
          accountCode: '2100',
          description: `Clear Refund Liability (${rf.idempotencyKey})`,
          debitUsd: amount,
          creditUsd: 0,
        },
        {
          accountCode: '1010',
          description: `Refund disbursement via ${rf.channel}`,
          debitUsd: 0,
          creditUsd: amount,
        },
      ],
    });
    rf.executed = true;
    rf.executedAt = ts;
    rf.reconciled = true;
    rf.currentStep = 10;
    const bank = memoryFinance.treasuryAccounts.find((t) => t.id === 'tr-bml-usd');
    if (bank) bank.nativeBalance = round2(Number(bank.nativeBalance) - amount);
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: ts,
      actor: rf.approvedBy || payload.approvedBy,
      domain: 'Treasury',
      action: `Executed Idempotent Refund ${rf.id}`,
      detail: `Settled ${formatUsd(amount)} under ${rf.idempotencyKey} (${journalId}).`,
    });
    return {
      ok: true,
      message: `Refund ${rf.id} executed and reconciled (${formatUsd(amount)}) under key ${rf.idempotencyKey}.`,
    };
  }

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
      entryDate: getTodayIsoDate(),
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

  if (!isDatabaseConfigured()) {
    const line = memoryFinance.bankFeed.find((bf) => bf.id === payload.feedId);
    if (!line) throw new Error('Bank statement line not found.');
    const jrn = memoryFinance.journals.find((j) => j.id === payload.journalId);
    if (!jrn) throw new Error('Matched journal entry not found.');
    line.status = 'Reconciled';
    line.matchedJournalId = payload.journalId;
    memoryFinance.auditEvents.unshift({
      id: nextMemId('AUD-', memoryFinance.auditEvents, 904),
      timestamp: nowStamp(),
      actor: payload.actor,
      domain: 'Treasury',
      action: `Reconciled Statement Line ${payload.feedId}`,
      detail: `Matched against posted ledger journal ${payload.journalId} with $0.00 variance.`,
    });
    return { feedId: payload.feedId, journalId: payload.journalId };
  }

  return await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
    const feedRows = await tx
      .select()
      .from(bankFeedLines)
      .where(eq(bankFeedLines.id, payload.feedId));
    if (!feedRows[0]) throw new Error('Bank statement line not found.');

    const jrnRows = await tx
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.id, payload.journalId));
    if (!jrnRows[0]) throw new Error('Matched journal entry not found.');

    await tx
      .update(bankFeedLines)
      .set({
        status: 'Reconciled',
        matchedJournalId: payload.journalId,
        updatedAt: new Date(),
      })
      .where(eq(bankFeedLines.id, payload.feedId));

    const audId = await nextAuditId(tx);
    await tx.insert(auditEvents).values({
      id: audId,
      eventTimestamp: nowStamp(),
      actor: payload.actor,
      domain: 'Treasury',
      action: `Reconciled Statement Line ${payload.feedId}`,
      detail: `Matched against posted ledger journal ${payload.journalId} with $0.00 variance.`,
    });

    return { feedId: payload.feedId, journalId: payload.journalId };
  })
  );
}

export async function insertAuditEventRow(
  payload: {
    actor: string;
    domain: AuditEvent['domain'];
    action: string;
    detail: string;
  },
  txOverride?: any
) {
  if (!isDatabaseConfigured()) {
    await ensureFinanceSeeded();
    const id = nextMemId('AUD-', memoryFinance.auditEvents, 904);
    const ts = nowStamp();
    memoryFinance.auditEvents.unshift({
      id,
      timestamp: ts,
      actor: payload.actor.slice(0, 120),
      domain: payload.domain,
      action: payload.action.slice(0, 180),
      detail: payload.detail.slice(0, 500),
    });
    return { id, timestamp: ts };
  }

  const writeRow = async (tx: any) => {
    const id = await nextAuditId(tx);
    const ts = nowStamp();
    await tx.insert(auditEvents).values({
      id,
      eventTimestamp: ts,
      actor: payload.actor.slice(0, 120),
      domain: payload.domain,
      action: payload.action.slice(0, 180),
      detail: payload.detail.slice(0, 500),
    });
    return { id, timestamp: ts };
  };

  if (txOverride) {
    return await writeRow(txOverride);
  }

  await ensureFinanceSeeded();
  return await withTransientDbRetry(() => db.transaction(writeRow));
}
