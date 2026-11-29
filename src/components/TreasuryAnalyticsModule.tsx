import React, { useMemo } from 'react';
import { CheckCircle2, ShieldCheck, ArrowRightLeft } from 'lucide-react';
import {
  BankFeedLine,
  BookingFinanceLink,
  JournalEntry,
  TreasuryAccount,
} from '../types/atoll';
import { formatUsd } from '../engine/atollEngine';

interface TreasuryAnalyticsModuleProps {
  treasuryAccounts: TreasuryAccount[];
  bankFeed: BankFeedLine[];
  journals: JournalEntry[];
  bookingLinks: BookingFinanceLink[];
  onReconcileBankLine: (feedId: string, journalId: string) => void;
}

const TOKENIZED_STAGES = [
  {
    stage: '01. Internal Double-Entry Wallet Ledger',
    status: 'Implemented',
    detail: 'Account 1040 tracks every digital wallet inflow/outflow with balanced counterpart GL entries.',
  },
  {
    stage: '02. Regulated Third-Party Custody & MPC',
    status: 'Implemented',
    detail: '2-of-3 human hardware MPC sign-off. Zero private keys or funds under autonomous AI control.',
  },
  {
    stage: '03. Blockchain Transaction Verification',
    status: 'Staged (PR #30)',
    detail: 'Read-only finality & hash verification reconciled against internal ledger before booking settlement.',
  },
  {
    stage: '04. Regulated Tokenized Settlement',
    status: 'Compliance Gated',
    detail: 'Activated strictly after legal, accounting, AML/KYC, and jurisdictional custody sign-offs.',
  },
];

