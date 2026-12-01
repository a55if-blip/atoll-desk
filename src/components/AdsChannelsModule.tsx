import React, { useEffect, useMemo, useState } from 'react';
import { ValidatedForm } from './ValidatedForm';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  Plus,
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  Globe,
  Mail,
  MessageSquare,
  X,
  ExternalLink,
  Terminal,
  GitBranch,
} from 'lucide-react';
import {
  ChannelConnection,
  ExtractedPlaybookJson,
  InterceptedLead,
  MealPlan,
  Property,
  RateRecord,
  ResortAdCampaign,
  SalesPlaybookPattern,
} from '../types/atoll';
import { ADS_DAILY_BUDGET_CAP_USD, ADS_ALLOWED_BIDDING_STRATEGY } from '../server/adsPolicy';
import {
  COUNTRY_SEND_WINDOWS,
  buildGuestQuotationDraft,
  calculateCompetitiveMarginFloorQuote,
  calculateMaldivesStayQuote,
  formatUsd,
  generateResortKeywordGroups,
  slugifyResortSubdomain,
  validateAdKeywordPolicy,
} from '../engine/atollEngine';

interface AdsChannelsModuleProps {
  properties: Property[];
  rates: RateRecord[];
  campaigns: ResortAdCampaign[];
  channels: ChannelConnection[];
  playbook: SalesPlaybookPattern[];
  extractedPlaybook: ExtractedPlaybookJson | null;
  interceptedLeads: InterceptedLead[];
  initialSubTab?: 'ads' | 'channels' | 'playbook' | null;
  onClearInitialSubTab?: () => void;
  onCreateCampaign: (campaign: ResortAdCampaign) => void;
  onToggleCampaignStatus: (campaignId: string) => void;
  onLogDraftGenerated: (summary: string) => void;
}

