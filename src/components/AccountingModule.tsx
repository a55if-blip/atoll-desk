import React, { useMemo, useState } from 'react';
import { ValidatedForm } from './ValidatedForm';
import { Plus, RotateCcw, CheckCircle2, ShieldAlert, Lock, X } from 'lucide-react';
import {
  BookingFinanceLink,
  JournalEntry,
  JournalLine,
  LedgerAccount,
  RefundCase,
} from '../types/atoll';
import {
  computeAccountBalances,
  formatUsd,
  validateJournalLines,
} from '../engine/atollEngine';

interface AccountingModuleProps {
  accounts: LedgerAccount[];
  journals: JournalEntry[];
  bookingLinks: BookingFinanceLink[];
  refunds: RefundCase[];
  onPostJournal: (entry: {
    reference: string;
    memo: string;
    approvedBy: string;
    lines: JournalLine[];
  }) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onReverseJournal: (entryId: string) => void | Promise<void>;
  onRecordGuestPayment: (bookingRef: string) => void | Promise<void>;
  onSettleSupplierPayable: (bookingRef: string) => void | Promise<void>;
  onApproveRefund: (refundId: string) => void | Promise<void>;
  onExecuteRefund: (
    refundId: string
  ) => Promise<{ ok: boolean; message: string }> | { ok: boolean; message: string };
}

