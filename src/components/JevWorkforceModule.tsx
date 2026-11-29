import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Wrench,
  Search,
  Play,
  CheckSquare,
  Square,
  UserCheck,
  Layers,
} from 'lucide-react';
import {
  BotDivision,
  CatalogCounts,
  HealingIncident,
  JevBot,
  JevMicroTask,
  SelfHealingPhase,
} from '../types/atoll';

interface JevWorkforceModuleProps {
  bots: JevBot[];
  incidents: HealingIncident[];
  microTasks: JevMicroTask[];
  catalogCounts: CatalogCounts;
  interceptedLeadsCount: number;
  onTriggerHealingScenario: (scenario: 'transient' | 'stale_rate' | 'ledger_mutation') => void;
  onToggleMiniStep: (microTaskId: string, miniStepId: string) => void;
  onRunMicroTask: (microTaskId: string, humanApproved?: boolean) => void;
  onDispatchDivisionRollout: (division: 'All' | BotDivision) => void;
}

const DIVISIONS: ('All' | BotDivision)[] = [
  'All',
  'Command & Orchestration',
  'Resort Intelligence',
  'Rates & Availability',
  'Enquiry & Sales',
  'Accounting & Finance',
];

const PHASES: SelfHealingPhase[] = [
  'Observe',
  'Detect',
  'Diagnose',
  'Recover',
  'Validate',
  'Audit',
];

const INDEPENDENT_ACCEPTANCE_TESTS = [
  { id: 'PAT-01', area: 'Tax', pr: 'PR #33', check: 'Validate TGST effective dates (1 Jul 2025), property-specific Green Tax ($12 vs $6 by rooms/island), and infants <2 exemption.' },
  { id: 'PAT-02', area: 'Tax', pr: 'PR #33', check: 'Test agency and offshore-platform inbound supply treatment under the Eighth GST Amendment from 1 October 2026.' },
  { id: 'PAT-03', area: 'Rates', pr: 'PR #21', check: 'Prove supplier contract rates cannot be overwritten by lower-tier public BAR or OTA feeds.' },
  { id: 'PAT-04', area: 'Rates', pr: 'PR #21', check: 'Test 14-day RATE_TTL_DAYS expiry, stale-rate quarantine, and verified contract refresh.' },
  { id: 'PAT-05', area: 'Availability', pr: 'PR #22', check: 'Independently test Unknown, Stop Sale, Restricted, Expired, and Available across partial-stay and conflict cases.' },
  { id: 'PAT-06', area: 'Sales', pr: 'PR #34', check: 'Reconcile 23 MSRA leads against 22 WhatsApp threads without silently discarding any record.' },
  { id: 'PAT-07', area: 'WhatsApp', pr: 'PR #36', check: 'Receive a real WhatsApp message and verify provider_message_id, timestamp, and canonical customer mapping.' },
  { id: 'PAT-08', area: 'Attachments', pr: 'PR #35', check: 'Extract a PDF, image, spreadsheet, and voice note with full source provenance.' },
  { id: 'PAT-09', area: 'Learning', pr: 'PR #35', check: 'Verify 611-message playbook coverage/consent/PII exclusion and confirm proposed patterns cannot activate without human approval.' },
  { id: 'PAT-10', area: 'Security', pr: 'PR #37', check: 'Verify no bot can send a message or authorize a financial transaction at any execution route without human sign-off.' },
  { id: 'PAT-11', area: 'Finance', pr: 'PR #25–#27', check: 'Run a complete booking, deposit, commission, supplier payable, and formal journal reversal test.' },
  { id: 'PAT-12', area: 'Recovery', pr: 'PR #36', check: 'Simulate API failure and prove idempotent retries cannot duplicate messages, invoices, or payments.' },
];