const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "aistudio-project-bridge": {
      "command": "python3",
      "args": ["$HOME/.local/share/atoll-desk-mcp/aistudio_bridge_mcp.py"]
    },
    "jev-nano-aistudio-collab": {
      "command": "python3",
      "args": ["$HOME/.local/share/atoll-desk-mcp/jev_nano_aistudio_mcp.py"],
      "env": {
        "JEV_MCP_STATE_DIR": "$HOME/.local/share/atoll-desk-mcp"
      }
    }
  }
}`;

const PROJECT_BRIDGE_TOOLS = [
  { name: 'aistudio_list_projects', desc: 'List registered AI Studio Build applets & local repos' },
  { name: 'aistudio_register_project', desc: 'Register/update Applet ID, Cloud project, and GitHub repo' },
  { name: 'aistudio_get_sync_plan', desc: 'Compute 2-way sync plan for Atoll Desk & local checkout' },
  { name: 'aistudio_import_zip_to_local', desc: 'Import exported AI Studio ZIP snapshot offline into local repo' },
  { name: 'aistudio_inspect_local_build', desc: 'Inspect local repo state, git status --short --branch & recent commits' },
  { name: 'aistudio_generate_antigravity_handoff', desc: 'Generate handoff manifest for Atoll_Desk_Antigravity_Handoff' },
  { name: 'aistudio_export_bridge_manifest', desc: 'Export pre-seeded bridge manifest (3ca8daf3-317a-4185-87a2-832a64a8499a)' },
];

const JEV_COLLAB_TOOLS = [
  { name: 'jev_list_collab_state', desc: 'List linked AI Studio projects, staged research briefs & NotebookLM mappings' },
  { name: 'jev_link_aistudio_project', desc: 'Map Applet ID, GitHub repo, local path & NotebookLM resource ID' },
  { name: 'jev_stage_research_brief', desc: 'Stage PII-scrubbed brief (SHA-256 + raw_contact_persisted=false)' },
  { name: 'jev_build_aistudio_prompt', desc: 'Build self-contained AI Studio collaboration packet from staged brief' },
  { name: 'jev_export_handoff_manifest', desc: 'Write .jev-aistudio-handoff.json into local repo (refuses main/master)' },
  { name: 'jev_ingest_aistudio_zip', desc: 'Dry-run or safely extract AI Studio ZIP (blocks .git/.env & zip-slip)' },
  { name: 'jev_verify_repo_gate', desc: 'Check feature branch isolation, Alembic single-head linearity & pytest' },
];

const ANTIGRAVITY_BRIDGE_EXTENSIONS = [
  {
    step: '01. Inspect Antigravity + Local Repo State',
    cmd: 'git status --short --branch && git log -n 5 --oneline',
    detail: 'Reads Antigravity scratch/handoff path alongside local repo branch & commit status (main baseline 119c1c4).',
  },
  {
    step: '02. Stage & Reconcile on bridge/ag-pr*',
    cmd: 'git checkout -b bridge/ag-pr22-availability-hardening',
    detail: 'Reconciles Antigravity + PR #22 (D1–D11) while enforcing MV-TAX-2025-V1, RATE_TTL_DAYS = 14, Unknown default availability, raw_contact_persisted = false, human_approved_to_send = false, ads_enabled = false.',
  },
  {
    step: '03. Run Tests, Alembic Linearity & Gated Merge Prep',
    cmd: '.venv/bin/alembic heads && .venv/bin/python -m pytest -q --maxfail=1',
    detail: 'Verifies single-head Alembic linearity and green pytest before any explicit human approval to merge into main.',
  },
];

export function AdsChannelsModule({
  properties,
  rates,
  campaigns,
  channels,
  playbook,
  extractedPlaybook,
  interceptedLeads,
  initialSubTab,
  onClearInitialSubTab,
  onCreateCampaign,
  onToggleCampaignStatus,
  onLogDraftGenerated,
}: AdsChannelsModuleProps) {
  const [subTab, setSubTab] = useState<'ads' | 'channels' | 'playbook'>(
    initialSubTab || 'ads'
  );
  const [copiedBridgeConfig, setCopiedBridgeConfig] = useState(false);
  const [copiedBridgePrompt, setCopiedBridgePrompt] = useState(false);
  const [bridgeBranchSuffix, setBridgeBranchSuffix] = useState('ag-pr22-availability-hardening');

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
      onClearInitialSubTab?.();
    }

  }, [initialSubTab, onClearInitialSubTab]);

  useEffect(() => {
    if (subTab !== 'ads') return;
    let active = true;
    let loadedUid = '';
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setGoogleAdsReport({ status: 'sign_in_required', campaigns: [] });
        setYandexAdsReport({ status: 'sign_in_required', campaigns: [] });
        setProviderReportsLoading(false);
        return;
      }
      if (loadedUid === user.uid) return;
      loadedUid = user.uid;
      setProviderReportsLoading(true);
      void user.getIdToken().then(async (token) => {
        const loadReport = async (path: string) => {
          try {
            const response = await fetch(path, {
              method: 'GET',
              cache: 'no-store',
              headers: { Authorization: 'Bearer ' + token },
            });
            const payload = await response.json().catch(() => ({}));
            return response.status === 202
              ? { ...payload, status: 'pending' }
              : response.ok ? payload : { ...payload, status: payload.status || 'unavailable' };
          } catch {
            return { status: 'unavailable', campaigns: [] };
          }
        };
        const [google, yandex] = await Promise.all([
          loadReport('/api/platform/ads/google/campaigns'),
          loadReport('/api/platform/ads/yandex/campaigns'),
        ]);
        if (active && auth.currentUser?.uid === user.uid) {
          setGoogleAdsReport(google);
          setYandexAdsReport(yandex);
        }
      }).catch(() => {
        if (active && auth.currentUser?.uid === user.uid) {
          setGoogleAdsReport({ status: 'unavailable', campaigns: [] });
          setYandexAdsReport({ status: 'unavailable', campaigns: [] });
        }
      }).finally(() => {
        if (active && auth.currentUser?.uid === user.uid) setProviderReportsLoading(false);
      });
    });
    return () => { active = false; unsubscribe(); };
  }, [subTab]);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    campaigns[0]?.id || ''
  );
  const [customGreeting, setCustomGreeting] = useState<string>('');
  const [targetMarketCountry, setTargetMarketCountry] = useState<string>('United Kingdom');
  const adsEnabled = false; // Platform safety lock: no local UI control may enable live spend.
  const [adsLockNotice, setAdsLockNotice] = useState<string | null>(null);
  const [googleAdsReport, setGoogleAdsReport] = useState<any>(null);
  const [yandexAdsReport, setYandexAdsReport] = useState<any>(null);
  const [providerReportsLoading, setProviderReportsLoading] = useState(false);

  // Add Resort Campaign Form
  const [showAddCampaign, setShowAddCampaign] = useState(false);
  const [newCampPropId, setNewCampPropId] = useState(properties[0]?.id || '');
  const [newCampMarkets, setNewCampMarkets] = useState(
    'United Kingdom (London), Germany (Munich), UAE (Dubai)'
  );

  // Keyword Policy Validator
  const [policyKeyword, setPolicyKeyword] = useState('maldives luxury resorts');
  const activeCampaign =
    campaigns.find((c) => c.id === selectedCampaignId) || campaigns[0];
  const policyVerdict = useMemo(
    () =>
      validateAdKeywordPolicy(
        policyKeyword,
        activeCampaign?.resortName || 'One&Only Reethi Rah'
      ),
    [policyKeyword, activeCampaign?.resortName]
  );

  // Draft Quotation Previewer State
  const [draftGuest, setDraftGuest] = useState('Elena Lindqvist');
  const [draftPropId, setDraftPropId] = useState('prop-reethirah');
  const draftProp =
    properties.find((p) => p.id === draftPropId) || properties[0];
  const [draftRoomId, setDraftRoomId] = useState(draftProp.rooms[0].id);
  const draftRoom =
    draftProp.rooms.find((r) => r.id === draftRoomId) || draftProp.rooms[0];
  const [draftCheckIn, setDraftCheckIn] = useState('2026-12-10');
  const [draftNights, setDraftNights] = useState(5);
  const [draftMeal, setDraftMeal] = useState<MealPlan>('HB');
  const [draftTone, setDraftTone] = useState<'detailed' | 'concise'>('detailed');
  const [applyNinePct, setApplyNinePct] = useState(true);
  const [comparablePriceInput, setComparablePriceInput] = useState('24500');
  const [minMarginInput, setMinMarginInput] = useState('1600');
  const [copied, setCopied] = useState(false);

  // Aggregate Google Ads KPIs
  const adTotals = useMemo(() => {
    let spend = 0;
    let clicks = 0;
    let enquiries = 0;
    let qualified = 0;
    let bookings = 0;
    let revenue = 0;
    for (const c of campaigns) {
      for (const g of c.groups) {
        spend += g.spendUsd;
        clicks += g.clicks;
        enquiries += g.enquiries;
        qualified += g.qualifiedLeads;
        bookings += g.bookings;
        revenue += g.revenueUsd;
      }
    }
    return {
      spend,
      clicks,
      enquiries,
      qualified,
      bookings,
      revenue,
      cpl: qualified > 0 ? spend / qualified : 0,
      cpb: bookings > 0 ? spend / bookings : 0,
    };
  }, [campaigns]);

  // Draft calculation using verified tariff + margin floor engine
  const verifiedRate = rates.find(
    (r) =>
      r.propertyId === draftProp.id &&
      r.roomCategoryId === draftRoom.id &&
      r.status === 'VERIFIED'
  );
  const stayQuote =
    verifiedRate && verifiedRate.rateUsd
      ? calculateMaldivesStayQuote({
          property: draftProp,
          nightlyBaseUsd: verifiedRate.rateUsd,
          mealPlan: draftMeal,
          mealSupplementPerPaxNightUsd: draftRoom.mealPlanRatesUsd[draftMeal],
          nights: draftNights,
          adults: 2,
          children: 0,
        })
      : null;

  const competitivePricing = useMemo(() => {
    const supplierCost = stayQuote?.supplierNetUsd ?? 15000;
    const comparable = parseFloat(comparablePriceInput) || (stayQuote?.guestTotalUsd ?? 18000);
    const minMargin = parseFloat(minMarginInput) || 1200;
    return calculateCompetitiveMarginFloorQuote({
      lowestComparableUsd: comparable,
      supplierCostUsd: supplierCost,
      minimumMarginUsd: minMargin,
      applyNinePctBenchmark: applyNinePct,
    });
  }, [stayQuote, comparablePriceInput, minMarginInput, applyNinePct]);

  const checkOutDate = useMemo(() => {
    const start = new Date(`${draftCheckIn}T00:00:00Z`);
    const end = new Date(start.getTime() + draftNights * 86400000);
    return Number.isNaN(end.getTime()) ? '2026-12-15' : end.toISOString().slice(0, 10);
  }, [draftCheckIn, draftNights]);

  const generatedDraft = useMemo(() => {
    const base = buildGuestQuotationDraft({
      guestName: draftGuest,
      resortName: draftProp.name,
      villaCategory: draftRoom.name,
      checkIn: draftCheckIn,
      checkOut: checkOutDate,
      mealPlan: draftMeal,
      transferType: draftProp.transferType,
      totalUsd: competitivePricing.finalQuoteUsd,
      tone: draftTone,
    });
    if (!customGreeting.trim()) return base;
    return `${customGreeting.trim()}\n\n${base.replace(/^Dear [^\n]+\n\n/, '')}`;
  }, [
    draftGuest,
    draftProp,
    draftRoom,
    draftCheckIn,
    checkOutDate,
    draftMeal,
    competitivePricing.finalQuoteUsd,
    draftTone,
    customGreeting,
  ]);

  const lidStats = useMemo(() => {
    const totalLid = interceptedLeads.filter((l) => l.jid.endsWith('@lid')).length;
    const unresolvedNumeric = interceptedLeads.filter((l) => /^\d+$/.test(l.name.trim())).length;
    return { totalLid, unresolvedNumeric };
  }, [interceptedLeads]);

  const handleAddCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    const prop = properties.find((p) => p.id === newCampPropId);
    if (!prop) return;
    const newCamp: ResortAdCampaign = {
      id: `ADS-${String(campaigns.length + 1).padStart(2, '0')}`,
      propertyId: prop.id,
      resortName: prop.name,
      subdomainUrl: slugifyResortSubdomain(prop.name),
      targetMarkets: newCampMarkets
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      negativeKeywords: [
        'maldives luxury resorts',
        'maldives villas',
        'best maldives hotels',
        'maldives holiday',
        'cheap maldives',
      ],
      status: 'Draft',
      groups: generateResortKeywordGroups(prop.name),
    };
    onCreateCampaign(newCamp);
    setSelectedCampaignId(newCamp.id);
    setShowAddCampaign(false);
  };

  const handleCopyDraft = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(generatedDraft).catch(() => {});
    }
    setCopied(true);
    onLogDraftGenerated(
      `Prepared Draft Quotation for ${draftGuest} (${draftProp.name}, ${formatUsd(competitivePricing.finalQuoteUsd)}) — human approval required before sending.`
    );
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['ads', 'Google Ads (Reservationsandsales.com)'],
              ['channels', 'Dual-Gmail & WhatsApp Channels'],
              ['playbook', 'WhatsApp Sales Playbook & Drafts'],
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

        {subTab === 'ads' && (
          <div className="flex flex-wrap items-center gap-3">
            <span aria-disabled="true" title="Live spend can only be unlocked by a separately approved server-side release" className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-mono font-medium whitespace-nowrap shrink-0">
              ads_enabled = false (PAUSED Lock)
            </span>
            <button
              type="button"
              onClick={() => setShowAddCampaign((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Generate Draft Campaign</span>
            </button>
          </div>
        )}
      </div>

      {adsLockNotice && subTab === 'ads' && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center justify-between gap-3">
          <span>{adsLockNotice}</span>
          <button
            type="button"
            onClick={() => setAdsLockNotice(null)}
            className="text-amber-800 font-medium hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: GOOGLE ADS RESORT-NAME INTENT */}
      {subTab === 'ads' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
            <p className="font-semibold">Strict advertising policy · provider changes locked</p>
            <p>Maximum budget: ${ADS_DAILY_BUDGET_CAP_USD} USD per property per day. This is a ceiling, not a spend target; unused budget stays unused.</p>
            <p>Only automated bidding optimization ({ADS_ALLOWED_BIDDING_STRATEGY.replaceAll('_', ' ')}) is permitted. Google/Yandex auto-apply, budget edits, keyword or targeting changes, ad/asset edits, campaign creation and status changes require your explicit approval.</p>
            <p>Provider integrations are currently read-only. This policy display is not proof of a provider-side hard daily spend stop; that requires a separately approved and verified control integration.</p>
            <p>Local campaign/KPI cards are sample previews; provider panels fetch read-only reports only when credentials are configured.</p>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {[
              { title: 'Google Ads', report: googleAdsReport },
              { title: 'Yandex Direct', report: yandexAdsReport },
            ].map(({ title, report }) => {
              const rows = Array.isArray(report?.campaigns) ? report.campaigns : [];
              const impressions = rows.reduce((sum: number, row: any) => sum + Number(row.impressions || 0), 0);
              const clicks = rows.reduce((sum: number, row: any) => sum + Number(row.clicks || 0), 0);
              const cost = rows.reduce((sum: number, row: any) => sum + Number(row.cost || 0), 0);
              const conversionsKnown = rows.length > 0 && rows.every((row: any) => row.conversions !== null && row.conversions !== undefined);
              const conversions = conversionsKnown ? rows.reduce((sum: number, row: any) => sum + Number(row.conversions || 0), 0) : null;
              const conversionValueKnown = rows.length > 0 && rows.every((row: any) => row.conversionValue !== null && row.conversionValue !== undefined);
              const conversionValue = conversionValueKnown ? rows.reduce((sum: number, row: any) => sum + Number(row.conversionValue || 0), 0) : null;
              const status = providerReportsLoading ? 'Loading read-only report…'
                : report?.status === 'not_configured' ? 'Credentials not configured'
                : report?.status === 'auth_failed' ? 'Provider authorization failed'
                : report?.status === 'pending' ? 'Report queued by provider'
                : report?.status === 'sign_in_required' ? 'Platform owner sign-in required'
                : report?.status === 'unavailable' ? 'Provider unavailable'
                : rows.length ? 'Connected · read-only' : 'No campaign rows returned';
              const currency = report?.currencyCode;
              const costLabel = currency && /^[A-Z]{3}$/.test(currency)
                ? new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cost)
                : cost.toFixed(2) + ' account currency';
              return <div key={title} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-900">{title} · provider report</h3><span className="rounded-full border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600">READ ONLY</span></div>
                <p className="mt-1 text-xs text-slate-500">{status}</p>
                {rows.length > 0 && <>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div><p className="text-[10px] text-slate-500">Impressions</p><p className="text-sm font-semibold">{impressions.toLocaleString()}</p></div>
                    <div><p className="text-[10px] text-slate-500">Clicks</p><p className="text-sm font-semibold">{clicks.toLocaleString()}</p></div>
                    <div><p className="text-[10px] text-slate-500">Spend</p><p className="text-sm font-semibold">{costLabel}</p></div>
                    <div><p className="text-[10px] text-slate-500">Conversions</p><p className="text-sm font-semibold">{conversions === null ? 'Not reported' : conversions.toLocaleString()}</p></div>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">Conversion value: {conversionValue === null ? 'Not reported' : currency && /^[A-Z]{3}$/.test(currency) ? new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(conversionValue) : conversionValue.toFixed(2) + ' account currency'}</p>
                  <div className="mt-3 space-y-1">{rows.slice(0, 4).map((row: any) => <div key={row.campaignId} className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs"><span className="min-w-0 truncate">{row.campaignName}</span><span className="shrink-0 text-slate-500">{Number(row.clicks || 0).toLocaleString()} clicks</span></div>)}</div>
                  <p className="mt-2 text-[10px] text-slate-400">Fetched {report.fetchedAt ? new Date(report.fetchedAt).toLocaleString() : 'just now'}</p>
                </>}
              </div>;
            })}
          </div>
          {/* 4-column Funnel KPIs */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Portfolio Ad Spend</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {formatUsd(adTotals.spend)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {adTotals.clicks.toLocaleString()} clicks · {campaigns.length} resort subdomains
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Cost per Qualified Lead</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {formatUsd(adTotals.cpl)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {adTotals.qualified} qualified / {adTotals.enquiries} enquiries
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Cost per Confirmed Booking</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {formatUsd(adTotals.cpb)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {adTotals.bookings} confirmed resort bookings
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Attributed Booking Revenue</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {formatUsd(adTotals.revenue)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                ROAS {adTotals.spend > 0 ? (adTotals.revenue / adTotals.spend).toFixed(1) : '0.0'}x · Resort-name only
              </p>
            </div>
          </section>

          {/* Add Resort Campaign Drawer */}
          {showAddCampaign && (
            <section className="bg-white border border-slate-300 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Generate 5-Group Resort-Name Campaign
                  </h3>
                  <p className="text-xs text-slate-500">
                    Automatically creates the 5 exact/phrase keyword groups, negative generic exclusions, and dedicated Reservationsandsales.com subdomain.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddCampaign(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                  aria-label="Close campaign builder"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ValidatedForm onSubmit={handleAddCampaign} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Select Resort</span>
                  <select
                    value={newCampPropId}
                    onChange={(e) => setNewCampPropId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Target Source Markets & Cities</span>
                  <input
                    type="text"
                    value={newCampMarkets}
                    onChange={(e) => setNewCampMarkets(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </label>
                <div className="flex items-end justify-end">
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800"
                  >
                    Create Draft Campaign
                  </button>
                </div>
              </ValidatedForm>
            </section>
          )}

          {/* Campaign List + 5-Group Keyword Matrix */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Resort Subdomain Campaigns
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Strict isolation per resort · No generic Maldives keywords
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {campaigns.map((camp) => {
                  const campRev = camp.groups.reduce((s, g) => s + g.revenueUsd, 0);
                  const campSpend = camp.groups.reduce((s, g) => s + g.spendUsd, 0);
                  const active = activeCampaign?.id === camp.id;
                  return (
                    <div
                      key={camp.id}
                      onClick={() => setSelectedCampaignId(camp.id)}
                      className={`p-5 cursor-pointer transition-colors space-y-1.5 ${
                        active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-sm text-slate-900">
                          {camp.resortName}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!adsEnabled && camp.status !== 'Active') {
                              setAdsLockNotice(
                                `Blocked activation of ${camp.resortName}: global ads_enabled = false safety lock is active. Unlock ads_enabled before enabling live spend.`
                              );
                              return;
                            }
                            onToggleCampaignStatus(camp.id);
                          }}
                          className={`text-xs font-medium ${
                            camp.status === 'Active'
                              ? 'text-emerald-700'
                              : camp.status === 'Draft'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {camp.status}
                        </button>
                      </div>
                      <p className="font-mono text-[11px] text-teal-800 truncate flex items-center gap-1">
                        <Globe className="w-3 h-3 shrink-0" />
                        <span>{camp.subdomainUrl}</span>
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Spend {formatUsd(campSpend)} · Revenue {formatUsd(campRev)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {activeCampaign && (
              <section className="xl:col-span-8 space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-6 border-b border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-slate-900">
                        {activeCampaign.resortName} — 5 Keyword Group Funnel
                      </h2>
                      <span className="font-mono text-xs text-teal-800">
                        {activeCampaign.subdomainUrl}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Source Markets: {activeCampaign.targetMarkets.join(' · ')}
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-3 px-5">Keyword Group & Match</th>
                          <th className="py-3 px-3 text-right">Spend</th>
                          <th className="py-3 px-3 text-right">Clicks</th>
                          <th className="py-3 px-3 text-right">Qual. Leads</th>
                          <th className="py-3 px-3 text-right">Bookings</th>
                          <th className="py-3 px-5 text-right">Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {activeCampaign.groups.map((g) => (
                          <tr key={g.groupLabel} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-5">
                              <p className="font-medium text-slate-900">{g.groupLabel}</p>
                              <p className="font-mono text-xs text-slate-600 mt-0.5">
                                {g.pattern}{' '}
                                <span className="text-slate-400">· {g.matchType}</span>
                              </p>
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                              {formatUsd(g.spendUsd)}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-700">
                              {g.clicks}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs text-slate-900">
                              {g.qualifiedLeads}{' '}
                              <span className="text-slate-400">/ {g.enquiries}</span>
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                              {g.bookings}
                            </td>
                            <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                              {formatUsd(g.revenueUsd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="p-5 bg-slate-50 border-t border-slate-200 text-xs text-slate-600">
                    <span className="font-medium text-slate-800">Active Negative Exclusions: </span>
                    <span className="font-mono">
                      {activeCampaign.negativeKeywords.join(' · ')}
                    </span>
                  </div>
                </div>

                {/* Live Keyword Policy Guard */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Resort-Name Intent Policy Validator
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Deterministically blocks generic Maldives search queries and verifies resort-name compliance
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={policyKeyword}
                      onChange={(e) => setPolicyKeyword(e.target.value)}
                      placeholder="Test a candidate keyword..."
                      aria-label="Test candidate keyword"
                      className="flex-1 min-w-[240px] h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setPolicyKeyword('maldives luxury resorts')}
                      className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
                    >
                      Test Generic Block
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPolicyKeyword(
                          `"${activeCampaign.resortName.toLowerCase().replace(/\s+maldives$/i, '')} offers"`
                        )
                      }
                      className="px-3 py-2 text-xs text-teal-800 font-medium hover:underline"
                    >
                      Test Valid Offers Term
                    </button>
                  </div>
                  <div
                    className={`p-3.5 rounded-lg border text-xs flex items-center gap-2 ${
                      policyVerdict.allowed
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {policyVerdict.allowed ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
                    )}
                    <span>{policyVerdict.reason}</span>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: DUAL-GMAIL & WHATSAPP CHANNELS */}
      {subTab === 'channels' && (
        <div className="space-y-6">
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {channels.map((ch) => (
              <article
                key={ch.id}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                      {ch.channel.includes('Gmail') ? (
                        <Mail className="w-3.5 h-3.5 text-teal-800" />
                      ) : (
                        <MessageSquare className="w-3.5 h-3.5 text-teal-800" />
                      )}
                      <span>{ch.channel}</span>
                    </p>
                    <h3 className="text-base font-semibold font-mono text-slate-900">
                      {ch.identifier}
                    </h3>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      ch.status === 'Active'
                        ? 'text-emerald-700'
                        : ch.status === 'Migration Planned'
                        ? 'text-teal-800'
                        : 'text-amber-700'
                    }`}
                  >
                    {ch.status}
                  </span>
                </div>

                <dl className="space-y-2.5 text-xs">
                  <div>
                    <dt className="text-slate-500">Operational Role</dt>
                    <dd className="text-slate-900 font-medium mt-0.5">{ch.role}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Outbound Safety Control</dt>
                    <dd className="font-mono text-slate-800 mt-0.5">{ch.outboundPolicy}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Architecture Notes</dt>
                    <dd className="text-slate-600 leading-relaxed mt-0.5">{ch.notes}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </section>

          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-slate-900">
                Direct WhatsApp Business Platform (Zero Paid Middleman)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Atoll Desk preserves the active Maldives Reservations number (
                <span className="font-mono text-slate-900">+960 963-3388</span>) while replacing paid
                Werify connectors with direct authorized message capture into the SALES-02 ingestion
                queue. All historical pattern training runs locally, and every outgoing guest reply
                remains strictly in Draft Mode until human approval.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Pulse Bridge Self-Healer & MSRA Control Center
                </h2>
                <span className="font-mono text-xs text-teal-800">MCP · Local Bridge</span>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs pt-1">
                <div>
                  <dt className="text-slate-500">Pulse Bridge Endpoint</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">http://127.0.0.1:8787</dd>
                </div>
                <div>
                  <dt className="text-slate-500">MSRA Outbox Server</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">http://127.0.0.1:8790</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Active @lid Threads</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {lidStats.totalLid} loaded ·{' '}
                    <span className="text-amber-700 font-medium">
                      {lidStats.unresolvedNumeric} numeric @lid (needs QR sync)
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">MCP Tool Contracts</dt>
                  <dd className="font-mono text-slate-800 mt-0.5">
                    pulse_health_and_heal · resolve_contacts_and_leads
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Local MCP &amp; Antigravity Bridge Alignment (aistudio-project-bridge + bridge/* Workflow)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Synchronizes Google AI Studio, Antigravity handoffs, and local macOS repository builds over stdio JSON-RPC 2.0 while protecting main and financial invariants
                </p>
              </div>
              <span className="font-mono text-xs text-teal-800">
                aistudio_bridge_mcp.py · 7 MCP tools · pytest OK (0.056s)
              </span>
            </div>

            {/* Project & Google AI Studio Resource Matrix */}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="py-2.5 px-4 font-medium">Resource</th>
                    <th className="py-2.5 px-4 font-medium">Target / Identifier</th>
                    <th className="py-2.5 px-4 font-medium">Details &amp; Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-900">Google AI Studio App (Active)</td>
                    <td className="py-2.5 px-4 font-mono text-teal-800">3ca8daf3-317a-4185-87a2-832a64a8499a</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      Atoll Desk (Build Mode) · Spanner Applet ID · historical project reference only; verify the active production project from Cloud Run configuration
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-900">Google AI Studio Apps Hub</td>
                    <td className="py-2.5 px-4">
                      <a
                        href="https://aistudio.google.com/apps"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-teal-800 hover:underline"
                      >
                        <span>aistudio.google.com/apps</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">Lists all Build apps (Atoll Desk &amp; Maldives AI Travel Agent)</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-900">GitHub Repository (2-Way Sync)</td>
                    <td className="py-2.5 px-4">
                      <a
                        href="https://github.com/learnersds-dev/atoll-desk-november-27"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-teal-800 hover:underline"
                      >
                        <span>learnersds-dev/atoll-desk-november-27</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      Primary repo for local builds, Antigravity, and AI Studio Settings &rarr; GitHub 2-way sync (<span className="font-mono">bridge/*</span> branches; protected <span className="font-mono">main</span>)
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-900">Antigravity Sync Folder</td>
                    <td className="py-2.5 px-4 font-mono text-slate-900">Atoll_Desk_Antigravity_Handoff</td>
                    <td className="py-2.5 px-4 text-slate-600">Shared 2-way Drive handoff folder between Gemini window &amp; Antigravity</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-900">NotebookLM Research Source</td>
                    <td className="py-2.5 px-4 font-mono text-teal-800">notebooks/83508433-9d0b-423e-b0c4-185a16c04027</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      PR #22 Availability Engine Audit &amp; Hardened Spec (D1–D11, OpenTravel CTD/MIN_STAY, main <span className="font-mono">119c1c4</span>) · <span className="font-mono">raw_contact_persisted=false</span>
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-medium text-slate-900">Local Stdio MCP Servers</td>
                    <td className="py-2.5 px-4 font-mono text-slate-900">aistudio_bridge_mcp.py · jev_nano_aistudio_mcp.py</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      Zero-dependency Python 3.9+ JSON-RPC 2.0 servers · 14 combined tools, 2 MCP prompts (<span className="font-mono">jev_research_to_aistudio</span>, <span className="font-mono">jev_pr22_hardening_collab</span>), resources (<span className="font-mono">jev://state</span>, <span className="font-mono">jev://research/&lt;id&gt;</span>)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 7 aistudio-project-bridge + 7 jev-nano-aistudio-collab MCP Tools & Extensions */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-6 space-y-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900">
                      aistudio-project-bridge — 7 Verified Stdio MCP Tools
                    </h3>
                    <span className="text-[11px] font-mono text-emerald-700">Skill Active</span>
                  </div>
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                    {PROJECT_BRIDGE_TOOLS.map((tool) => (
                      <li key={tool.name} className="px-3.5 py-2 flex flex-col gap-0.5">
                        <span className="font-mono font-medium text-teal-900">{tool.name}</span>
                        <span className="text-slate-600">{tool.desc}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900">
                      jev-nano-aistudio-collab — 7 Research &amp; Handoff Tools
                    </h3>
                    <span className="text-[11px] font-mono text-emerald-700">Markdown Skill Active</span>
                  </div>
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                    {JEV_COLLAB_TOOLS.map((tool) => (
                      <li key={tool.name} className="px-3.5 py-2 flex flex-col gap-0.5">
                        <span className="font-mono font-medium text-teal-900">{tool.name}</span>
                        <span className="text-slate-600">{tool.desc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="xl:col-span-6 space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900">
                      aistudio-antigravity-local-bridge — Local Runner Extensions
                    </h3>
                    <span className="text-[11px] font-mono text-emerald-700">bridge/* Gated</span>
                  </div>
                  <div className="space-y-2.5">
                    {ANTIGRAVITY_BRIDGE_EXTENSIONS.map((ext) => (
                      <div
                        key={ext.step}
                        className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5 text-xs"
                      >
                        <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <GitBranch className="w-3.5 h-3.5 text-teal-800 shrink-0" />
                          <span>{ext.step}</span>
                        </p>
                        <p className="font-mono text-[11px] text-teal-900 bg-white border border-slate-200 rounded px-2.5 py-1.5 overflow-x-auto">
                          {ext.cmd}
                        </p>
                        <p className="text-slate-600">{ext.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Copyable MCP Config Snippet */}
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-900 text-slate-200 flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-mono">
                      <Terminal className="w-3.5 h-3.5 text-teal-400" />
                      <span>Gemini / Antigravity MCP Config JSON</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(MCP_CONFIG_SNIPPET);
                        setCopiedBridgeConfig(true);
                        setTimeout(() => setCopiedBridgeConfig(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-medium"
                    >
                      {copiedBridgeConfig ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied JSON</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Config</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-3.5 bg-slate-950 text-teal-200 text-[11px] font-mono overflow-x-auto leading-relaxed">
                    {MCP_CONFIG_SNIPPET}
                  </pre>
                </div>
              </div>
            </div>

            {/* Interactive Antigravity Reconciliation Prompt & 2-Way Sync Checklist */}
            <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start text-xs">
              <div className="lg:col-span-7 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-slate-900">
                    Ready-to-Paste Reconciliation Prompt (bridge/{bridgeBranchSuffix})
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={bridgeBranchSuffix}
                      onChange={(e) => setBridgeBranchSuffix(e.target.value.replace(/\s+/g, '-'))}
                      aria-label="Bridge branch suffix"
                      className="h-8 px-2.5 rounded-md border border-slate-300 font-mono text-[11px] text-slate-900 w-44"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const promptText = `Use aistudio-antigravity-local-bridge and aistudio-project-bridge to inspect Atoll_Desk_Antigravity_Handoff alongside git status --short --branch and git log -n 5 --oneline in learnersds-dev/atoll-desk-november-27 (Applet 3ca8daf3-317a-4185-87a2-832a64a8499a), stage & reconcile changes on bridge/${bridgeBranchSuffix} while enforcing MV-TAX-2025-V1, RATE_TTL_DAYS = 14, Unknown default availability, human_approved_to_send = False, and ads_enabled = False, then run .venv/bin/python -m pytest -q and report diff readiness before any merge to main.`;
                        navigator.clipboard?.writeText(promptText);
                        setCopiedBridgePrompt(true);
                        setTimeout(() => setCopiedBridgePrompt(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-teal-900 text-white text-[11px] font-medium hover:bg-teal-800 whitespace-nowrap"
                    >
                      {copiedBridgePrompt ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied Prompt</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Bridge Prompt</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <p className="p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 leading-relaxed">
                  Use aistudio-antigravity-local-bridge and aistudio-project-bridge to reconcile Antigravity &amp; local build changes on <span className="text-teal-900 font-semibold">bridge/{bridgeBranchSuffix}</span>, enforce MV-TAX-2025-V1 &amp; draft/pause invariants, run <span className="text-teal-900 font-semibold">.venv/bin/python -m pytest -q</span>, and check merge readiness before touching main.
                </p>
              </div>

              <div className="lg:col-span-5 space-y-2 p-4 rounded-lg bg-slate-50 border border-slate-200">
                <p className="font-semibold text-slate-900">2-Way Sync Completion Steps</p>
                <ol className="list-decimal list-inside space-y-1.5 text-slate-700">
                  <li>
                    In Google AI Studio Settings &rarr; GitHub, link <span className="font-mono text-slate-900">learnersds-dev/atoll-desk-november-27</span> for direct 2-way push/pull.
                  </li>
                  <li>
                    Mount the <span className="font-mono text-slate-900">aistudio-project-bridge</span> JSON block in your Gemini / Antigravity MCP config (or run <span className="font-mono text-slate-900">aistudio_import_zip_to_local</span> for offline ZIP sync).
                  </li>
                  <li>
                    Keep local LLM failover (<span className="font-mono">127.0.0.1:1234</span>) isolated from finance execution, with <span className="font-mono">human_approved_to_send = false</span> and <span className="font-mono">ads_enabled = false</span>.
                  </li>
                </ol>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: WHATSAPP PLAYBOOK & AUTOMATED DRAFT BUILDER */}
      {subTab === 'playbook' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Learned Sales Playbook + Real Extracted WhatsApp JSON */}
          <section className="xl:col-span-6 space-y-6">
            {extractedPlaybook && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Extracted WhatsApp Playbook (Live Data File)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      {extractedPlaybook.direct_chats_scanned} direct chats scanned ·{' '}
                      {extractedPlaybook.messages_scanned} messages analyzed
                    </p>
                  </div>
                  <span className="font-mono text-xs text-teal-800">
                    whatsapp_sales_playbook.json
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <p className="font-medium text-slate-700">
                    Top Observed Greetings (click to apply to Draft Builder)
                  </p>
                  <div className="space-y-1.5">
                    {extractedPlaybook.top_greetings.map((g, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCustomGreeting(g)}
                        className={`w-full text-left px-3 py-2 rounded-lg border font-mono text-[11px] transition-colors ${
                          customGreeting === g
                            ? 'bg-teal-50 border-teal-700 text-teal-950'
                            : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
                  <div className="space-y-1.5">
                    <p className="font-medium text-slate-700">Top Follow-Ups</p>
                    {extractedPlaybook.top_followups.map((f, idx) => (
                      <p key={idx} className="text-slate-600 leading-relaxed">
                        • {f}
                      </p>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <p className="font-medium text-slate-700">Observed Closing Prompts</p>
                    {extractedPlaybook.top_closings.slice(0, 3).map((c, idx) => (
                      <p key={idx} className="text-slate-600 leading-relaxed line-clamp-2">
                        • {c}
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Maldives Sales Pattern Playbook
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Communication rules distilled from guest enquiries, agents, and resort contracting teams
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {playbook.map((item) => (
                  <div key={item.id} className="p-5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-teal-800 font-semibold">
                        {item.id} · {item.category}
                      </span>
                      <span className="text-slate-400">{item.observedFrequency}</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                    <p className="text-slate-600 leading-relaxed">{item.guidance}</p>
                    <p className="font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                      “{item.sampleSnippet}”
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Interactive Margin-Floor & Draft Quotation Generator */}
          <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Margin-Floor Pricing & Draft Quotation Builder
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Optional 9% comparable benchmark constrained strictly by P_quote ≥ P_cost + M_minimum
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-amber-700 whitespace-nowrap">
                Draft Only
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Guest Name</span>
                <input
                  type="text"
                  value={draftGuest}
                  onChange={(e) => setDraftGuest(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Resort</span>
                <select
                  value={draftPropId}
                  onChange={(e) => {
                    setDraftPropId(e.target.value);
                    const p = properties.find((x) => x.id === e.target.value);
                    if (p?.rooms[0]) setDraftRoomId(p.rooms[0].id);
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Villa Category</span>
                <select
                  value={draftRoomId}
                  onChange={(e) => setDraftRoomId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {draftProp.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Check-In</span>
                  <input
                    type="date"
                    value={draftCheckIn}
                    onChange={(e) => setDraftCheckIn(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Nights</span>
                  <input
                    type="number"
                    min={1}
                    max={21}
                    value={draftNights}
                    onChange={(e) => setDraftNights(Math.max(1, Number(e.target.value)))}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Meal</span>
                  <select
                    value={draftMeal}
                    onChange={(e) => setDraftMeal(e.target.value as MealPlan)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    <option value="BB">BB</option>
                    <option value="HB">HB</option>
                    <option value="FB">FB</option>
                    <option value="AI">AI</option>
                  </select>
                </label>
              </div>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">
                  Lowest Verified Comparable Package (USD)
                </span>
                <input
                  type="number"
                  value={comparablePriceInput}
                  onChange={(e) => setComparablePriceInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-slate-700">
                  Minimum Gross Margin Floor M_min (USD)
                </span>
                <input
                  type="number"
                  value={minMarginInput}
                  onChange={(e) => setMinMarginInput(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Guest Country Send Window</span>
                <select
                  value={targetMarketCountry}
                  onChange={(e) => setTargetMarketCountry(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {Object.keys(COUNTRY_SEND_WINDOWS).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1">
                <span className="font-medium text-slate-700 block">Recommended Dispatch Window</span>
                <p className="h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-teal-900 flex items-center">
                  {COUNTRY_SEND_WINDOWS[targetMarketCountry]}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyNinePct}
                  onChange={(e) => setApplyNinePct(e.target.checked)}
                  className="rounded border-slate-300 text-teal-900"
                />
                <span>Apply optional 9% competitive benchmark (P_target = P_comp × 0.91)</span>
              </label>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['detailed', 'concise'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDraftTone(t)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                      draftTone === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {t === 'detailed' ? 'Detailed Email' : 'Concise WhatsApp'}
                  </button>
                ))}
              </div>
            </div>

            {/* Pricing Formula Audit Box */}
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <p className="text-slate-500">Supplier Net Cost</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatUsd(competitivePricing.supplierCostUsd)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">9% Benchmark</p>
                <p className="font-mono tabular-nums text-slate-700 mt-0.5">
                  {formatUsd(competitivePricing.ninePercentTargetUsd)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Margin Floor Price</p>
                <p className="font-mono tabular-nums text-slate-700 mt-0.5">
                  {formatUsd(competitivePricing.floorPriceUsd)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Final Draft Quote</p>
                <p className="font-mono tabular-nums font-bold text-teal-900 mt-0.5">
                  {formatUsd(competitivePricing.finalQuoteUsd)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-4 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span
                  className={
                    competitivePricing.floorTriggered
                      ? 'text-amber-800 font-medium'
                      : 'text-emerald-700 font-medium'
                  }
                >
                  {competitivePricing.floorTriggered
                    ? 'Margin floor override active: approved cost + minimum margin took priority over 9% discount.'
                    : 'Competitive quote satisfies supplier cost + minimum gross margin floor.'}
                </span>
                <span className="font-mono tabular-nums text-slate-700">
                  Net Margin: {formatUsd(competitivePricing.effectiveMarginUsd)} (
                  {competitivePricing.effectiveMarginPct}%)
                </span>
              </div>
            </div>

            {/* Draft Message Box */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">
                  Generated Guest Draft (Not Sent Automatically)
                </span>
                <button
                  type="button"
                  onClick={handleCopyDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied Draft' : 'Copy Draft for Review'}</span>
                </button>
              </div>
              <pre className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs font-sans whitespace-pre-wrap text-slate-800 leading-relaxed max-h-72 overflow-y-auto">
                {generatedDraft}
              </pre>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
