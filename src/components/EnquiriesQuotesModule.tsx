import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  CheckCircle2,
  ShieldAlert,
  UserCheck,
  Send,
  Briefcase,
  X,
  ArrowUpRight,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AvailabilityRecord,
  EnquiryRecord,
  InterceptedLead,
  MealPlan,
  Property,
  RateRecord,
} from '../types/atoll';
import {
  COUNTRY_SEND_WINDOWS,
  RATE_TTL_DAYS,
  calculateMaldivesStayQuote,
  daysBetween,
  evaluateAvailabilityWindow,
  formatUsd,
  getTodayIsoDate,
  scoreWhatsAppLead,
} from '../engine/atollEngine';

interface EnquiriesQuotesModuleProps {
  properties: Property[];
  rates: RateRecord[];
  availability: AvailabilityRecord[];
  enquiries: EnquiryRecord[];
  interceptedLeads: InterceptedLead[];
  preselectedPropertyId: string | null;
  onClearPreselectedProperty: () => void;
  onCreateEnquiry: (enquiry: Omit<EnquiryRecord, 'id' | 'receivedAt'>) => Promise<boolean> | void;
  onVerifyContact: (enquiryId: string) => void;
  onApproveQuotation: (enquiryId: string) => void;
  onConvertToBooking: (enquiryId: string, bookingConfirmationRef: string) => void;
  onPromoteInterceptedLead: (lead: InterceptedLead) => void;
  onAddScoredLead: (lead: InterceptedLead) => void;
}