const PROPOSED_BOT_CAPABILITIES = [
  { code: 'TAX-01', scope: 'Effective-dated Maldives tax legislation & MIRA GST-inclusive display' },
  { code: 'TAX-02', scope: 'Property-specific Green Tax classification (category, island status, rooms, age <2)' },
  { code: 'TAX-03', scope: 'Agency & offshore supply tax-residency assessment (1 Oct 2026 8th Amendment)' },
  { code: 'DATA-01', scope: 'Customer, lead (23 vs 22) and message deduplication without silent drops' },
  { code: 'DATA-02', scope: 'Source provenance & attachment integrity (PDF, image, sheet, voice)' },
  { code: 'LEARN-01', scope: 'WhatsApp pattern extraction with source-message references & confidence' },
  { code: 'LEARN-02', scope: 'Human-approved 611-message playbook management & consent audit' },
  { code: 'LEARN-03', scope: 'Response quality & human-vs-bot reply feedback analysis' },
  { code: 'QA-02', scope: 'Independent end-to-end integration testing on real transactions' },
];

export function JevWorkforceModule({
  bots,
  incidents,
  microTasks,
  catalogCounts,
  interceptedLeadsCount,
  onTriggerHealingScenario,
  onToggleMiniStep,
  onRunMicroTask,
  onDispatchDivisionRollout,
}: JevWorkforceModuleProps) {
  const [activeTab, setActiveTab] = useState<'rollout' | 'registry' | 'healer' | 'audit'>('rollout');
  const [verifiedAuditIds, setVerifiedAuditIds] = useState<string[]>([]);
  const [division, setDivision] = useState<'All' | BotDivision>('All');
  const [waveFilter, setWaveFilter] = useState<'all' | 'w1_2' | 'w3_5' | 'w6_10'>('all');
  const [search, setSearch] = useState('');
  const [selectedBotCode, setSelectedBotCode] = useState<string>(bots[0].code);

  const selectedBot = bots.find((b) => b.code === selectedBotCode) || bots[0];

  const rolloutStats = useMemo(() => {
    let verifiedTasks = 0;
    let humanGates = 0;
    let totalMini = 0;
    let doneMini = 0;
    for (const mt of microTasks) {
      if (mt.status === 'Verified') verifiedTasks++;
      if (mt.humanGateRequired) humanGates++;
      for (const step of mt.miniSteps) {
        totalMini++;
        if (step.done) doneMini++;
      }
    }
    return { verifiedTasks, humanGates, totalMini, doneMini };
  }, [microTasks]);

  const filteredMicroTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return microTasks.filter((mt) => {
      if (division !== 'All' && mt.division !== division) return false;
      if (waveFilter === 'w1_2' && mt.prNumber > 20) return false;
      if (waveFilter === 'w3_5' && (mt.prNumber < 21 || mt.prNumber > 24)) return false;
      if (waveFilter === 'w6_10' && mt.prNumber < 25) return false;
      if (!q) return true;
      return (
        mt.botCode.toLowerCase().includes(q) ||
        mt.title.toLowerCase().includes(q) ||
        mt.dataBinding.toLowerCase().includes(q) ||
        mt.miniSteps.some((s) => s.label.toLowerCase().includes(q))
      );
    });
  }, [microTasks, division, waveFilter, search]);

  const filteredBots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bots.filter((b) => {
      const divOk = division === 'All' || b.division === division;
      const qOk =
        !q ||
        b.code.toLowerCase().includes(q) ||
        b.responsibility.toLowerCase().includes(q) ||
        b.division.toLowerCase().includes(q);
      return divOk && qOk;
    });
  }, [bots, division, search]);

  const selectedBotTasks = useMemo(
    () => microTasks.filter((m) => m.botCode === selectedBot.code),
    [microTasks, selectedBot.code]
  );

  const latestIncident = incidents[0];

  return (
    <div className="space-y-6">
      {/* Top Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('rollout')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'rollout'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Micro & Mini-Task Rollout ({rolloutStats.doneMini}/{rolloutStats.totalMini})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('registry')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'registry'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            49-Bot Registry & Contracts
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('healer')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'healer'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Self-Healing & Boundaries ({incidents.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'audit'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Independent Audit Gate ({verifiedAuditIds.length}/12)
          </button>
        </div>

        {activeTab === 'rollout' && (
          <button
            type="button"
            onClick={() => onDispatchDivisionRollout(division)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              Dispatch {division === 'All' ? 'All Safe Micro-Tasks' : division}
            </span>
          </button>
        )}
      </div>

      {/* TAB 1: MICRO & MINI-TASK ROLLOUT PIPELINE */}
      {activeTab === 'rollout' && (
        <div className="space-y-6">
          {/* 4-Column Rollout KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">UI Roadmap Micro-Tasks</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {rolloutStats.verifiedTasks}{' '}
                <span className="text-sm font-normal text-slate-500">/ {microTasks.length}</span>
              </p>
              <p className="text-xs text-slate-500">
                main (119c1c4): 123 tests (PR #21–#22) · PR #23+ planned
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Roadmap Mini-Steps</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {rolloutStats.doneMini}{' '}
                <span className="text-sm font-normal text-slate-500">/ {rolloutStats.totalMini}</span>
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Waves 6–10 (FIN-01–14) pending bridge/* pytest
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Enforced Human Gates</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                {rolloutStats.humanGates}
              </p>
              <p className="text-xs text-slate-500">
                human_approved_to_send = false · ads_enabled = false
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Loaded CSV Properties</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {catalogCounts.totalProperties.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                1,080 deduped (20 atolls) · 1,813 registry · {interceptedLeadsCount} leads
              </p>
            </div>
          </section>

          {/* Filter Toolbar */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by bot code (RESORT-01, RATE-05, SALES-07, FIN-01) or mini-task..."
                  aria-label="Filter micro-tasks"
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    ['all', 'All Waves'],
                    ['w1_2', 'Waves 1–2'],
                    ['w3_5', 'Waves 3–5'],
                    ['w6_10', 'Waves 6–10'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setWaveFilter(k)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      waveFilter === k
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {DIVISIONS.map((div) => (
                <button
                  key={div}
                  type="button"
                  onClick={() => setDivision(div)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    division === div
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {div === 'All' ? `All Divisions (${microTasks.length})` : div}
                </button>
              ))}
            </div>
          </section>

          {/* Micro-Task & Mini-Step Rollout Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredMicroTasks.map((mt) => {
              const doneSteps = mt.miniSteps.filter((s) => s.done).length;
              return (
                <article
                  key={mt.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="space-y-1 min-w-0">
                        <p className="font-mono text-xs text-teal-800 font-semibold">
                          {mt.botCode} · {mt.id} · {mt.wave} · PR #{mt.prNumber}
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                          {mt.title}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {mt.division} · Binding: <span className="font-mono text-slate-700">{mt.dataBinding}</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-xs font-semibold whitespace-nowrap ${
                            mt.status === 'Verified'
                              ? 'text-emerald-700'
                              : mt.status === 'Human Gate'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {mt.status}
                        </p>
                        <p className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
                          {doneSteps}/{mt.miniSteps.length} mini-steps
                        </p>
                      </div>
                    </div>

                    {/* Atomic Mini-Task Steps */}
                    <ul className="space-y-2">
                      {mt.miniSteps.map((step) => (
                        <li key={step.id}>
                          <button
                            type="button"
                            onClick={() => onToggleMiniStep(mt.id, step.id)}
                            className="w-full text-left flex items-start gap-2.5 text-xs group"
                          >
                            {step.done ? (
                              <CheckSquare className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400 group-hover:text-teal-800 shrink-0 mt-0.5" />
                            )}
                            <span
                              className={`flex-1 leading-relaxed ${
                                step.done ? 'text-slate-600' : 'text-slate-900 font-medium'
                              }`}
                            >
                              {step.label}
                              {step.guard && (
                                <span className="ml-1.5 font-mono text-[11px] text-amber-800">
                                  [{step.guard}]
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Footer Evidence & Dispatch Button */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1">
                      {mt.lastEvidence ? (
                        <p className="text-[11px] text-slate-500 truncate" title={mt.lastEvidence}>
                          {mt.lastRunAt ? `${mt.lastRunAt} · ` : ''}
                          {mt.lastEvidence}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400">
                          Awaiting worker dispatch via JEV-DISPATCHER
                        </p>
                      )}
                    </div>

                    {mt.humanGateRequired && mt.status !== 'Verified' ? (
                      <button
                        type="button"
                        onClick={() => onRunMicroTask(mt.id, true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Human Approve & Verify</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRunMicroTask(mt.id, false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        <span>{mt.status === 'Verified' ? 'Re-Verify' : 'Run Bot Task'}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: 49-BOT HIERARCHICAL REGISTRY & CONTRACT INSPECTOR */}
      {activeTab === 'registry' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-6 border-b border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    JEV Nano Bot Registry ({bots.length} Specialized Agents)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hierarchical five-division workforce · Zero bots permitted to authorize financial execution
                  </p>
                </div>
                <div className="relative w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search bot code or skill..."
                    aria-label="Search bot code or skill"
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {DIVISIONS.map((div) => (
                  <button
                    key={div}
                    type="button"
                    onClick={() => setDivision(div)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      division === div
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {div === 'All' ? `All (${bots.length})` : div}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="py-3 px-5">Bot Code</th>
                    <th className="py-3 px-3">Division & Skill</th>
                    <th className="py-3 px-3 text-right">Completed</th>
                    <th className="py-3 px-5 text-right">Fund Auth</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredBots.map((bot) => {
                    const isSelected = selectedBot.code === bot.code;
                    return (
                      <tr
                        key={bot.code}
                        onClick={() => setSelectedBotCode(bot.code)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {bot.code}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-medium text-slate-900">{bot.responsibility}</p>
                          <p className="text-xs text-slate-500">{bot.division}</p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {bot.tasksCompleted}
                        </td>
                        <td className="py-3 px-5 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                          Denied
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Bot Contract Inspector */}
          <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="space-y-1 pb-4 border-b border-slate-200">
              <p className="text-xs text-teal-800 font-medium">{selectedBot.division}</p>
              <h3 className="text-xl font-bold font-mono text-slate-900">
                {selectedBot.code}
              </h3>
              <p className="text-sm text-slate-700">{selectedBot.responsibility}</p>
            </div>

            <dl className="space-y-4 text-xs">
              <div>
                <dt className="font-medium text-slate-500">Input Contract</dt>
                <dd className="font-mono text-slate-900 mt-1 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  {selectedBot.inputContract}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-500">Output Schema</dt>
                <dd className="font-mono text-slate-900 mt-1 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  {selectedBot.outputSchema}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-500">Permission Scope</dt>
                <dd className="text-slate-800 mt-1 leading-relaxed">
                  {selectedBot.permissions}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-500">Retry & Quarantine Policy</dt>
                <dd className="text-slate-800 mt-1 leading-relaxed">
                  {selectedBot.retryPolicy}
                </dd>
              </div>
            </dl>

            {selectedBotTasks.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-2 text-xs">
                <p className="font-medium text-slate-700 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-teal-800" />
                  <span>Assigned Rollout Micro-Tasks ({selectedBotTasks.length})</span>
                </p>
                {selectedBotTasks.map((mt) => (
                  <div
                    key={mt.id}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{mt.title}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {mt.id} · {mt.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRunMicroTask(mt.id, mt.humanGateRequired)}
                      className="text-xs font-medium text-teal-800 hover:underline shrink-0"
                    >
                      Run
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex items-center gap-2 text-xs text-emerald-800">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Financial Authorization Lock:{' '}
                <strong className="font-mono">canAuthorizeFunds = false</strong>
              </span>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: SELF-HEALING & POLICY BOUNDARIES */}
      {activeTab === 'healer' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h2 className="text-base font-semibold text-slate-900">
                JEV-HEALER Self-Healing Lifecycle & Policy Boundaries (PR #24)
              </h2>
              <p className="text-xs text-slate-600">
                Bots recover transient worker or data-freshness faults across six auditable stages,
                but are strictly barred from silently modifying tax rules, approved supplier rates,
                ledger entries, security policies, or financial authorization limits.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onTriggerHealingScenario('transient')}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Simulate API Timeout Recovery
              </button>
              <button
                type="button"
                onClick={() => onTriggerHealingScenario('stale_rate')}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Simulate Stale Rate Quarantine
              </button>
              <button
                type="button"
                onClick={() => onTriggerHealingScenario('ledger_mutation')}
                className="px-3.5 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
              >
                Test Financial Boundary Block
              </button>
            </div>
          </div>

          {/* 6-Stage Lifecycle Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100">
            {PHASES.map((phase, idx) => (
              <div key={phase} className="py-2.5 px-3 rounded-lg bg-slate-50 border border-slate-200">
                <p className="font-mono text-[11px] text-slate-400">0{idx + 1}</p>
                <p className="text-xs font-semibold text-slate-900 mt-0.5">{phase}</p>
              </div>
            ))}
          </div>

          {/* Recent Self-Healing Incidents */}
          {latestIncident && (
            <div className="pt-2 space-y-2">
              <p className="text-xs font-medium text-slate-500">
                Auditable Recovery & Boundary Incident Log ({incidents.length})
              </p>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="p-3.5 bg-white flex flex-wrap items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 max-w-3xl">
                      <div className="flex items-center gap-2">
                        {inc.boundaryBlocked ? (
                          <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
                        ) : (
                          <Wrench className="w-4 h-4 text-teal-800 shrink-0" />
                        )}
                        <span className="font-semibold text-slate-900">{inc.title}</span>
                        <span className="font-mono text-slate-400">
                          · {inc.id} · {inc.botCode}
                        </span>
                      </div>
                      <p className="text-slate-600 pl-6">
                        Diagnosis: {inc.diagnosis} — {inc.actionTaken}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-medium ${
                          inc.boundaryBlocked ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {inc.boundaryBlocked
                          ? 'Boundary Enforced · Human Escalated'
                          : `Recovered · ${inc.phaseReached}`}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400 mt-0.5">
                        {inc.timestamp}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: INDEPENDENT PRODUCTION ACCEPTANCE AUDIT (0/12 BASELINE, PR #33–#37) */}
      {activeTab === 'audit' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Independent Production Acceptance Tests (PR #33–#37)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Proposed end-to-end tests starting at 0/12 — mark complete only after real
                  transaction validation, never self-reported UI status.
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-amber-800">
                {verifiedAuditIds.length}/12 Executed
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {INDEPENDENT_ACCEPTANCE_TESTS.map((test) => {
                const passed = verifiedAuditIds.includes(test.id);
                return (
                  <div
                    key={test.id}
                    className="p-4 flex items-start justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-[11px] font-mono text-slate-500">
                        {test.id} · {test.area} · {test.pr}
                      </p>
                      <p className="text-xs text-slate-900 leading-relaxed">{test.check}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setVerifiedAuditIds((prev) =>
                          prev.includes(test.id)
                            ? prev.filter((id) => id !== test.id)
                            : [...prev, test.id]
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
                        passed
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {passed ? 'Evidence Recorded' : 'Pending Test'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-slate-900">
                MIRA Tax &amp; Compliance Engine (PR #33)
              </h3>
              <div className="space-y-2 text-slate-600 leading-relaxed">
                <p>
                  · <span className="font-medium text-slate-900">Property-Specific Green Tax:</span>{' '}
                  Resorts, &gt;50-room hotels/guesthouses, and uninhabited-island properties = $12 /
                  guest / 24h; inhabited-island establishments with ≤50 rooms = $6; infants under 2
                  at check-in = exempt ($0).
                </p>
                <p>
                  · <span className="font-medium text-slate-900">17% TGST &amp; Display:</span>{' '}
                  Effective from 1 July 2025; configurable by supplier/establishment with
                  GST-inclusive pricing display.
                </p>
                <p>
                  ·{' '}
                  <span className="font-medium text-slate-900">
                    Eighth GST Amendment (1 Oct 2026):
                  </span>{' '}
                  Flags offshore booking platforms and foreign tour operators/agents for
                  tax-residency &amp; supply-chain assessment.
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-slate-900">
                9 Proposed Capabilities Within the 49-Bot Workforce
              </h3>
              <div className="divide-y divide-slate-100">
                {PROPOSED_BOT_CAPABILITIES.map((cap) => (
                  <div key={cap.code} className="py-2 flex items-start gap-2.5">
                    <span className="font-mono font-semibold text-teal-800 w-16 shrink-0">
                      {cap.code}
                    </span>
                    <span className="text-slate-700">{cap.scope}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
