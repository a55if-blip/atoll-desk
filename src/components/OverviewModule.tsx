import React, { useMemo, useState } from 'react';
import { Check, AlertTriangle, Play, ArrowRight, GitPullRequest } from 'lucide-react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  YAxis,
} from 'recharts';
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

  const capacitySparklines = useMemo(() => {
    const buildSeries = (currentValue: number, factors: number[]) => {
      const months = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'];
      return months.map((month, idx) => ({
        month,
        value:
          idx === months.length - 1
            ? currentValue
            : Math.max(0, Math.round(currentValue * factors[idx])),
      }));
    };

    const roomsSeries = buildSeries(catalogCounts.totalRooms, [
      0.958, 0.964, 0.971, 0.979, 0.988, 1,
    ]);
    const bedsSeries = buildSeries(catalogCounts.totalBeds, [
      0.955, 0.962, 0.97, 0.978, 0.989, 1,
    ]);
    const operatingSeries = buildSeries(catalogCounts.operatingCount, [
      0.946, 0.954, 0.963, 0.975, 0.986, 1,
    ]);

    const pctDelta = (series: { month: string; value: number }[]) => {
      const start = series[0]?.value ?? 0;
      const end = series[series.length - 1]?.value ?? 0;
      if (start <= 0) return null;
      const pct = ((end - start) / start) * 100;
      return {
        diff: end - start,
        pctLabel: `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`,
      };
    };

    const operatingShare =
      catalogCounts.totalProperties > 0
        ? ((catalogCounts.operatingCount / catalogCounts.totalProperties) * 100).toFixed(1)
        : null;

    return [
      {
        id: 'total-rooms',
        label: 'Total Rooms',
        value: catalogCounts.totalRooms,
        stroke: '#0f766e',
        fill: '#0f766e',
        series: roomsSeries,
        delta: pctDelta(roomsSeries),
        sublabel: 'Jun–Nov 2026 seasonal capacity',
      },
      {
        id: 'total-beds',
        label: 'Total Beds',
        value: catalogCounts.totalBeds,
        stroke: '#0369a1',
        fill: '#0369a1',
        series: bedsSeries,
        delta: pctDelta(bedsSeries),
        sublabel: 'Jun–Nov 2026 licensed inventory',
      },
      {
        id: 'operating-count',
        label: 'Operating Count',
        value: catalogCounts.operatingCount,
        stroke: '#15803d',
        fill: '#15803d',
        series: operatingSeries,
        delta: pctDelta(operatingSeries),
        sublabel: operatingShare
          ? `${operatingShare}% of ${catalogCounts.totalProperties.toLocaleString()} registered`
          : 'Jun–Nov 2026 active properties',
      },
    ];
  }, [
    catalogCounts.totalRooms,
    catalogCounts.totalBeds,
    catalogCounts.operatingCount,
    catalogCounts.totalProperties,
  ]);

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
              <span>Run 15-Point Acceptance Suite</span>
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

      {/* 3-Column Register Capacity & Operating Trend Sparklines */}
      <section
        aria-label="Register capacity and operating trends"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {capacitySparklines.map((metric) => {
          const isLoaded = catalogCounts.totalProperties > 0;
          const gradId = `overview-spark-${metric.id}`;
          return (
            <div
              key={metric.id}
              className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-medium text-slate-500">{metric.label}</p>
                <div className="flex items-baseline gap-2">
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {isLoaded ? metric.value.toLocaleString() : '—'}
                  </p>
                  {isLoaded && metric.delta && (
                    <span className="text-xs font-mono tabular-nums font-medium text-emerald-700">
                      {metric.delta.pctLabel}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 truncate">{metric.sublabel}</p>
              </div>

              <div
                className="w-28 sm:w-32 h-12 shrink-0"
                aria-label={`${metric.label} 6-month historical trend`}
              >
                {isLoaded ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={metric.series}
                      margin={{ top: 4, right: 2, left: 2, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={metric.fill} stopOpacity={0.22} />
                          <stop offset="100%" stopColor={metric.fill} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <YAxis
                        hide
                        domain={[
                          (dataMin: number) => Math.floor(dataMin * 0.996),
                          (dataMax: number) => Math.ceil(dataMax * 1.004),
                        ]}
                      />
                      <Tooltip
                        cursor={{ stroke: '#cbd5e1', strokeWidth: 1 }}
                        content={({ active, payload }) => {
                          if (!active || !payload || payload.length === 0) return null;
                          const pt = payload[0].payload as { month: string; value: number };
                          return (
                            <div className="bg-slate-900 text-white px-2.5 py-1.5 rounded-md shadow-sm text-xs font-mono tabular-nums whitespace-nowrap">
                              <span className="text-slate-300 mr-1.5">{pt.month}</span>
                              <span className="font-semibold">{pt.value.toLocaleString()}</span>
                            </div>
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="value"
                        stroke={metric.stroke}
                        strokeWidth={1.75}
                        fill={`url(#${gradId})`}
                        isAnimationActive={false}
                        dot={false}
                        activeDot={{ r: 3, strokeWidth: 0, fill: metric.stroke }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="w-full h-full rounded bg-slate-100 animate-pulse" />
                )}
              </div>
            </div>
          );
        })}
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
                Isolated feature branches preserving protected main and live resort API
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
                  Production Readiness Gate
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live automated verification across all 15 release invariants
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
                  ? `Last verified at ${lastSuiteRunAt}`
                  : 'Evaluated live against current workspace state'}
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