export function EnquiriesQuotesModule({
  properties,
  rates,
  availability,
  enquiries,
  interceptedLeads,
  preselectedPropertyId,
  onClearPreselectedProperty,
  onCreateEnquiry,
  onVerifyContact,
  onApproveQuotation,
  onConvertToBooking,
  onPromoteInterceptedLead,
  onAddScoredLead,
}: EnquiriesQuotesModuleProps) {
  const [subTab, setSubTab] = useState<'interception' | 'pipeline'>('interception');
  const [channelFilter, setChannelFilter] = useState<'all' | 'Email' | 'WhatsApp'>('all');
  const [showNewForm, setShowNewForm] = useState(false);
  const [confirmingEnquiryId, setConfirmingEnquiryId] = useState<string | null>(null);
  const [confirmationRefInput, setConfirmationRefInput] = useState('');

  // MSRA Lead Interception Filters & Live Scorer
  const [tierFilter, setTierFilter] = useState<'all' | 'HOT' | 'WARM' | 'COOL'>('all');
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [showScorer, setShowScorer] = useState(false);
  const [scorerGuest, setScorerGuest] = useState('ASF - OOR - James Thornton 14 Feb x 5 Nights');
  const [scorerMessage, setScorerMessage] = useState(
    'Hi team, please confirm Water Villa with Pool availability for 2027-02-14 (5 nights, half board). Checking with my partner and comparing Booking.com rate, can you share proforma invoice? james@thorntoncapital.co.uk'
  );
  const [scorerCountry, setScorerCountry] = useState('United Kingdom');
  const [scorerWaiting, setScorerWaiting] = useState(true);

  const liveScore = useMemo(
    () =>
      scoreWhatsAppLead({
        messageText: scorerMessage,
        waitingOnUs: scorerWaiting,
        country: scorerCountry,
      }),
    [scorerMessage, scorerWaiting, scorerCountry]
  );

  // New Enquiry Form State
  const [channel, setChannel] = useState<'Email' | 'WhatsApp'>('Email');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [propId, setPropId] = useState(properties[0].id);
  const selectedProp = properties.find((p) => p.id === propId) || properties[0];
  const [roomId, setRoomId] = useState(selectedProp.rooms[0].id);
  const [checkIn, setCheckIn] = useState('2026-12-10');
  const [nights, setNights] = useState(4);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [mealPlan, setMealPlan] = useState<MealPlan>('HB');

  useEffect(() => {
    if (preselectedPropertyId) {
      const target = properties.find((p) => p.id === preselectedPropertyId);
      if (target) {
        setPropId(target.id);
        if (target.rooms[0]) setRoomId(target.rooms[0].id);
        setSubTab('pipeline');
        setShowNewForm(true);
      }
      onClearPreselectedProperty();
    }
  }, [preselectedPropertyId, properties, onClearPreselectedProperty]);

  const leadStats = useMemo(() => {
    let hot = 0;
    let warm = 0;
    let cool = 0;
    let waiting = 0;
    let corporate = 0;
    for (const l of interceptedLeads) {
      if (l.tier.startsWith('HOT')) hot++;
      else if (l.tier.startsWith('WARM')) warm++;
      else cool++;
      if (l.waiting_on_us) waiting++;
      if (l.osint_email_profile.startsWith('Corporate')) corporate++;
    }
    return { hot, warm, cool, waiting, corporate };
  }, [interceptedLeads]);

  const filteredLeads = useMemo(() => {
    return interceptedLeads.filter((l) => {
      if (tierFilter !== 'all' && !l.tier.startsWith(tierFilter)) return false;
      if (waitingOnly && !l.waiting_on_us) return false;
      return true;
    });
  }, [interceptedLeads, tierFilter, waitingOnly]);

  const evaluateEnquiryReadiness = (enq: EnquiryRecord) => {
    const prop = properties.find((p) => p.id === enq.propertyId);
    const room = prop?.rooms.find((r) => r.id === enq.roomCategoryId);
    const today = getTodayIsoDate();
    const verifiedRate = rates.find(
      (r) =>
        r.propertyId === enq.propertyId &&
        r.roomCategoryId === enq.roomCategoryId &&
        r.status === 'VERIFIED' &&
        r.rateUsd !== null &&
        daysBetween(r.collectedAt, today) <= RATE_TTL_DAYS
    );
    const availCheck = evaluateAvailabilityWindow(
      availability,
      enq.propertyId,
      enq.roomCategoryId,
      enq.checkIn,
      enq.nights
    );

    const blocks: string[] = [];
    if (!enq.contactVerified) blocks.push('Guest contact not independently verified');
    if (!verifiedRate || !verifiedRate.rateUsd)
      blocks.push('BLOCKED_UNVERIFIED_RATE (missing or >14d stale tariff)');
    if (!availCheck.quoteAllowed) blocks.push(availCheck.reason);

    const breakdown =
      prop && room && verifiedRate && verifiedRate.rateUsd
        ? calculateMaldivesStayQuote({
            property: prop,
            nightlyBaseUsd: verifiedRate.rateUsd,
            mealPlan: enq.mealPlan,
            mealSupplementPerPaxNightUsd: room.mealPlanRatesUsd[enq.mealPlan],
            nights: enq.nights,
            adults: enq.adults,
            children: enq.children,
          })
        : null;

    const workflowStage =
      enq.quoteStatus === 'Booked'
        ? 'CONFIRMED'
        : enq.humanApprovedToSend && enq.quoteStatus === 'Approved Ready'
        ? 'APPROVED'
        : !enq.contactVerified
        ? 'NEW'
        : !verifiedRate || !verifiedRate.rateUsd
        ? 'RATE_PENDING'
        : !availCheck.quoteAllowed
        ? 'AVAILABILITY_PENDING'
        : 'QUOTE_DRAFT';

    return {
      readyForApproval: blocks.length === 0,
      blocks,
      availCheck,
      verifiedRate,
      breakdown,
      workflowStage,
    };
  };

  const handlePropChange = (newPropId: string) => {
    setPropId(newPropId);
    const p = properties.find((x) => x.id === newPropId);
    if (p && p.rooms[0]) setRoomId(p.rooms[0].id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim() || !guestEmail.trim()) return;

    const duplicateFlag = enquiries.some(
      (x) => x.guestEmail.toLowerCase() === guestEmail.trim().toLowerCase()
    );

    const prop = properties.find((p) => p.id === propId) || properties[0];
    const room = prop.rooms.find((r) => r.id === roomId) || prop.rooms[0];
    const today = getTodayIsoDate();
    const verifiedRate = rates.find(
      (r) =>
        r.propertyId === propId &&
        r.roomCategoryId === roomId &&
        r.status === 'VERIFIED' &&
        r.rateUsd !== null &&
        daysBetween(r.collectedAt, today) <= RATE_TTL_DAYS
    );
    const avail = evaluateAvailabilityWindow(availability, propId, roomId, checkIn, nights);

    const breakdown =
      verifiedRate && verifiedRate.rateUsd
        ? calculateMaldivesStayQuote({
            property: prop,
            nightlyBaseUsd: verifiedRate.rateUsd,
            mealPlan,
            mealSupplementPerPaxNightUsd: room.mealPlanRatesUsd[mealPlan],
            nights,
            adults,
            children,
          })
        : null;

    const isBlocked = !verifiedRate || !avail.quoteAllowed;

    const ok = await onCreateEnquiry({
      channel,
      guestName: guestName.trim(),
      guestEmail: guestEmail.trim(),
      guestPhone: guestPhone.trim() || '+44 7700 900412',
      contactVerified: false,
      propertyId: propId,
      roomCategoryId: roomId,
      checkIn,
      nights,
      adults,
      children,
      mealPlan,
      assignedTo: 'Aishath N.',
      duplicateFlag,
      quoteStatus: isBlocked ? 'Blocked' : 'Draft',
      humanApprovedToSend: false,
      blockReason: !verifiedRate
        ? 'BLOCKED_UNVERIFIED_RATE: No fresh (<=14d) verified rate triplet for selected villa.'
        : !avail.quoteAllowed
        ? avail.reason
        : undefined,
      quotedTotalUsd: breakdown?.guestTotalUsd,
      supplierCostUsd: breakdown?.supplierNetUsd,
      commissionUsd: breakdown?.agencyCommissionUsd,
    });

    if (ok !== false) {
      setGuestName('');
      setGuestEmail('');
      setGuestPhone('');
      setShowNewForm(false);
    }
  };

  const handleSaveScoredLead = () => {
    if (!scorerGuest.trim() || !scorerMessage.trim()) return;
    onAddScoredLead({
      name: scorerGuest.trim(),
      jid: `${Date.now().toString().slice(-14)}@lid`,
      score: liveScore.score,
      tier: liveScore.tier,
      waiting_on_us: scorerWaiting,
      signals: liveScore.signals,
      distractions: liveScore.distractions,
      osint_email_profile: liveScore.osintEmailProfile,
      last_preview: scorerMessage.trim().slice(0, 96),
    });
    setShowScorer(false);
  };

  const filteredEnquiries = enquiries.filter((e) =>
    channelFilter === 'all' ? true : e.channel === channelFilter
  );

  return (
    <div className="space-y-6">
      {/* Top Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('interception')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'interception'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            MSRA Lead Interception ({interceptedLeads.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('pipeline')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'pipeline'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Enquiry & Quotation Gate ({enquiries.length})
          </button>
        </div>

        {subTab === 'interception' ? (
          <button
            type="button"
            onClick={() => setShowScorer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Live WhatsApp Lead Scorer</span>
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(['all', 'Email', 'WhatsApp'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannelFilter(ch)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    channelFilter === ch
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ch === 'all' ? 'All Channels' : ch}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Ingest Enquiry</span>
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: MSRA LEAD INTERCEPTION (22 REAL WHATSAPP LEADS + LIVE SCORER) */}
      {subTab === 'interception' && (
        <div className="space-y-6">
          {/* 4-Column Interception Summary */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">HOT Leads (&lt;15m SLA)</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-red-700">
                {leadStats.hot}
              </p>
              <p className="text-xs text-slate-500">Score ≥ 75 · Immediate interception</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">WARM Leads (2–4h SLA)</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-700">
                {leadStats.warm}
              </p>
              <p className="text-xs text-slate-500">Score 45–74 · {leadStats.cool} COOL nurture</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Waiting on Our Reply</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {leadStats.waiting}
              </p>
              <p className="text-xs text-slate-500">Guest sent last message (+15 pts)</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Corporate OSINT Domains</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-teal-900">
                {leadStats.corporate}
              </p>
              <p className="text-xs text-slate-500">
                Non-consumer email profiles detected
              </p>
            </div>
          </section>

          {/* Interactive Live Lead Scorer */}
          {showScorer && (
            <section className="bg-white border border-slate-300 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Deterministic WhatsApp Lead Scorer (whatsapp_lead_scorer.py)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Scores readiness signals (+30 proforma, +25 confirm, +15 dates, +15 villa, +10 availability, +15 waiting), distractions, OSINT corporate domains, and optimal local send windows.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScorer(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                  aria-label="Close scorer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700">Thread / Guest Label</span>
                      <input
                        type="text"
                        value={scorerGuest}
                        onChange={(e) => setScorerGuest(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700">Guest Source Market</span>
                      <select
                        value={scorerCountry}
                        onChange={(e) => setScorerCountry(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                      >
                        {Object.keys(COUNTRY_SEND_WINDOWS).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700">WhatsApp Thread Text</span>
                    <textarea
                      rows={4}
                      value={scorerMessage}
                      onChange={(e) => setScorerMessage(e.target.value)}
                      className="w-full p-3 rounded-lg border border-slate-300 text-sm text-slate-900 leading-relaxed"
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scorerWaiting}
                      onChange={(e) => setScorerWaiting(e.target.checked)}
                      className="rounded border-slate-300 text-teal-900"
                    />
                    <span>Guest sent the last message (Waiting on us: +15 score)</span>
                  </label>
                </div>

                <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex items-baseline justify-between border-b border-slate-200 pb-3">
                    <div>
                      <p className="text-slate-500">Computed Readiness Score</p>
                      <p
                        className={`text-sm font-semibold mt-0.5 ${
                          liveScore.score >= 75
                            ? 'text-red-700'
                            : liveScore.score >= 45
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {liveScore.tier}
                      </p>
                    </div>
                    <p className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                      {liveScore.score}
                      <span className="text-xs font-normal text-slate-400">/100</span>
                    </p>
                  </div>

                  <dl className="space-y-2">
                    <div>
                      <dt className="text-slate-500">Matched Signals</dt>
                      <dd className="font-mono text-slate-800 mt-0.5">
                        {liveScore.signals.length > 0 ? liveScore.signals.join(' · ') : 'None'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Detected Distractions</dt>
                      <dd className="font-mono text-amber-800 mt-0.5">
                        {liveScore.distractions.length > 0
                          ? liveScore.distractions.join(' · ')
                          : 'None detected'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">OSINT Email Profile</dt>
                      <dd className="font-mono text-teal-900 font-medium mt-0.5">
                        {liveScore.osintEmailProfile}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Optimal Local Send Window</dt>
                      <dd className="font-mono text-slate-800 mt-0.5">
                        {liveScore.recommendedWindow}
                      </dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    onClick={handleSaveScoredLead}
                    className="w-full px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors"
                  >
                    Add Scored Lead to Interception Queue
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Filter Strip & Interception Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  MSRA Control Center — Ranked WhatsApp Lead Queue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Loaded from lead_interception_report.json · OOR auto-maps to One&amp;Only Reethi Rah, VEL/VELI to Veligandu Maldives
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['all', 'HOT', 'WARM', 'COOL'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setTierFilter(tier)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        tierFilter === tier
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tier === 'all' ? 'All Tiers' : tier}
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={waitingOnly}
                    onChange={(e) => setWaitingOnly(e.target.checked)}
                    className="rounded border-slate-300 text-teal-900"
                  />
                  <span>Waiting on Us</span>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-5">Score & Tier</th>
                    <th className="py-3 px-3">Guest / Thread & Last Preview</th>
                    <th className="py-3 px-3">Signals & Distractions</th>
                    <th className="py-3 px-3">OSINT Profile</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredLeads.map((lead) => {
                    const isUnresolvedNumeric = /^\d+$/.test(lead.name.trim());
                    return (
                      <tr key={lead.jid} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-5 align-top whitespace-nowrap">
                          <p className="font-mono tabular-nums text-base font-bold text-slate-900">
                            {lead.score}
                            <span className="text-xs font-normal text-slate-400"> / 100</span>
                          </p>
                          <p
                            className={`text-xs font-medium mt-0.5 ${
                              lead.tier.startsWith('HOT')
                                ? 'text-red-700'
                                : lead.tier.startsWith('WARM')
                                ? 'text-amber-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {lead.tier}
                          </p>
                          <p
                            className={`text-[11px] font-mono mt-0.5 ${
                              lead.waiting_on_us
                                ? 'text-teal-800 font-semibold'
                                : 'text-slate-400'
                            }`}
                          >
                            {lead.waiting_on_us ? 'Waiting on us' : 'Awaiting guest'}
                          </p>
                        </td>

                        <td className="py-3.5 px-3 align-top max-w-[340px]">
                          <p className="font-medium text-slate-900">
                            {lead.name}
                            {isUnresolvedNumeric && (
                              <span className="ml-1.5 text-xs font-normal text-amber-700">
                                (Unresolved @lid — QR sync)
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400 mt-0.5">
                            {lead.jid}
                          </p>
                          <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                            “{lead.last_preview || 'No message preview'}”
                          </p>
                        </td>

                        <td className="py-3.5 px-3 align-top max-w-[260px] text-xs space-y-1">
                          <p className="font-mono text-slate-700">
                            {lead.signals.length > 0 ? lead.signals.join(' · ') : 'No readiness keywords'}
                          </p>
                          {lead.distractions.length > 0 && (
                            <p className="font-mono text-[11px] text-amber-800 font-medium">
                              {lead.distractions.join(' · ')}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-3 align-top whitespace-nowrap text-xs">
                          <span
                            className={
                              lead.osint_email_profile.startsWith('Corporate')
                                ? 'font-mono font-semibold text-teal-900'
                                : 'text-slate-500'
                            }
                          >
                            {lead.osint_email_profile}
                          </span>
                        </td>

                        <td className="py-3.5 px-5 text-right align-top whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              onPromoteInterceptedLead(lead);
                              setSubTab('pipeline');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                          >
                            <span>Promote to Enquiry</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ENQUIRY & QUOTATION GATE */}
      {subTab === 'pipeline' && (
        <div className="space-y-6">
          {/* New Enquiry Form */}
          {showNewForm && (
            <section className="bg-white border border-slate-300 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Ingest Guest Enquiry (SALES-01 / SALES-02)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Automatically runs rate freshness, five-state availability, and duplicate detection
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                  aria-label="Close form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Channel</span>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as 'Email' | 'WhatsApp')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    <option value="Email">Email</option>
                    <option value="WhatsApp">WhatsApp</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Guest Full Name</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Henrik Lindholm"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Guest Email</span>
                  <input
                    type="email"
                    required
                    placeholder="guest@domain.com"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Guest Telephone</span>
                  <input
                    type="text"
                    placeholder="+44 7700 900412"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Property</span>
                  <select
                    value={propId}
                    onChange={(e) => handlePropChange(e.target.value)}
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
                  <span className="font-medium text-slate-700">Room Category</span>
                  <select
                    value={roomId}
                    onChange={(e) => setRoomId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {selectedProp.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Check-In Date</span>
                  <input
                    type="date"
                    value={checkIn}
                    onChange={(e) => setCheckIn(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                  />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Nights</span>
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={nights}
                      onChange={(e) => setNights(Math.max(1, Number(e.target.value)))}
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Adults</span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={adults}
                      onChange={(e) => setAdults(Math.max(1, Number(e.target.value)))}
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Meal</span>
                    <select
                      value={mealPlan}
                      onChange={(e) => setMealPlan(e.target.value as MealPlan)}
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value="BB">BB</option>
                      <option value="HB">HB</option>
                      <option value="FB">FB</option>
                      <option value="AI">AI</option>
                    </select>
                  </label>
                </div>

                <div className="md:col-span-4 flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800"
                  >
                    Create Draft Enquiry
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Enquiry Pipeline Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Commercial Enquiry & Quotation Approval Gate
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every quotation defaults to human_approved_to_send = false until contact, rate freshness, and availability pass
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3.5 px-5">Enquiry & Guest</th>
                    <th className="py-3.5 px-3">Stay Requirements</th>
                    <th className="py-3.5 px-3">Verification Gates</th>
                    <th className="py-3.5 px-3 text-right">Tax-Inclusive Quote</th>
                    <th className="py-3.5 px-5 text-right">Commercial Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredEnquiries.map((enq) => {
                    const prop = properties.find((p) => p.id === enq.propertyId);
                    const room = prop?.rooms.find((r) => r.id === enq.roomCategoryId);
                    const check = evaluateEnquiryReadiness(enq);
                    const quoteTotal = check.breakdown?.guestTotalUsd ?? enq.quotedTotalUsd;

                    return (
                      <tr key={enq.id} className="hover:bg-slate-50/70">
                        <td className="py-4 px-5 align-top">
                          <p className="font-mono text-xs text-slate-500">
                            {enq.id} · {enq.channel} · {enq.receivedAt}
                          </p>
                          <p className="font-semibold text-slate-900 mt-0.5">
                            {enq.guestName}
                            {enq.duplicateFlag && (
                              <span className="ml-2 text-xs font-normal text-amber-700">
                                (Duplicate detected)
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500 font-mono mt-0.5">
                            {enq.guestEmail} · {enq.guestPhone}
                          </p>
                          <p className="text-xs text-slate-500 mt-1">Owner: {enq.assignedTo}</p>
                        </td>

                        <td className="py-4 px-3 align-top">
                          <p className="font-medium text-slate-900">{prop?.name}</p>
                          <p className="text-xs text-slate-600">{room?.name}</p>
                          <p className="font-mono text-xs text-slate-500 mt-1">
                            {enq.checkIn} · {enq.nights}n · {enq.adults}A
                            {enq.children > 0 ? `+${enq.children}C` : ''} · {enq.mealPlan}
                          </p>
                        </td>

                        <td className="py-4 px-3 align-top space-y-1.5 text-xs max-w-[280px]">
                          <div className="flex items-center gap-1.5">
                            {enq.contactVerified ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            ) : (
                              <ShieldAlert className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            )}
                            <span
                              className={
                                enq.contactVerified
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-amber-700 font-medium'
                              }
                            >
                              Contact {enq.contactVerified ? 'Verified' : 'Unverified'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {check.availCheck.quoteAllowed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            ) : (
                              <ShieldAlert className="w-3.5 h-3.5 text-red-700 shrink-0" />
                            )}
                            <span
                              className={
                                check.availCheck.quoteAllowed
                                  ? 'text-emerald-700'
                                  : 'text-red-700 font-medium'
                              }
                            >
                              Availability: {check.availCheck.worstState}
                            </span>
                          </div>

                          {check.blocks.length > 0 && enq.quoteStatus !== 'Booked' && (
                            <p className="text-[11px] text-red-700 leading-snug">
                              {check.blocks[0]}
                            </p>
                          )}
                        </td>

                        <td className="py-4 px-3 text-right align-top whitespace-nowrap">
                          {quoteTotal ? (
                            <>
                              <p className="font-mono tabular-nums font-semibold text-slate-900">
                                {formatUsd(quoteTotal)}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                Comm:{' '}
                                {formatUsd(
                                  check.breakdown?.agencyCommissionUsd ?? enq.commissionUsd ?? 0
                                )}
                              </p>
                            </>
                          ) : (
                            <span className="font-mono text-xs text-red-700">BLOCKED</span>
                          )}
                          <p
                            className={`text-xs font-medium mt-1 ${
                              enq.quoteStatus === 'Booked'
                                ? 'text-emerald-700'
                                : enq.quoteStatus === 'Approved Ready'
                                ? 'text-teal-800'
                                : enq.quoteStatus === 'Blocked'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {enq.quoteStatus} · <span className="font-mono">{check.workflowStage}</span>
                          </p>
                          {enq.quoteVersionHash && (
                            <p className="text-[10px] font-mono text-slate-400">
                              v:{enq.quoteVersionHash}
                            </p>
                          )}
                        </td>

                        <td className="py-4 px-5 text-right align-top whitespace-nowrap">
                          <div className="flex flex-col items-end gap-2">
                            {!enq.contactVerified && enq.quoteStatus !== 'Booked' && (
                              <button
                                type="button"
                                onClick={() => onVerifyContact(enq.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Verify Contact</span>
                              </button>
                            )}

                            {enq.quoteStatus !== 'Booked' &&
                              !enq.humanApprovedToSend &&
                              check.readyForApproval && (
                                <button
                                  type="button"
                                  onClick={() => onApproveQuotation(enq.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Human Approve Quote</span>
                                </button>
                              )}

                            {enq.humanApprovedToSend && enq.quoteStatus === 'Approved Ready' && (
                              confirmingEnquiryId === enq.id ? (
                                <div className="flex flex-col items-end gap-1.5 bg-slate-50 border border-slate-200 rounded-lg p-2">
                                  <input
                                    type="text"
                                    value={confirmationRefInput}
                                    onChange={(e) => setConfirmationRefInput(e.target.value)}
                                    placeholder="Supplier Conf Ref (e.g. CONF-8841)"
                                    className="w-52 px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs text-slate-900"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmingEnquiryId(null);
                                        setConfirmationRefInput('');
                                      }}
                                      className="px-2.5 py-1 rounded border border-slate-300 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={confirmationRefInput.trim().length < 4}
                                      onClick={() => {
                                        onConvertToBooking(enq.id, confirmationRefInput.trim());
                                        setConfirmingEnquiryId(null);
                                        setConfirmationRefInput('');
                                      }}
                                      className="px-2.5 py-1 rounded bg-emerald-800 text-white text-[11px] font-medium hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                      Post AR/AP
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmingEnquiryId(enq.id);
                                    setConfirmationRefInput(`CONF-${enq.id}`);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-medium hover:bg-emerald-700"
                                >
                                  <Briefcase className="w-3.5 h-3.5" />
                                  <span>Confirm Booking & Post AR/AP</span>
                                </button>
                              )
                            )}

                            {enq.quoteStatus === 'Booked' && (
                              <div className="text-right space-y-0.5">
                                <span className="block text-xs text-slate-500">
                                  Approved by {enq.approvedBy}
                                </span>
                                {enq.bookingConfirmationRef && (
                                  <span className="block text-[11px] font-mono text-emerald-700">
                                    Ref: {enq.bookingConfirmationRef}
                                  </span>
                                )}
                              </div>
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
        </div>
      )}
    </div>
  );
}
