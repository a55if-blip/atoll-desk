import React, { useState } from 'react';
import { Check, AlertTriangle, Play, ArrowRight, GitPullRequest } from 'lucide-react';
import {
  AcceptanceTestResult,
  BookingFinanceLink,
  CatalogCounts,
  EnquiryRecord,
  JournalEntry,
  ModuleId,
  RateRecord,
  RolloutPR,
} from '../types/atoll';
import { BANNER_IMAGE_URL } from '../data/seedData';
import { formatUsd } from '../engine/atollEngine';

interface OverviewModuleProps {
  rates: RateRecord[];
  enquiries: EnquiryRecord[];
  bookingLinks: BookingFinanceLink[];
  journals: JournalEntry[];
  prs: RolloutPR[];
  acceptanceResults: AcceptanceTestResult[];
  lastSuiteRunAt: string | null;
  catalogCounts: CatalogCounts;
  interceptedLeadsCount: number;
  hotLeadsCount: number;
  jevProgress: { verifiedTasks: number; totalTasks: number; doneMini: number; totalMini: number };
  onRunAcceptanceSuite: () => void;
  onAdvancePr: (prNumber: number) => void;
  onNavigate: (module: ModuleId) => void;
  onOpenBridgeWorkspace?: () => void;
}

export function OverviewModule({
  rates,
  enquiries,
  bookingLinks,
  journals,
  prs,
  acceptanceResults,
  lastSuiteRunAt,
  catalogCounts,
  interceptedLeadsCount,
  hotLeadsCount,
  jevProgress,
  onRunAcceptanceSuite,
  onAdvancePr,
  onNavigate,
  onOpenBridgeWorkspace,
}: OverviewModuleProps) {
  const [imgError, setImgError] = useState(false);
  const [waveFilter, setWaveFilter] = useState<'all' | 'commercial' | 'finance'>('all');

  const verifiedCount = rates.filter((r) => r.status === 'VERIFIED').length;
  const blockedCount = rates.filter((r) => r.status === 'BLOCKED_UNVERIFIED_RATE').length;
  const openPayables = bookingLinks.reduce(
    (sum, b) => sum + Math.max(0, b.supplierPayableUsd - b.supplierPaidUsd),
    0
  );
  const totalCommission = bookingLinks.reduce((sum, b) => sum + b.commissionUsd, 0);
  const passedCount = acceptanceResults.filter((t) => t.passed).length;

  const filteredPrs = prs.filter((p) => {
    if (waveFilter === 'commercial') return p.pr <= 24;
    if (waveFilter === 'finance') return p.pr >= 25;
    return true;
  });

  return (
    <div className="space-y-8">
      {/* Hero Operations Banner */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <p className="text-xs font-medium text-teal-800">
              Maldives Resort Commercial & Treasury Control Plane
            </p>
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
              Atoll Desk & JEV Nano Bot Platform
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 max-w-2xl">
              End-to-end operational platform uniting verified supplier tariffs, five-state
              stop-sale availability, human-approved quotations, 49 specialized JEV Nano Bots,
              and a deterministic double-entry accounting and treasury ledger.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onRunAcceptanceSuite}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-900 text-white text-sm font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" />
              <span>Run Local Acceptance Precheck</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('resorts')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Browse {catalogCounts.totalProperties.toLocaleString()} Properties</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workforce')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <span>JEV Micro-Tasks ({jevProgress.doneMini}/{jevProgress.totalMini})</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('whatsapp')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <span>WhatsApp Layer (8787)</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            {onOpenBridgeWorkspace && (
              <button
                type="button"
                onClick={onOpenBridgeWorkspace}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <span>MCP &amp; Antigravity Bridge</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-slate-900">
          {!imgError ? (
            <img
              src={BANNER_IMAGE_URL}
              alt="Maldives coral atoll lagoon with seaplane moored beside timber villa jetty"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover lg:absolute lg:inset-0"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-6 text-slate-300 text-sm">
              Maldives Atoll Operations Network
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-5">
            <div className="text-xs text-slate-100 space-y-0.5">
              <p className="font-medium">Deterministic Finance · Supervised Automation</p>
              <p className="text-slate-300">
                No agent may invent rates, confirm unverified rooms, or move funds autonomously.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Executive KPI Strip */}
      <section className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
        <p className="font-semibold">Candidate data notice — not verified production state.</p>
        <p className="mt-1">
          Financial balances, journals, bank feed and acceptance results below are derived from seeded
          sample records and in-memory workspace state. They are for interface development only and must
          not be used for financial decisions or treated as production-verified. See
          docs/FINANCIAL_PROVENANCE_REPORT.md and docs/ACCEPTANCE_INVARIANT_REGISTRY.md.
        </p>
      </section>
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Interfaced Maldives Register</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {catalogCounts.totalProperties.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {catalogCounts.resorts} resorts · {catalogCounts.hotels} hotels · {catalogCounts.guesthouses} guesthouses
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">MSRA Leads & Enquiries</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {interceptedLeadsCount}{' '}
            <span className="text-sm font-normal text-slate-500">leads · {enquiries.length} active</span>
          </p>
          <p className="text-xs text-slate-500">
            <span className="text-red-700 font-medium">{hotLeadsCount} HOT (&lt;15m)</span> ·{' '}
            {verifiedCount}/{rates.length} verified rates ({blockedCount} blocked)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Open Supplier Payables</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatUsd(openPayables)}
          </p>
          <p className="text-xs text-slate-500">
            Agency commission booked:{' '}
            <span className="font-mono tabular-nums">{formatUsd(totalCommission)}</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Readiness & JEV Rollout</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {passedCount}{' '}
            <span className="text-sm font-normal text-slate-500">/ {acceptanceResults.length}</span>
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {jevProgress.verifiedTasks}/{jevProgress.totalTasks} micro-tasks · {journals.length} GL journals
          </p>
        </div>
      </section>

      {/* Two-Column Operational Readiness & PR Rollout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* PR #17-#32 Rollout Roadmap */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl">
          <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                PR #17–#32 Rollout Sequence
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Roadmap status is self-reported workspace state, not verified GitHub branch or test evidence.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'All (14)'],
                  ['commercial', 'Waves 1–5 & JEV'],
                  ['finance', 'Waves 6–10 Finance'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setWaveFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    waveFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">PR</th>
                  <th className="py-3 px-3">Deliverable & Branch</th>
                  <th className="py-3 px-3 text-right">Tests</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPrs.map((pr) => (
                  <tr key={pr.pr} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap align-top">
                      #{pr.pr}
                      <div className="font-sans font-normal text-slate-500 mt-0.5">
                        {pr.wave}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 align-top">
                      <p className="font-medium text-slate-900">{pr.deliverable}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{pr.acceptanceCriteria}</p>
                      <p className="font-mono text-[11px] text-slate-400 mt-1">
                        {pr.branch}
                        {pr.commitHash ? ` · ${pr.commitHash}` : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700 align-top whitespace-nowrap">
                      {pr.testsReported}
                    </td>
                    <td className="py-3.5 px-3 align-top whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          pr.status === 'Merged'
                            ? 'text-emerald-700'
                            : pr.status === 'Open'
                            ? 'text-amber-700'
                            : pr.status === 'Next'
                            ? 'text-teal-800'
                            : 'text-slate-500'
                        }`}
                      >
                        {pr.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right align-top whitespace-nowrap">
                      {pr.status !== 'Merged' ? (
                        <button
                          type="button"
                          onClick={() => onAdvancePr(pr.pr)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:text-teal-950 transition-colors"
                        >
                          <GitPullRequest className="w-3.5 h-3.5" />
                          <span>
                            {pr.status === 'Planned'
                              ? 'Open PR'
                              : pr.status === 'Next'
                              ? 'Start PR'
                              : 'Mark Merged'}
                          </span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Baseline</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* 15-Point Production Readiness Acceptance Gate */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl">
          <div className="p-6 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Acceptance Gate (Local Precheck)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Deterministic check against in-memory workspace state — not a staging or production test run
                </p>
              </div>
              <span
                className={`font-mono tabular-nums text-sm font-semibold ${
                  passedCount === acceptanceResults.length
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {passedCount}/{acceptanceResults.length} passed
              </span>
            </div>

            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-800 transition-transform duration-300 origin-left"
                style={{
                  transform: `scaleX(${passedCount / Math.max(1, acceptanceResults.length)})`,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                {lastSuiteRunAt
                  ? `Last local precheck at ${lastSuiteRunAt}`
                  : 'Deterministic precheck against current workspace state'}
              </span>
              {passedCount < acceptanceResults.length && (
                <button
                  type="button"
                  onClick={() => onNavigate('treasury')}
                  className="font-medium text-teal-800 hover:underline"
                >
                  Resolve open variance
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
            {acceptanceResults.map((test) => (
              <div key={test.id} className="px-6 py-3.5 flex items-start gap-3">
                <div className="mt-0.5 shrink-0">
                  {test.passed ? (
                    <Check className="w-4 h-4 text-emerald-700" aria-label="Passed" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600" aria-label="Attention required" />
                  )}
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium text-slate-900">
                    <span className="font-mono text-xs text-slate-400 mr-1.5">
                      {String(test.id).padStart(2, '0')}.
                    </span>
                    {test.statement}
                  </p>
                  <p
                    className={`text-xs ${
                      test.passed ? 'text-slate-500' : 'text-amber-700 font-medium'
                    }`}
                  >
                    {test.evidence}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