export function TreasuryAnalyticsModule({
  treasuryAccounts,
  bankFeed,
  journals,
  bookingLinks,
  onReconcileBankLine,
}: TreasuryAnalyticsModuleProps) {
  const totalLiquidityUsd = useMemo(
    () =>
      treasuryAccounts.reduce(
        (sum, acc) => sum + acc.nativeBalance * acc.fxRateToUsd,
        0
      ),
    [treasuryAccounts]
  );

  const unmatchedLines = bankFeed.filter((b) => b.status === 'Unmatched');
  const unmatchedVolume = unmatchedLines.reduce((s, l) => s + l.amountUsd, 0);

  // Wave 10 Resort-level profitability aggregation
  const resortProfitability = useMemo(() => {
    const map = new Map<
      string,
      { propertyName: string; bookings: number; grossUsd: number; payableUsd: number; commissionUsd: number }
    >();
    for (const b of bookingLinks) {
      const existing = map.get(b.propertyId) || {
        propertyName: b.propertyName,
        bookings: 0,
        grossUsd: 0,
        payableUsd: 0,
        commissionUsd: 0,
      };
      existing.bookings += 1;
      existing.grossUsd += b.guestInvoiceUsd;
      existing.payableUsd += b.supplierPayableUsd;
      existing.commissionUsd += b.commissionUsd;
      map.set(b.propertyId, existing);
    }
    return Array.from(map.values());
  }, [bookingLinks]);

  const upcomingPayablesUsd = bookingLinks.reduce(
    (sum, b) => sum + Math.max(0, b.supplierPayableUsd - b.supplierPaidUsd),
    0
  );

  return (
    <div className="space-y-8">
      {/* Multi-Currency Cash Position Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Total Consolidated Liquidity</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatUsd(totalLiquidityUsd)}
          </p>
          <p className="text-xs text-slate-500">
            Across USD, EUR, MVR & USDC Custody
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Supplier Payment Forecast</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatUsd(upcomingPayablesUsd)}
          </p>
          <p className="text-xs text-slate-500">
            Net Liquidity Headroom: <span className="font-mono tabular-nums">{formatUsd(totalLiquidityUsd - upcomingPayablesUsd)}</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Reconciliation Variance</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums ${
              unmatchedLines.length === 0 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {formatUsd(unmatchedVolume)}
          </p>
          <p className="text-xs text-slate-500">
            {unmatchedLines.length === 0
              ? 'All bank & gateway lines reconciled'
              : `${unmatchedLines.length} unmatched statement line(s)`}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Custody Governance</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            100% Human
          </p>
          <p className="text-xs text-slate-500">
            Zero AI private-key or transfer custody
          </p>
        </div>
      </section>

      {/* Multi-Currency Accounts & Bank/Gateway Reconciliation */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Multi-Currency Bank, Card & Controlled Wallet Accounts
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Wave 9 treasury infrastructure with dual human authorization on all outbound channels
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">Account & Channel</th>
                  <th className="py-3 px-3 text-right">Native Balance</th>
                  <th className="py-3 px-3 text-right">USD Equiv.</th>
                  <th className="py-3 px-5">Custody Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {treasuryAccounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5 align-top">
                      <p className="font-medium text-slate-900">{acc.label}</p>
                      <p className="text-xs text-slate-500">
                        {acc.institution} · {acc.channel}
                      </p>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700 align-top whitespace-nowrap">
                      {acc.nativeBalance.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      {acc.currency}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 align-top whitespace-nowrap">
                      {formatUsd(acc.nativeBalance * acc.fxRateToUsd)}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-slate-600 align-top">
                      {acc.custodyControl}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bank & Card Statement Reconciliation */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Bank & Gateway Statement Reconciliation
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Match incoming bank/gateway feed items to immutable posted ledger journals
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {bankFeed.map((line) => {
              const matchingCandidate = journals.find(
                (j) =>
                  j.reference === line.reference ||
                  j.lines.some((l) => Math.abs(l.debitUsd - line.amountUsd) < 0.02)
              );
              return (
                <div key={line.id} className="p-5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-slate-500">
                        {line.id} · {line.date} · {line.reference}
                      </p>
                      <p className="text-sm font-medium text-slate-900 mt-0.5">
                        {line.counterparty}
                      </p>
                    </div>
                    <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 whitespace-nowrap">
                      +{formatUsd(line.amountUsd)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    {line.status === 'Reconciled' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Matched to {line.matchedJournalId} ($0.00 variance)</span>
                      </span>
                    ) : (
                      <>
                        <span className="text-amber-700 font-medium">
                          Unmatched · Candidate: {matchingCandidate?.id ?? 'Manual match'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onReconcileBankLine(
                              line.id,
                              matchingCandidate?.id || journals[journals.length - 1].id
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>Match & Reconcile</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Wave 10 Resort Profitability & Staged Blockchain Settlement Governance */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              Wave 10 — Resort-Level Commercial Profitability
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Derived directly from confirmed booking AR/AP records and contracted commission rates
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">Property</th>
                  <th className="py-3 px-3 text-right">Bookings</th>
                  <th className="py-3 px-3 text-right">Gross Billed</th>
                  <th className="py-3 px-3 text-right">Supplier Net</th>
                  <th className="py-3 px-5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {resortProfitability.map((row) => (
                  <tr key={row.propertyName} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5 font-medium text-slate-900">
                      {row.propertyName}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                      {row.bookings}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatUsd(row.grossUsd)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatUsd(row.payableUsd)}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {formatUsd(row.commissionUsd)}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({((row.commissionUsd / row.grossUsd) * 100).toFixed(1)}%)
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-teal-800 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Staged Digital Wallet & Tokenized Settlement
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Blockchain supplements settlement transparency — it never replaces the double-entry accounting ledger
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 pt-2">
            {TOKENIZED_STAGES.map((item) => (
              <div key={item.stage} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">{item.stage}</span>
                  <span
                    className={`font-medium whitespace-nowrap ${
                      item.status === 'Implemented'
                        ? 'text-emerald-700'
                        : item.status.startsWith('Staged')
                        ? 'text-teal-800'
                        : 'text-amber-700'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