export function AccountingModule({
  accounts,
  journals,
  bookingLinks,
  refunds,
  onPostJournal,
  onReverseJournal,
  onRecordGuestPayment,
  onSettleSupplierPayable,
  onApproveRefund,
  onExecuteRefund,
}: AccountingModuleProps) {
  const [subTab, setSubTab] = useState<'ledger' | 'arap' | 'refunds'>('ledger');
  const [showJournalForm, setShowJournalForm] = useState(false);
  const [refundNotice, setRefundNotice] = useState<{ tone: 'ok' | 'blocked'; text: string } | null>(null);

  // Manual Journal Composer
  const [jRef, setJRef] = useState('ADJ-2611-01');
  const [jMemo, setJMemo] = useState('Record card acquiring settlement fee');
  const [jDrAccount, setJDrAccount] = useState('5010');
  const [jCrAccount, setJCrAccount] = useState('1030');
  const [jAmount, setJAmount] = useState('45.00');
  const [jDrOverride, setJDrOverride] = useState('45.00');
  const [jError, setJError] = useState<string | null>(null);
  const [submittingJournal, setSubmittingJournal] = useState(false);

  const balances = useMemo(() => computeAccountBalances(journals), [journals]);

  const trialTotals = useMemo(() => {
    let debits = 0;
    let credits = 0;
    for (const j of journals) {
      for (const l of j.lines) {
        debits += l.debitUsd;
        credits += l.creditUsd;
      }
    }
    return { debits, credits, balanced: Math.abs(debits - credits) < 0.01 };
  }, [journals]);

  const handleSubmitJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingJournal) return;
    const dr = parseFloat(jDrOverride);
    const cr = parseFloat(jAmount);
    const lines: JournalLine[] = [
      { accountCode: jDrAccount, description: jMemo, debitUsd: dr, creditUsd: 0 },
      { accountCode: jCrAccount, description: jMemo, debitUsd: 0, creditUsd: cr },
    ];
    const check = validateJournalLines(lines);
    if (!check.valid) {
      setJError(check.error || 'Unbalanced journal.');
      return;
    }
    setSubmittingJournal(true);
    try {
      const res = await onPostJournal({
        reference: jRef.trim() || 'MANUAL-GL',
        memo: jMemo.trim() || 'Manual balanced adjustment',
        approvedBy: 'Mariyam Z. (Finance Controller)',
        lines,
      });
      if (!res.ok) {
        setJError(res.error || 'Failed to post.');
        return;
      }
      setJError(null);
      setShowJournalForm(false);
    } finally {
      setSubmittingJournal(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Module Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['ledger', 'Wave 6: Double-Entry Ledger'],
              ['arap', 'Wave 7: Booking AR & AP'],
              ['refunds', 'Wave 8: Idempotent Refunds'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right text-xs">
            <p className="text-slate-500">Ledger Invariant (∑ Debits = ∑ Credits)</p>
            <p className="font-mono tabular-nums font-semibold text-emerald-700">
              {formatUsd(trialTotals.debits)} = {formatUsd(trialTotals.credits)} ·{' '}
              {trialTotals.balanced ? 'Balanced' : 'Imbalanced'}
            </p>
          </div>
          {subTab === 'ledger' && (
            <button
              type="button"
              onClick={() => setShowJournalForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Post Journal Entry</span>
            </button>
          )}
        </div>
      </div>

      {/* WAVE 6: DOUBLE-ENTRY LEDGER */}
      {subTab === 'ledger' && (
        <div className="space-y-6">
          {showJournalForm && (
            <section className="bg-white border border-slate-300 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Post Balanced Double-Entry Journal (Immutable)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Posted journals can never be edited silently; corrections require a formal reversal entry.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowJournalForm(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                  aria-label="Close journal form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ValidatedForm onSubmit={handleSubmitJournal} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Reference Code</span>
                  <input
                    type="text"
                    value={jRef}
                    onChange={(e) => setJRef(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </label>
                <label className="space-y-1 md:col-span-2">
                  <span className="font-medium text-slate-700">Audit Memo</span>
                  <input
                    type="text"
                    value={jMemo}
                    onChange={(e) => setJMemo(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Debit Account</span>
                  <select
                    value={jDrAccount}
                    onChange={(e) => setJDrAccount(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Debit Amount (USD)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={jDrOverride}
                    onChange={(e) => {
                      setJDrOverride(e.target.value);
                      setJAmount(e.target.value);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => setJDrOverride('99.00')}
                    className="h-10 px-3 text-xs text-amber-800 hover:underline"
                  >
                    Test Unbalanced Guard
                  </button>
                </div>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Credit Account</span>
                  <select
                    value={jCrAccount}
                    onChange={(e) => setJCrAccount(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Credit Amount (USD)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={jAmount}
                    onChange={(e) => setJAmount(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </label>
                <div className="flex items-end justify-end">
                  <button
                    type="submit"
                    disabled={submittingJournal}
                    className="h-10 px-5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60"
                  >
                    {submittingJournal ? 'Posting...' : 'Post Balanced Journal'}
                  </button>
                </div>
              </ValidatedForm>

              {jError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" />
                  <span>{jError}</span>
                </div>
              )}
            </section>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Journal Ledger Table */}
            <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Posted General Ledger Journals ({journals.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Deterministic accounting core · Immutable entries with human controller sign-off
                </p>
              </div>
              <div className="divide-y divide-slate-200">
                {journals.map((j) => (
                  <div key={j.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          {j.id} · {j.reference} · {j.date}
                          {j.isReversal && (
                            <span className="ml-2 text-amber-700">(Formal Reversal)</span>
                          )}
                        </p>
                        <p className="text-sm text-slate-800 mt-0.5">{j.memo}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Prepared by {j.postedBy} · Approved by {j.approvedBy}
                        </p>
                      </div>
                      {!j.isReversal && !j.reversedByEntryId ? (
                        <button
                          type="button"
                          onClick={() => onReverseJournal(j.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Post Reversal</span>
                        </button>
                      ) : j.reversedByEntryId ? (
                        <span className="font-mono text-xs text-slate-500">
                          Reversed by {j.reversedByEntryId}
                        </span>
                      ) : null}
                    </div>

                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-400">
                          <th className="py-1.5 text-left font-medium">Account</th>
                          <th className="py-1.5 text-left font-medium">Line Description</th>
                          <th className="py-1.5 text-right font-medium">Debit</th>
                          <th className="py-1.5 text-right font-medium">Credit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {j.lines.map((line, i) => {
                          const acct = accounts.find((a) => a.code === line.accountCode);
                          return (
                            <tr key={i}>
                              <td className="py-1.5 font-mono text-slate-700 whitespace-nowrap pr-3">
                                {line.accountCode} {acct?.name}
                              </td>
                              <td className="py-1.5 text-slate-600 pr-3">{line.description}</td>
                              <td className="py-1.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                {line.debitUsd > 0 ? formatUsd(line.debitUsd) : '—'}
                              </td>
                              <td className="py-1.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                {line.creditUsd > 0 ? formatUsd(line.creditUsd) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </section>

            {/* Chart of Accounts Live Balances */}
            <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Chart of Accounts (Trial Balance)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Computed live from immutable posted journal lines
                </p>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {accounts.map((a) => {
                  const net = balances[a.code] || 0;
                  return (
                    <div
                      key={a.code}
                      className="px-5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">
                          <span className="font-mono text-slate-500 mr-1.5">{a.code}</span>
                          {a.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {a.type} · {a.currency}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatUsd(net)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* WAVE 7: BOOKING-LINKED AR & AP */}
      {subTab === 'arap' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Booking-Linked Accounts Receivable & Supplier Payables
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every confirmed guest booking links Guest AR directly to its corresponding Resort Supplier Payable and Agency Commission
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-5">Booking & Property</th>
                  <th className="py-3.5 px-3 text-right">Guest AR (Invoice / Paid)</th>
                  <th className="py-3.5 px-3 text-right">Resort AP (Payable / Paid)</th>
                  <th className="py-3.5 px-3 text-right">Commission</th>
                  <th className="py-3.5 px-5 text-right">Settlement Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {bookingLinks.map((b) => {
                  const arRemaining = Math.max(0, b.guestInvoiceUsd - b.guestPaidUsd);
                  const apRemaining = Math.max(0, b.supplierPayableUsd - b.supplierPaidUsd);
                  return (
                    <tr key={b.bookingRef} className="hover:bg-slate-50/70">
                      <td className="py-4 px-5 align-top">
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          {b.bookingRef} · {b.checkIn} ({b.nights}n)
                        </p>
                        <p className="font-medium text-slate-900 mt-0.5">{b.guestName}</p>
                        <p className="text-xs text-slate-500">
                          {b.propertyName} · {b.supplierName}
                        </p>
                      </td>
                      <td className="py-4 px-3 text-right align-top whitespace-nowrap">
                        <p className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatUsd(b.guestInvoiceUsd)}
                        </p>
                        <p className="font-mono tabular-nums text-xs text-slate-500">
                          Received: {formatUsd(b.guestPaidUsd)}
                        </p>
                        <p
                          className={`text-xs font-medium mt-0.5 ${
                            b.arStatus === 'Paid' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {b.arStatus}
                        </p>
                      </td>
                      <td className="py-4 px-3 text-right align-top whitespace-nowrap">
                        <p className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatUsd(b.supplierPayableUsd)}
                        </p>
                        <p className="font-mono tabular-nums text-xs text-slate-500">
                          Due {b.dueDate} · Settled: {formatUsd(b.supplierPaidUsd)}
                        </p>
                        <p
                          className={`text-xs font-medium mt-0.5 ${
                            b.apStatus === 'Settled' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {b.apStatus}
                        </p>
                      </td>
                      <td className="py-4 px-3 text-right align-top whitespace-nowrap">
                        <p className="font-mono tabular-nums font-semibold text-emerald-700">
                          {formatUsd(b.commissionUsd)}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500">
                          {((b.commissionUsd / b.guestInvoiceUsd) * 100).toFixed(1)}% gross
                        </p>
                      </td>
                      <td className="py-4 px-5 text-right align-top whitespace-nowrap">
                        <div className="flex flex-col items-end gap-2">
                          {arRemaining > 0.01 && (
                            <button
                              type="button"
                              onClick={() => onRecordGuestPayment(b.bookingRef)}
                              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                            >
                              Collect Remaining AR ({formatUsd(arRemaining)})
                            </button>
                          )}
                          {apRemaining > 0.01 ? (
                            <button
                              type="button"
                              onClick={() => onSettleSupplierPayable(b.bookingRef)}
                              className="px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800"
                            >
                              Approve & Pay Resort ({formatUsd(apRemaining)})
                            </button>
                          ) : (
                            <span className="text-xs text-emerald-700 font-medium">
                              Supplier Settled
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* WAVE 8: 10-STEP IDEMPOTENT REFUNDS */}
      {subTab === 'refunds' && (
        <section className="space-y-4">
          {refundNotice && (
            <div
              className={`p-4 rounded-xl border text-xs flex items-center gap-2 ${
                refundNotice.tone === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {refundNotice.tone === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
              ) : (
                <Lock className="w-4 h-4 shrink-0 text-amber-700" />
              )}
              <span>{refundNotice.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {refunds.map((rf) => (
              <article
                key={rf.id}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="font-mono text-xs text-slate-500">
                      {rf.id} · {rf.bookingRef} · Step {rf.currentStep}/10
                    </p>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {rf.guestName} — {rf.propertyName}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">{rf.cancellationTerm}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono tabular-nums text-lg font-bold text-slate-900">
                      {formatUsd(rf.refundableAmountUsd)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      of {formatUsd(rf.originalPaymentUsd)} paid
                    </p>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Idempotency Key</dt>
                    <dd className="font-mono text-slate-900 mt-0.5">{rf.idempotencyKey}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Execution Channel</dt>
                    <dd className="text-slate-900 font-medium mt-0.5">{rf.channel}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Supplier Confirmation</dt>
                    <dd className="text-emerald-700 font-medium mt-0.5">
                      {rf.supplierRefundConfirmed ? 'Confirmed by Resort' : 'Pending'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Commission Adjustment</dt>
                    <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                      -{formatUsd(rf.commissionAdjustmentUsd)}
                    </dd>
                  </div>
                </dl>

                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <span
                    className={`text-xs font-medium ${
                      rf.executed
                        ? 'text-emerald-700'
                        : rf.humanApproved
                        ? 'text-teal-800'
                        : 'text-amber-700'
                    }`}
                  >
                    {rf.executed
                      ? `Executed & Reconciled (${rf.executedAt})`
                      : rf.humanApproved
                      ? `Approved by ${rf.approvedBy} · Ready to Execute`
                      : 'Awaiting Authorized Human Finance Approval'}
                  </span>

                  <div className="flex items-center gap-2">
                    {!rf.humanApproved && (
                      <button
                        type="button"
                        onClick={() => onApproveRefund(rf.id)}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Approve Refund (Controller)
                      </button>
                    )}

                    {rf.humanApproved && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await onExecuteRefund(rf.id);
                          setRefundNotice({
                            tone: res.ok ? 'ok' : 'blocked',
                            text: res.message,
                          });
                        }}
                        className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                          rf.executed
                            ? 'border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            : 'bg-teal-900 text-white hover:bg-teal-800'
                        }`}
                      >
                        {rf.executed ? 'Test Duplicate Guard' : 'Execute Refund Payout'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
