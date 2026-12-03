import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Users,
} from 'lucide-react';
import {
  EnquiryRecord,
  InterceptedLead,
  MealPlan,
  Property,
  RateRecord,
} from '../types/atoll';
import {
  buildGuestQuotationDraft,
  calculateMaldivesStayQuote,
} from '../engine/atollEngine';
import {
  buildContactVCard,
  buildMsraFollowUpPrompts,
  ParsedMsraEnquiry,
  parseMsraEnquiryBatch,
} from '../utils/msraEnquiryParser';
import { WhatsAppWebQrPanel } from './WhatsAppWebQrPanel';
import { WhatsAppConnect } from './WhatsAppLayerModule/WhatsAppConnect';

type ProvenanceLevel = 'Verified' | 'Customer-Provided' | 'AI-Extracted' | 'Unknown';
type AccountStatus = 'Disconnected' | 'Awaiting QR Pairing' | 'Connected' | 'Unregistered';
type HistoryScope = 'selected_chats' | 'all_authorized' | 'new_only';
type ChecklistStatus = 'Checked' | 'Designed' | 'Pending' | 'Completed';
type DeliveryStatus =
  | 'Draft Staged'
  | 'Human Approved (Manual Send Ready)'
  | 'Sent Manually & Logged';

interface BridgeStatusResponse {
  port: number;
  host: string;
  reachable: boolean;
  sessionLinked: boolean;
  syncedChatsCount: number;
  contactsCount: number;
  unmappedLidCount: number;
  state: 'linked' | 'awaiting_qr_session' | 'stopped_or_unbound';
  message: string;
  checkedAt: string;
  guards: {
    human_approved_to_send: false;
    raw_contact_persisted: false;
  };
}

interface WhatsAppAccount {
  id: string;
  provider: string;
  accountLabel: string;
  maskedNumber: string;
  connectionMode: string;
  status: AccountStatus;
  historyScope: HistoryScope;
  captureFunded: boolean;
  capturePaused: boolean;
  webhookEvents: string[];
  lastCheckedAt: string;
}

interface CiCustomer {
  id: string;
  displayLabel: string;
  maskedWhatsapp: string;
  contactHash: string;
  maskedEmail: string;
  emailProvenance: ProvenanceLevel;
  country: string;
  countryProvenance: ProvenanceLevel;
  assignedAgent: string;
  customerStatus: string;
  duplicateReviewFlag: boolean;
  duplicateNote: string | null;
  authorizedChat: boolean;
  authorizedBy: string | null;
  capturePaused: boolean;
  preferencesNote: string;
  nextFollowUp: string;
}

interface CiWhatsappChat {
  id: string;
  accountId: string;
  customerId: string;
  providerChatId: string;
  threadTitle: string;
  maskedRef: string;
  authorizedForIntake: boolean;
  authorizedBy: string | null;
  historyWindow: string;
  messageCount: number;
  waitingOnUs: boolean;
  lastMessagePreview: string;
}

interface CiAiExtraction {
  id: number;
  customerId: string;
  chatId: string;
  providerMessageId: string;
  resortName: string;
  resortProvenance: ProvenanceLevel;
  checkIn: string;
  checkOut: string;
  guestsSummary: string;
  villaCategory: string;
  mealPlan: string;
  transfers: string;
  budgetUsd: number | null;
  missingFields: string[];
  confidencePct: number;
  sourceExcerpt: string;
  createdAt: string;
  receivedAt: string;
}

interface CiApprovalRecord {
  id: string;
  customerId: string | null;
  chatId: string | null;
  contactHash: string;
  maskedRef: string;
  threadLabel: string;
  propertyName: string;
  draftText: string;
  luxuryUsdTotal: number | null;
  rateGateStatus: string;
  availabilityGateStatus: string;
  humanApprovedToSend: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  deliveryStatus: DeliveryStatus;
  rawContactPersisted: false;
  createdAt: string;
}

interface CiChecklistItem {
  id: string;
  stageNumber: number;
  phaseLabel: string;
  title: string;
  status: ChecklistStatus;
  ownerBot: string;
}

interface WhatsAppIntelState {
  accounts: WhatsAppAccount[];
  customers: CiCustomer[];
  chats: CiWhatsappChat[];
  extractions: CiAiExtraction[];
  approvals: CiApprovalRecord[];
  checklist: CiChecklistItem[];
}

interface WhatsAppLayerModuleProps {
  properties: Property[];
  rates: RateRecord[];
  enquiries: EnquiryRecord[];
  interceptedLeads: InterceptedLead[];
  onPromoteInterceptedLead: (lead: InterceptedLead) => void;
  onCreateEnquiry?: (payload: Omit<EnquiryRecord, 'id' | 'receivedAt'>) => void;
  onDraftStaged?: (detail: string) => void;
  getIdToken: () => Promise<string | null>;
}

function maskContactIdentifier(raw: string): { masked: string; hash: string; isLid: boolean } {
  const cleaned = raw.trim();
  const isLid = cleaned.toLowerCase().includes('@lid');
  const digits = cleaned.replace(/\D/g, '');
  const tail = digits.length >= 4 ? digits.slice(-4) : '0000';
  const masked = `******${tail}`;

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(4, '0')
    .slice(0, 4)}`;
  return { masked, hash: `wa_${hex}`, isLid };
}

function scrubRawContactText(input: string): string {
  return input
    .replace(/\b\d{7,15}@s\.whatsapp\.net\b/gi, '[REDACTED_JID]')
    .replace(/\b\d{7,15}@lid\b/gi, '[REDACTED_LID]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/(\+?\d[\d\s\-()]{7,18}\d)/g, '[REDACTED_PHONE]');
}

function alignToLuxury369Usd(amountUsd: number): { alignedUsd: number; digitalRoot: number } {
  const rounded = Math.ceil(amountUsd);
  const remainder = rounded % 3;
  const alignedUsd = remainder === 0 ? rounded : rounded + (3 - remainder);
  let root = alignedUsd;
  while (root >= 10) {
    root = String(root)
      .split('')
      .reduce((acc, d) => acc + Number(d), 0);
  }
  return { alignedUsd, digitalRoot: root };
}

const FORBIDDEN_COPY_TERMS = ['discount', 'cheaper', 'lower rate'];

function checkLuxuryCopyPolicy(text: string): string[] {
  const lower = text.toLowerCase();
  return FORBIDDEN_COPY_TERMS.filter((term) => lower.includes(term));
}

function provenanceColor(level: ProvenanceLevel): string {
  if (level === 'Verified') return 'text-emerald-700';
  if (level === 'Customer-Provided') return 'text-teal-800';
  if (level === 'AI-Extracted') return 'text-amber-700';
  return 'text-slate-500';
}

function accountStatusColor(status: AccountStatus): string {
  if (status === 'Connected') return 'text-emerald-700';
  if (status === 'Awaiting QR Pairing') return 'text-amber-700';
  return 'text-rose-700';
}

const BRIDGE_VERIFICATION_STEPS = [
  {
    id: 'step-status',
    title: '01. Confirm Pulse / Baileys Bridge Listener (127.0.0.1:8787)',
    detail:
      'Checks active Baileys session link, connection health, and synced chat count. Loopback-only; never expose port 8787 publicly.',
    command: 'curl -sS http://127.0.0.1:8787/status',
  },
  {
    id: 'step-contacts',
    title: '02. Verify Contact Resolution & @lid Backfill',
    detail:
      'Confirms WhatsApp JIDs / @lid identifiers map cleanly to masked mobile references (******4170) before JEV intake matching.',
    command: 'curl -sS http://127.0.0.1:8787/contacts | head -c 500',
  },
  {
    id: 'step-stage',
    title: '03. Run Read-Only Atoll Desk Stage Check',
    detail:
      'Validates bridge reachability, chat readiness, and intake staging without mutating live WhatsApp threads.',
    command: '.venv/bin/python atoll_desk/bots/bot_08_whatsapp_stage_check.py',
  },
  {
    id: 'step-mcp',
    title: '04. Verify Local AI Studio Sync MCP Server (MacBook)',
    detail:
      'Checks the 5 local MCP sync files created in whatsapp-2-26-46-21-bridge/atoll_desk (Drive folder 1fEIWGgqOsEjfTRm1XIL18fIvQIScuE85) and runs unit tests.',
    command:
      'ls -la atoll_desk/aistudio_sync_mcp_server.py atoll_desk/run_aistudio_sync_mcp.sh atoll_desk/mcp_config.json atoll_desk/skills/aistudio-repo-sync/SKILL.md && .venv/bin/pytest -q -k aistudio_sync_mcp',
  },
  {
    id: 'step-env',
    title: '05. Confirm the active Cloud SQL project, region and instance',
    detail:
      'Do not assume a project or region from historical workspace notes. Confirm the active Cloud Run service configuration and Cloud SQL connection name before exporting deployment variables.',
    command:
      'gcloud config get-value project && gcloud run services list --region="${REGION}" && gcloud sql instances list --project="${PROJECT_ID}" && curl -sS "http://127.0.0.1:${WHATSAPP_BRIDGE_PORT:-8787}/status" || true',
  },
];

const SAMPLE_MSRA_ENQUIRY = `New rate enquiry from the One&Only Reethi Rah website

Name: Sample Guest
Email: guest@example.invalid
Phone: 0000000000
Country: South Africa
Accommodation: Beach Villa With Pool
Check-in: 2027-02-05
Check-out: 2027-02-12
Adults: 2  Children: 0  Infants: 1

Notes:`;

const ROLLOUT_CHECKLIST_MARKDOWN = `# JEV Nano Bot — WhatsApp & Customer Intelligence Rollout Checklist

- **Google Cloud Project & Region:** Confirm from the active Cloud Run service and Cloud SQL connection name; do not rely on historical project IDs. · \`WHATSAPP_BRIDGE_PORT="8787"\`
- **Branch Policy:** \`bridge/*\` feature branches off \`main\` (\`119c1c4\`)
- **Selected Number Policy:** Existing business WhatsApp number (\`Maldives Reservations & Sales Agent\` · \`******3388\`)
- **History Import Policy:** Selected customer and enquiry chats first (preview period, message count & capture funding before import)
- **Outbound Policy:** Draft-only locked (\`human_approved_to_send = false\`)
- **PII & Secret Policy:** Zero raw guest PII (\`raw_contact_persisted = false\`); never store QR pairing codes, session tokens, or auth secrets

## Connectors
1. **Werify (Primary Existing-Number Intake):** Re-pair \`******3388\` via QR without new archive; select authorized chats; confirm capture funding.
2. **TimelinesAI (Team Sales Workspace):** Owner permissions active; subscribe webhooks (\`message:received:new\`, \`message:sent:new\`, \`whatsapp:account:connected\`, \`whatsapp:account:disconnected\`, \`chat:responsible:assigned\`).
3. **Pulse / Baileys Local Loopback (127.0.0.1:8787):** Run \`curl -sS http://127.0.0.1:8787/status\` and \`.venv/bin/python atoll_desk/bots/bot_08_whatsapp_stage_check.py\`.

## 6-Stage Pilot Rollout
1. Connection (QR re-pairing & account verification)
2. Intake (selected chat authorization & idempotent \`provider_message_id\` deduplication)
3. Customer Intelligence (canonical profile, 4-level provenance: Verified / Customer-Provided / AI-Extracted / Unknown, human duplicate review — never auto-merge)
4. Sales Workflow (evidence-backed quotation drafts, \`MV-TAX-2025-V1\`, \`RATE_TTL_DAYS = 14\`, luxury 3/6/9 USD alignment, "a better rate" phrasing)
5. Team Workflow (agent ownership, follow-ups, approval queue, audit trail)
6. Production (disconnect alerting, capture pause switch, customer deletion & correction controls)
`;

export function WhatsAppLayerModule({
  properties,
  rates,
  enquiries,
  interceptedLeads,
  onPromoteInterceptedLead,
  onDraftStaged,
  getIdToken,
}: WhatsAppLayerModuleProps) {
  const [subTab, setSubTab] = useState<'qr_sync' | 'rollout' | 'intake' | 'customers' | 'composer'>('qr_sync');
  const [intel, setIntel] = useState<WhatsAppIntelState | null>(null);
  const [loadingIntel, setLoadingIntel] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatusResponse | null>(null);
  const [probing, setProbing] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'guard'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // MSRA Enquiries WhatsApp Group Parser & Standardized Contact Formatter
  const [msraRawInput, setMsraRawInput] = useState<string>(SAMPLE_MSRA_ENQUIRY);
  const [msraResortCodeOverride, setMsraResortCodeOverride] = useState<string>('');
  const [followUpLeadIndex, setFollowUpLeadIndex] = useState(0);

  // Selected Chats & Intercepted Leads filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [leadFilter, setLeadFilter] = useState<'all' | 'waiting' | 'hot'>('all');
  const [selectedLeadIdx, setSelectedLeadIdx] = useState(0);

  // Draft-Only Composer state
  const [composerTargetMode, setComposerTargetMode] = useState<'chat' | 'lead'>('chat');
  const [selectedChatId, setSelectedChatId] = useState<string>('CI-CHAT-101');
  const [draftPropId, setDraftPropId] = useState<string>(properties[0]?.id || 'prop-milaidhoo');
  const draftProp = properties.find((p) => p.id === draftPropId) || properties[0];
  const [draftRoomId, setDraftRoomId] = useState<string>(draftProp?.rooms[0]?.id || '');
  const [draftCheckIn, setDraftCheckIn] = useState<string>('2026-12-10');
  const [draftNights, setDraftNights] = useState<number>(5);
  const [draftMeal, setDraftMeal] = useState<MealPlan>('HB');
  const [customDraftText, setCustomDraftText] = useState<string>('');

  const authHeaders = useCallback(async () => {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    try {
      const token = await getIdToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    } catch {
      // Optional auth
    }
    return headers;
  }, [getIdToken]);

  const loadIntel = useCallback(async () => {
    setLoadingIntel(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/intel', { headers, cache: 'no-store' });
      if (res.ok) {
        const data: WhatsAppIntelState = await res.json();
        setIntel(data);
      }
    } catch {
      setNotice({
        tone: 'guard',
        text: 'Unable to reach the WhatsApp Customer Intelligence service. Retry in a moment.',
      });
    } finally {
      setLoadingIntel(false);
    }
  }, [authHeaders]);

  const probeBridge = useCallback(async () => {
    setProbing(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/bridge-status', { headers });
      if (res.ok) {
        const data: BridgeStatusResponse = await res.json();
        setBridgeStatus(data);
      }
    } catch {
      setBridgeStatus({
        port: 8787,
        host: '127.0.0.1',
        reachable: false,
        sessionLinked: false,
        syncedChatsCount: 0,
        contactsCount: 0,
        unmappedLidCount: 0,
        state: 'stopped_or_unbound',
        message: 'Bridge probe could not reach 127.0.0.1:8787.',
        checkedAt: new Date().toISOString(),
        guards: {
          human_approved_to_send: false,
          raw_contact_persisted: false,
        },
      });
    } finally {
      setProbing(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    loadIntel();
    probeBridge();
    const refreshId = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadIntel();
    }, 5000);
    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') loadIntel();
    };
    document.addEventListener('visibilitychange', refreshOnFocus);
    window.addEventListener('focus', refreshOnFocus);
    return () => {
      window.clearInterval(refreshId);
      document.removeEventListener('visibilitychange', refreshOnFocus);
      window.removeEventListener('focus', refreshOnFocus);
    };
  }, [loadIntel, probeBridge]);

  const accounts = intel?.accounts ?? [];
  const customers = intel?.customers ?? [];
  const chats = intel?.chats ?? [];
  const extractions = intel?.extractions ?? [];
  const approvals = intel?.approvals ?? [];
  const checklist = intel?.checklist ?? [];

  const werifyAccount = accounts.find((a) => a.provider === 'Werify');
  const authorizedChatsCount = chats.filter((c) => c.authorizedForIntake).length;
  const duplicateFlagCount = customers.filter((c) => c.duplicateReviewFlag).length;
  const pendingApprovalCount = approvals.filter((a) => !a.humanApprovedToSend).length;
  const checklistCompletedCount = checklist.filter(
    (c) => c.status === 'Checked' || c.status === 'Completed'
  ).length;
  const whatsappEnquiriesCount = enquiries.filter((e) => e.channel === 'WhatsApp').length;

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return interceptedLeads.filter((lead) => {
      if (leadFilter === 'waiting' && !lead.waiting_on_us) return false;
      if (leadFilter === 'hot' && !lead.tier.startsWith('HOT')) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.last_preview.toLowerCase().includes(q) ||
        lead.osint_email_profile.toLowerCase().includes(q)
      );
    });
  }, [interceptedLeads, searchQuery, leadFilter]);

  const activeChat = chats.find((c) => c.id === selectedChatId) || chats[0] || null;
  const activeLead = filteredLeads[selectedLeadIdx] || filteredLeads[0] || null;

  const composerTarget = useMemo(() => {
    if (composerTargetMode === 'chat' && activeChat) {
      const cust = customers.find((c) => c.id === activeChat.customerId);
      return {
        customerId: activeChat.customerId,
        chatId: activeChat.id,
        label: activeChat.threadTitle,
        maskedRef: activeChat.maskedRef,
        contactHash: cust?.contactHash || `wa_${activeChat.id.toLowerCase()}`,
      };
    }
    if (activeLead) {
      const masked = maskContactIdentifier(activeLead.jid);
      return {
        customerId: null,
        chatId: null,
        label: activeLead.name,
        maskedRef: masked.masked,
        contactHash: masked.hash,
      };
    }
    return {
      customerId: null,
      chatId: null,
      label: 'Unselected Thread',
      maskedRef: '******0000',
      contactHash: 'wa_unselected',
    };
  }, [composerTargetMode, activeChat, activeLead, customers]);

  const activeRoom =
    draftProp?.rooms.find((r) => r.id === draftRoomId) || draftProp?.rooms[0];

  const verifiedRate = useMemo(() => {
    if (!draftProp || !activeRoom) return undefined;
    return rates.find(
      (r) =>
        r.propertyId === draftProp.id &&
        r.roomCategoryId === activeRoom.id &&
        r.status === 'VERIFIED'
    );
  }, [rates, draftProp, activeRoom]);

  const stayBreakdown = useMemo(() => {
    if (!draftProp || !activeRoom || !verifiedRate || !verifiedRate.rateUsd) return null;
    return calculateMaldivesStayQuote({
      property: draftProp,
      nightlyBaseUsd: verifiedRate.rateUsd,
      mealPlan: draftMeal,
      mealSupplementPerPaxNightUsd: activeRoom.mealPlanRatesUsd[draftMeal],
      nights: draftNights,
      adults: 2,
      children: 0,
    });
  }, [draftProp, activeRoom, verifiedRate, draftMeal, draftNights]);

  const luxuryTotal = useMemo(
    () => (stayBreakdown ? alignToLuxury369Usd(stayBreakdown.guestTotalUsd) : null),
    [stayBreakdown]
  );

  const checkOutDate = useMemo(() => {
    const start = new Date(`${draftCheckIn}T00:00:00Z`);
    const end = new Date(start.getTime() + draftNights * 86400000);
    return Number.isNaN(end.getTime()) ? '2026-12-15' : end.toISOString().slice(0, 10);
  }, [draftCheckIn, draftNights]);

  const generatedDraftText = useMemo(() => {
    if (!draftProp || !activeRoom) return '';
    if (!stayBreakdown || !luxuryTotal) {
      return [
        `Thank you for your enquiry for ${draftProp.name} (${activeRoom.name}, ${draftCheckIn} to ${checkOutDate}).`,
        `We are confirming live villa availability and a better rate directly with the resort before preparing your offer PDF.`,
      ].join('\n');
    }
    const fallbackDraft = buildGuestQuotationDraft({
      guestName: composerTarget.label,
      resortName: draftProp.name,
      villaCategory: activeRoom.name,
      checkIn: draftCheckIn,
      checkOut: checkOutDate,
      mealPlan: draftMeal,
      transferType: draftProp.transferType,
      totalUsd: luxuryTotal.alignedUsd,
      tone: 'concise',
    });
    return (
      [
        `Thank you for your enquiry for ${draftProp.name} (${activeRoom.name}, ${draftCheckIn}–${checkOutDate}, ${draftMeal} + ${draftProp.transferType}).`,
        `We can secure a better rate at $${luxuryTotal.alignedUsd.toLocaleString()} all-inclusive (MV-TAX-2025-V1) subject to live villa confirmation — shall I share the formal offer PDF?`,
      ].join('\n') || fallbackDraft
    );
  }, [
    composerTarget.label,
    draftProp,
    activeRoom,
    stayBreakdown,
    luxuryTotal,
    draftCheckIn,
    checkOutDate,
    draftMeal,
  ]);

  useEffect(() => {
    setCustomDraftText(generatedDraftText);
  }, [generatedDraftText]);

  const forbiddenMatches = useMemo(
    () => checkLuxuryCopyPolicy(customDraftText),
    [customDraftText]
  );

  const parsedMsraEnquiries = useMemo(
    () => parseMsraEnquiryBatch(msraRawInput, msraResortCodeOverride),
    [msraRawInput, msraResortCodeOverride]
  );
  const followUpLead = parsedMsraEnquiries[Math.min(followUpLeadIndex, Math.max(0, parsedMsraEnquiries.length - 1))] || null;
  const followUpPrompts = useMemo(() => followUpLead ? buildMsraFollowUpPrompts(followUpLead) : [], [followUpLead]);

  const handleDownloadVCard = (item: ParsedMsraEnquiry) => {
    const vcf = buildContactVCard(item);
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.contactSaveName.replace(/[^a-zA-Z0-9_-]/g, '_')}.vcf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleIngestMsraGroup = async () => {
    if (!msraRawInput.trim() || parsedMsraEnquiries.length === 0 || busyKey === 'msra-ingest') {
      return;
    }
    setBusyKey('msra-ingest');
    setNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/msra-enquiries/ingest', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rawMessage: msraRawInput,
          resortCodeOverride: msraResortCodeOverride.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to ingest MSRA Enquiries message.');
      if (data.intel) setIntel(data.intel);


      const labels = parsedMsraEnquiries.map((p) => p.contactSaveName).join(', ');
      const msg =
        data.ingestedCount > 0
          ? `Ingested ${data.ingestedCount} MSRA Enquiries lead(s) as "${labels}" and staged draft-only approval reply. raw_contact_persisted = false.`
          : `Idempotent deduplication: "${labels}" already ingested in Customer Intelligence.`;
      setNotice({ tone: 'ok', text: msg });
      onDraftStaged?.(msg);
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Unable to ingest MSRA Enquiries message.' });
    } finally {
      setBusyKey(null);
    }
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleDownloadChecklist = () => {
    const blob = new Blob([ROLLOUT_CHECKLIST_MARKDOWN], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jev-nano-bot-whatsapp-rollout-checklist.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // --- Persisted Mutations ---
  const handleUpdateAccount = async (
    accountId: string,
    patch: Partial<{
      status: AccountStatus;
      historyScope: HistoryScope;
      captureFunded: boolean;
      capturePaused: boolean;
    }>,
    successMsg: string
  ) => {
    setBusyKey(`acc-${accountId}`);
    setNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/whatsapp/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Account update failed.');
      if (data.intel) setIntel(data.intel);
      setNotice({ tone: 'ok', text: successMsg });
      onDraftStaged?.(successMsg);
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Could not update connector settings.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleChatAuth = async (chat: CiWhatsappChat) => {
    setBusyKey(`chat-auth-${chat.id}`);
    setNotice(null);
    const nextAuthorized = !chat.authorizedForIntake;
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/whatsapp/chats/${encodeURIComponent(chat.id)}/authorize`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ authorizedForIntake: nextAuthorized }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chat authorization update failed.');
      if (data.intel) setIntel(data.intel);
      setNotice({
        tone: 'ok',
        text: nextAuthorized
          ? `Authorized selected chat ${chat.id} (${chat.maskedRef}) for JEV structured intake.`
          : `Paused intake authorization for chat ${chat.id} (${chat.maskedRef}).`,
      });
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Unable to update chat authorization.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunExtraction = async (chat: CiWhatsappChat) => {
    setBusyKey(`extract-${chat.id}`);
    setNotice(null);
    const providerMessageId = `wamid.${chat.id.toLowerCase()}.${Date.now().toString(36)}`;
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/intake/extract', {
        method: 'POST',
        headers,
        body: JSON.stringify({ chatId: chat.id, providerMessageId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Structured extraction failed.');
      if (data.intel) setIntel(data.intel);
      setNotice({
        tone: 'ok',
        text: data.deduplicated
          ? `Idempotent check: message ${providerMessageId} already extracted.`
          : `Extracted structured holiday enquiry (#${data.extractionId}) from ${chat.maskedRef} with AI-Extracted provenance and missing-field flags.`,
      });
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Structured extraction blocked.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleChecklistAdvance = async (item: CiChecklistItem) => {
    setBusyKey(`chk-${item.id}`);
    setNotice(null);
    const nextStatus: ChecklistStatus =
      item.status === 'Completed' || item.status === 'Checked' ? 'Pending' : 'Completed';
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/whatsapp/checklist/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checklist update failed.');
      if (data.intel) setIntel(data.intel);
      setNotice({ tone: 'ok', text: `${item.id} marked ${nextStatus}.` });
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Unable to update checklist item.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCustomerPrivacy = async (
    customer: CiCustomer,
    action: 'toggle_pause' | 'resolve_duplicate' | 'scrub_extractions'
  ) => {
    setBusyKey(`cust-${customer.id}-${action}`);
    setNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(
        `/api/whatsapp/customers/${encodeURIComponent(customer.id)}/privacy`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Privacy control failed.');
      if (data.intel) setIntel(data.intel);
      setNotice({
        tone: 'ok',
        text: `${customer.id} (${customer.maskedWhatsapp}): ${data.outcome?.summary || 'Updated.'}`,
      });
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Unable to apply privacy control.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleStageDraft = async () => {
    if (!customDraftText.trim() || busyKey === 'stage-draft') return;
    if (forbiddenMatches.length > 0) {
      setNotice({
        tone: 'guard',
        text: `Luxury hospitality copy guard: replace "${forbiddenMatches.join(', ')}" with "a better rate" before staging.`,
      });
      return;
    }

    setBusyKey('stage-draft');
    setNotice(null);
    const scrubbedBody = scrubRawContactText(customDraftText.trim());

    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/drafts/stage', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          customerId: composerTarget.customerId,
          chatId: composerTarget.chatId,
          contactHash: composerTarget.contactHash,
          maskedRef: composerTarget.maskedRef,
          threadLabel: composerTarget.label,
          propertyName: draftProp?.name || 'Maldives Resort',
          draftBody: scrubbedBody,
          luxuryUsdTotal: luxuryTotal?.alignedUsd ?? null,
          rateGateStatus:
            stayBreakdown && luxuryTotal
              ? 'VERIFIED (TTL <= 14d · MV-TAX-2025-V1)'
              : 'BLOCKED_UNVERIFIED_RATE',
          availabilityGateStatus: 'BLOCKED_UNCONFIRMED_AVAILABILITY',
          human_approved_to_send: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to stage draft.');
      if (data.intel) setIntel(data.intel);
      const msg = `Draft ${data.draftId} saved to the human approval queue (${composerTarget.maskedRef}). human_approved_to_send = false · raw_contact_persisted = false.`;
      setNotice({ tone: 'ok', text: msg });
      onDraftStaged?.(msg);
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Could not stage draft.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApprovalAction = async (
    approval: CiApprovalRecord,
    action: 'approve_manual_send' | 'mark_sent_manually' | 'revert_draft'
  ) => {
    setBusyKey(`apr-${approval.id}-${action}`);
    setNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/whatsapp/approvals/${encodeURIComponent(approval.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval update failed.');
      if (data.intel) setIntel(data.intel);
      setNotice({
        tone: 'ok',
        text: `${approval.id} (${approval.maskedRef}) → ${data.updated?.deliveryStatus}. Auto-send remains disabled; deliver manually via WhatsApp after sign-off.`,
      });
    } catch (err: any) {
      setNotice({ tone: 'guard', text: err.message || 'Could not update approval record.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAttemptDirectSend = () => {
    setNotice({
      tone: 'guard',
      text: 'Blocked by JEV Nano Bot governance: outbound WhatsApp messaging is locked to draft-only (human_approved_to_send = false). Stage, approve, then copy and send manually.',
    });
  };

  return (
    <div className="space-y-6">
      {/* 4-Column Executive KPI & Governance Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Existing Business Number</p>
          <p className={`text-base font-semibold ${werifyAccount ? accountStatusColor(werifyAccount.status) : 'text-slate-900'}`}>
            {loadingIntel
              ? 'Loading connector...'
              : werifyAccount
              ? `${werifyAccount.provider} · ${werifyAccount.status}`
              : 'Werify · Disconnected'}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {werifyAccount?.maskedNumber || '******3388'} · Selected chats only
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Selected History Intake</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {authorizedChatsCount}
            <span className="text-sm font-normal text-slate-500">/{chats.length}</span>
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {extractions.length} extractions · {whatsappEnquiriesCount} in pipeline
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Customer Intelligence</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {customers.length}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {duplicateFlagCount} duplicate review · raw_contact_persisted = false
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Draft-Only Approval Queue</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {pendingApprovalCount}
          </p>
          <p className="text-xs font-mono text-teal-800">
            human_approved_to_send = false · {checklistCompletedCount}/{checklist.length} rollout
          </p>
        </div>
      </section>

      {/* Toolbar: 5 Segmented Workspace Tabs + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['qr_sync', 'Live QR & All Chats'],
              ['intake', `Selected Chats & Intake (${authorizedChatsCount})`],
              ['customers', `Customer Intelligence (${customers.length})`],
              ['composer', `Draft Composer & Approvals (${approvals.length})`],
              ['rollout', `Connections & Rollout (${checklistCompletedCount}/${checklist.length || 12})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadChecklist}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Rollout Brief (.md)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              loadIntel();
              probeBridge();
            }}
            disabled={probing || loadingIntel}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probing || loadingIntel ? 'animate-spin' : ''}`} />
            <span>{probing ? 'Syncing...' : 'Refresh Connectors'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center gap-2.5 ${
            notice.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          {notice.tone === 'ok' ? (
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" />
          ) : (
            <Lock className="w-4 h-4 shrink-0 text-amber-700" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 0: LIVE WHATSAPP WEB QR SCANNER & ALL-CHATS SYNC                  */}
      {/* ===================================================================== */}
      {subTab === 'qr_sync' && (
        <WhatsAppWebQrPanel
          authHeaders={authHeaders}
          onImportedChat={(nextIntel, summaryText) => {
            if (nextIntel) setIntel(nextIntel);
            setNotice({ tone: 'ok', text: summaryText });
          }}
          onSendMessageToMsraParser={(rawMessageText, sourceTitle) => {
            setMsraRawInput(rawMessageText);
            setSubTab('intake');
            setNotice({
              tone: 'ok',
              text: `Loaded message from "${sourceTitle}" into the MSRA Enquiries Parser — review contact save name & click Ingest.`,
            });
          }}
        />
      )}

      {/* ===================================================================== */}
      {/* TAB 1: CONNECTIONS (WERIFY / TIMELINESAI / PULSE 8787) & 12-PT ROLLOUT */}
      {/* ===================================================================== */}
      {subTab === 'rollout' && (
        <div className="space-y-6">
          <WhatsAppConnect
            bridgeUrl={`http://127.0.0.1:${bridgeStatus?.port || 8787}`}
            bridgeReachable={Boolean(bridgeStatus?.reachable)}
            sessionLinked={Boolean(bridgeStatus?.sessionLinked)}
            syncedChatsCount={bridgeStatus?.syncedChatsCount || 0}
            probing={probing}
            onProbeBridge={probeBridge}
            onScanClick={() => setSubTab('qr_sync')}
          />

          {/* 3-Column Connector Matrix */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {accounts.map((acc) => {
              const isWerify = acc.provider === 'Werify';
              const isTimelines = acc.provider === 'TimelinesAI';
              const isPulse = acc.provider === 'Pulse/Baileys';
              const busy = busyKey === `acc-${acc.id}`;

              return (
                <div
                  key={acc.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="min-w-0">
                        <p className="text-xs font-mono text-slate-500 uppercase tracking-wide">
                          {acc.provider} · {acc.maskedNumber}
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900 mt-0.5">
                          {acc.accountLabel}
                        </h3>
                      </div>
                      <span
                        className={`text-xs font-mono font-semibold whitespace-nowrap ${accountStatusColor(
                          acc.status
                        )}`}
                      >
                        {acc.status}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600">
                      <div className="flex items-center justify-between">
                        <span>History Scope</span>
                        <span className="font-mono text-slate-900">{acc.historyScope}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Capture Funding</span>
                        <span
                          className={`font-mono font-medium ${
                            acc.captureFunded ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {acc.captureFunded ? 'Confirmed' : 'Not Yet Funded'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Capture State</span>
                        <span
                          className={`font-mono font-medium ${
                            acc.capturePaused ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {acc.capturePaused ? 'Paused' : 'Ready / Guarded'}
                        </span>
                      </div>
                      {isPulse && bridgeStatus && (
                        <div className="flex items-center justify-between">
                          <span>Loopback 127.0.0.1:8787</span>
                          <span
                            className={`font-mono font-medium ${
                              bridgeStatus.reachable ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {bridgeStatus.reachable
                              ? `${bridgeStatus.syncedChatsCount} chats`
                              : 'Stopped / Unbound'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-100 space-y-1">
                      <p className="text-[11px] font-medium text-slate-500">
                        {isTimelines
                          ? 'Webhook Event Subscriptions'
                          : isPulse
                          ? 'Loopback Verification Endpoints'
                          : 'Selected-History Intake Events'}
                      </p>
                      <p className="text-[11px] font-mono text-slate-700 leading-relaxed">
                        {acc.webhookEvents.join(' · ')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    {isWerify && (
                      <>
                        {acc.status !== 'Connected' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleUpdateAccount(
                                acc.id,
                                { status: 'Connected' },
                                'Werify existing business line (******3388) marked Connected after QR re-pairing. Zero QR secrets stored.'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Confirm QR Re-Paired</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleUpdateAccount(
                                acc.id,
                                { status: 'Disconnected' },
                                'Werify connector (******3388) marked Disconnected — disconnect alert logged.'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            <span>Simulate Disconnect</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleUpdateAccount(
                              acc.id,
                              { captureFunded: !acc.captureFunded },
                              !acc.captureFunded
                                ? 'Confirmed Werify selected-history capture funding.'
                                : 'Reverted Werify capture funding confirmation.'
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <span>{acc.captureFunded ? 'Funding Confirmed' : 'Confirm Funding'}</span>
                        </button>
                      </>
                    )}

                    {isTimelines && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleUpdateAccount(
                            acc.id,
                            {
                              status:
                                acc.status === 'Connected' ? 'Unregistered' : 'Awaiting QR Pairing',
                            },
                            acc.status === 'Connected'
                              ? 'TimelinesAI workspace reset to Unregistered.'
                              : 'TimelinesAI team workspace queued for WhatsApp QR registration.'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>
                          {acc.status === 'Unregistered'
                            ? 'Stage QR Registration'
                            : 'Reset Status'}
                        </span>
                      </button>
                    )}

                    {isPulse && (
                      <button
                        type="button"
                        disabled={probing}
                        onClick={probeBridge}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                        <span>Probe 8787 /status</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleUpdateAccount(
                          acc.id,
                          { capturePaused: !acc.capturePaused },
                          acc.capturePaused
                            ? `Resumed capture guard on ${acc.provider}.`
                            : `Paused capture on ${acc.provider} (zero ingestion until resumed).`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      {acc.capturePaused ? (
                        <PlayCircle className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <PauseCircle className="w-3.5 h-3.5 text-amber-700" />
                      )}
                      <span>{acc.capturePaused ? 'Resume' : 'Pause'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </section>

          {/* 12-Point Section-12 Rollout Checklist + Pulse 8787 Runbook */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    6-Stage Pilot &amp; 12-Point Connection Checklist
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Existing number (******3388) · Selected chats first · Never store QR codes or
                    session tokens
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-teal-800 font-semibold">
                  {checklistCompletedCount}/{checklist.length} Complete
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {checklist.map((item) => {
                  const done = item.status === 'Checked' || item.status === 'Completed';
                  const statusTone = done
                    ? 'text-emerald-700'
                    : item.status === 'Designed'
                    ? 'text-teal-800'
                    : 'text-amber-700';

                  return (
                    <div
                      key={item.id}
                      className="p-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-[11px] font-mono text-slate-500">
                          {item.id} · {item.phaseLabel} · {item.ownerBot}
                        </p>
                        <p className="text-xs font-medium text-slate-900 leading-relaxed">
                          {item.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`text-xs font-mono font-semibold ${statusTone}`}>
                          {item.status}
                        </span>
                        <button
                          type="button"
                          disabled={busyKey === `chk-${item.id}`}
                          onClick={() => handleChecklistAdvance(item)}
                          className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          {done ? 'Reopen' : 'Mark Done'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="border-b border-slate-200 pb-3 space-y-1">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-teal-800" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Local Pulse / Baileys 8787 Runbook
                  </h2>
                </div>
                <p className="text-xs text-slate-500">
                  AsifMs-MacBook-Pro.local · learnersds-dev/atoll-desk-november-27 (bridge/* only)
                </p>
              </div>

              <div className="space-y-3">
                {BRIDGE_VERIFICATION_STEPS.map((step) => (
                  <div
                    key={step.id}
                    className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-900">{step.title}</h3>
                        <p className="text-[11px] text-slate-600 mt-0.5">{step.detail}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(step.id, step.command)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        {copiedKey === step.id ? (
                          <Check className="w-3 h-3 text-emerald-700" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === step.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <pre className="p-2.5 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto">
                      <code>{step.command}</code>
                    </pre>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
                <p className="font-semibold text-slate-900">Mandatory Security &amp; Governance Invariants</p>
                <p>· Zero QR pairing codes, session tokens, or auth secrets stored in records</p>
                <p>· Outbound locked to draft-only (human_approved_to_send = false)</p>
                <p>· Masked contact references only (raw_contact_persisted = false)</p>
                <p>· Idempotent deduplication via provider_message_id on every intake run</p>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: SELECTED CHATS & STRUCTURED INTAKE + INTERCEPTED LEADS QUEUE   */}
      {/* ===================================================================== */}
      {subTab === 'intake' && (
        <div className="space-y-6">
          {/* MSRA Enquiries Group Parser & Standardized Contact Save Formatter */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  MSRA Enquiries Group Intake &amp; Contact Save Formatter
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Parses website rate enquiries from the{' '}
                  <span className="font-medium text-slate-800">MSRA Enquiries</span> WhatsApp group
                  and formats contacts as{' '}
                  <span className="font-mono text-teal-800">
                    RESORT_FirstName_DD-DDMon_Villa_Occupancy
                  </span>{' '}
                  (e.g.{' '}
                  <span className="font-mono text-slate-700">
                    VELI_Cindy_06-18Feb_Sunset Ocean Villa_2 Adults
                  </span>
                  ).
                </p>
              </div>
              <span className="text-xs font-mono text-teal-800 font-medium">
                {parsedMsraEnquiries.length} enquiry parsed · raw_contact_persisted = false
              </span>
            </div>

            <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div className="xl:col-span-6 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700">
                    Paste MSRA Enquiries Message (single or batch)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMsraRawInput(SAMPLE_MSRA_ENQUIRY);
                      setMsraResortCodeOverride('');
                    }}
                    className="text-xs font-medium text-teal-800 hover:text-teal-900"
                  >
                    Load One&amp;Only Reethi Rah Sample
                  </button>
                </div>
                <textarea
                  rows={11}
                  value={msraRawInput}
                  onChange={(e) => setMsraRawInput(e.target.value)}
                  placeholder="New rate enquiry from the One&Only Reethi Rah website..."
                  className="w-full p-3 rounded-lg border border-slate-300 font-mono text-xs leading-relaxed text-slate-900 resize-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <span className="font-medium">Resort Code Override</span>
                    <input
                      type="text"
                      value={msraResortCodeOverride}
                      onChange={(e) => setMsraResortCodeOverride(e.target.value.toUpperCase())}
                      placeholder="Auto (OOR, VELI...)"
                      className="w-32 h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs uppercase"
                    />
                  </label>


                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={parsedMsraEnquiries.length === 0 || busyKey === 'msra-ingest'}
                    onClick={handleIngestMsraGroup}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {busyKey === 'msra-ingest'
                        ? 'Ingesting...'
                        : 'Save to Customer Intelligence & Stage Draft'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMsraRawInput('')}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="xl:col-span-6 space-y-3">
                <p className="text-xs font-medium text-slate-700">
                  Live Standardized Contact Preview &amp; Extracted Fields
                </p>
                {parsedMsraEnquiries.length === 0 ? (
                  <div className="p-6 rounded-lg border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                    Paste a message from the MSRA Enquiries WhatsApp group to preview the contact
                    save name and structured fields.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {parsedMsraEnquiries.map((item) => (
                      <div
                        key={item.dedupeKey}
                        className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                          <div className="min-w-0 space-y-1">
                            <p className="text-[11px] font-mono text-slate-500 uppercase tracking-wide">
                              Contact Save Name ({item.resortCode} · {item.dateRangeShort})
                            </p>
                            <p className="text-sm font-mono font-semibold text-teal-900 break-all">
                              {item.contactSaveName}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => copyText(item.dedupeKey, item.contactSaveName)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                            >
                              {copiedKey === item.dedupeKey ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedKey === item.dedupeKey ? 'Copied' : 'Copy Name'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadVCard(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-medium text-teal-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Save .vcf</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                          <div>
                            <p className="text-[11px] text-slate-500">Resort</p>
                            <p className="font-medium text-slate-900">
                              {item.resortName} ({item.resortCode})
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Dates &amp; Stay</p>
                            <p className="font-mono text-slate-900 tabular-nums">
                              {item.checkIn} → {item.checkOut} ({item.nights}n)
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Villa Category</p>
                            <p className="font-medium text-slate-900">{item.villaType}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Occupancy</p>
                            <p className="font-medium text-slate-900">{item.occupancyLabel}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Country</p>
                            <p className="font-medium text-slate-900">{item.country}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Masked Reference</p>
                            <p className="font-mono text-slate-900">
                              {item.maskedPhone} · {item.maskedEmail}
                            </p>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-500">
                          Local .vcf download uses your full contact name for Apple/Google Contacts;
                          only masked references ({item.maskedPhone} · {item.contactHash}) are saved
                          to Customer Intelligence.
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {parsedMsraEnquiries.length > 0 && followUpLead && (
                <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-teal-950">Four-step maximum follow-up sequence</p>
                      <p className="text-[11px] text-teal-800">Draft-only. No automatic messages are sent. Verified URLs are required before links are inserted.</p>
                    </div>
                    <select value={Math.min(followUpLeadIndex, parsedMsraEnquiries.length - 1)} onChange={(event) => setFollowUpLeadIndex(Number(event.target.value))} className="max-w-full rounded border border-teal-300 bg-white px-2 py-1 text-xs">
                      {parsedMsraEnquiries.map((lead, index) => <option key={lead.dedupeKey} value={index}>{lead.contactSaveName}</option>)}
                    </select>
                  </div>
                  {followUpPrompts.map((prompt, index) => {
                    const key = followUpLead.dedupeKey + '-prompt-' + index;
                    return <div key={key} className="rounded-md border border-teal-100 bg-white p-3">
                      <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-semibold text-slate-700">{index + 1}. {prompt.step}</p><button type="button" onClick={() => copyText(key, prompt.text)} className="text-[11px] text-teal-800 underline">{copiedKey === key ? 'Copied' : 'Copy draft'}</button></div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">{prompt.text}</p>
                    </div>;
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Selected-History Chat Authorization Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Selected-History Chat Authorization &amp; JEV Intake
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Authorize individual enquiry chats, inspect history windows &amp; message counts,
                  and run deduplicated structured extraction.
                </p>
              </div>
              <span className="text-xs font-mono text-teal-800 font-medium">
                {authorizedChatsCount} of {chats.length} chats authorized
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="py-3 px-4 font-semibold">Chat &amp; Masked Ref</th>
                    <th className="py-3 px-4 font-semibold">History Preview</th>
                    <th className="py-3 px-4 font-semibold">Latest Enquiry Excerpt</th>
                    <th className="py-3 px-4 font-semibold">Authorization</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {chats.map((chat) => (
                    <tr key={chat.id} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-4 align-top">
                        <p className="font-mono text-[11px] text-slate-500">
                          {chat.id} · {chat.maskedRef}
                        </p>
                        <p className="font-semibold text-slate-900 mt-0.5">{chat.threadTitle}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {chat.waitingOnUs ? 'Waiting on desk reply' : 'Monitoring'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <p className="font-mono font-medium text-slate-900 tabular-nums">
                          {chat.messageCount} messages
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{chat.historyWindow}</p>
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-md">
                        <p className="text-slate-700 leading-relaxed line-clamp-2">
                          {scrubRawContactText(chat.lastMessagePreview)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <p
                          className={`font-mono font-semibold ${
                            chat.authorizedForIntake ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {chat.authorizedForIntake ? 'Authorized' : 'Hold / Unselected'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {chat.authorizedBy ? `By ${chat.authorizedBy}` : 'Requires sign-off'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyKey === `chat-auth-${chat.id}`}
                            onClick={() => handleToggleChatAuth(chat)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            {chat.authorizedForIntake ? 'Pause Chat' : 'Authorize'}
                          </button>
                          <button
                            type="button"
                            disabled={
                              !chat.authorizedForIntake || busyKey === `extract-${chat.id}`
                            }
                            onClick={() => handleRunExtraction(chat)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {busyKey === `extract-${chat.id}` ? 'Extracting...' : 'Extract'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setComposerTargetMode('chat');
                              setSelectedChatId(chat.id);
                              setSubTab('composer');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-teal-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Draft
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Read-Only MSRA Intercepted Threads (Masked) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    MSRA Read-Only Intercepted Threads ({filteredLeads.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Masked references (******4170) only · Promote qualified leads to the verified
                    quotation pipeline.
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      ['all', 'All'],
                      ['waiting', 'Waiting on Desk'],
                      ['hot', 'HOT Tier'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setLeadFilter(key);
                        setSelectedLeadIdx(0);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        leadFilter === key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSelectedLeadIdx(0);
                  }}
                  placeholder="Search masked thread label, resort mention, or OSINT profile..."
                  className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
              {filteredLeads.slice(0, 30).map((lead, idx) => {
                const contact = maskContactIdentifier(lead.jid);
                return (
                  <div
                    key={`${lead.jid}-${idx}`}
                    className="p-4 flex items-start justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {contact.masked} · {contact.hash} · Score {lead.score}/100 · {lead.tier}
                        {contact.isLid ? ' · @lid backfill check' : ''}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 truncate">{lead.name}</p>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {scrubRawContactText(lead.last_preview)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLeadIdx(idx);
                          setComposerTargetMode('lead');
                          setSubTab('composer');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => onPromoteInterceptedLead(lead)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 whitespace-nowrap shrink-0"
                      >
                        <span>Promote</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: CUSTOMER INTELLIGENCE (PROVENANCE, DUPLICATES & PRIVACY)       */}
      {/* ===================================================================== */}
      {subTab === 'customers' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-teal-800" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Canonical Customer Intelligence Directory
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    4-level provenance tracking (Verified · Customer-Provided · AI-Extracted ·
                    Unknown) · Ambiguous matches flagged for human review, never auto-merged.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-slate-600">
                {duplicateFlagCount} duplicate review open
              </span>
            </div>

            <div className="divide-y divide-slate-200">
              {customers.map((cust) => {
                const custExtractions = extractions.filter((e) => e.customerId === cust.id);
                return (
                  <div key={cust.id} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-[11px] font-mono text-slate-500">
                          {cust.id} · {cust.maskedWhatsapp} · {cust.contactHash} · Status:{' '}
                          <span className="text-slate-900 font-semibold">{cust.customerStatus}</span>
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900">
                          {cust.displayLabel}
                        </h3>
                        <p className="text-xs text-slate-600">
                          Owner: {cust.assignedAgent} · Follow-up:{' '}
                          <span className="font-mono text-slate-900">{cust.nextFollowUp}</span> ·
                          Capture:{' '}
                          <span
                            className={`font-mono font-medium ${
                              cust.capturePaused ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {cust.capturePaused ? 'Paused' : 'Active'}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {cust.duplicateReviewFlag && (
                          <button
                            type="button"
                            disabled={busyKey === `cust-${cust.id}-resolve_duplicate`}
                            onClick={() => handleCustomerPrivacy(cust, 'resolve_duplicate')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Confirm Distinct Identity</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === `cust-${cust.id}-toggle_pause`}
                          onClick={() => handleCustomerPrivacy(cust, 'toggle_pause')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          {cust.capturePaused ? (
                            <PlayCircle className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <PauseCircle className="w-3.5 h-3.5 text-amber-700" />
                          )}
                          <span>{cust.capturePaused ? 'Resume Capture' : 'Pause Capture'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `cust-${cust.id}-scrub_extractions`}
                          onClick={() => handleCustomerPrivacy(cust, 'scrub_extractions')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Scrub Data</span>
                        </button>
                      </div>
                    </div>

                    {cust.duplicateReviewFlag && cust.duplicateNote && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                        <div>
                          <span className="font-semibold">Human Duplicate Review Required: </span>
                          <span>{cust.duplicateNote}</span>
                        </div>
                      </div>
                    )}

                    {/* Provenance Fact Strip */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                      <div>
                        <p className="text-[11px] text-slate-500">Email Reference</p>
                        <p className="font-mono text-slate-900 mt-0.5">{cust.maskedEmail}</p>
                        <p className={`text-[11px] font-medium mt-0.5 ${provenanceColor(cust.emailProvenance)}`}>
                          Provenance: {cust.emailProvenance}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Market / Country</p>
                        <p className="font-medium text-slate-900 mt-0.5">{cust.country}</p>
                        <p className={`text-[11px] font-medium mt-0.5 ${provenanceColor(cust.countryProvenance)}`}>
                          Provenance: {cust.countryProvenance}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Saved Preferences</p>
                        <p className="text-slate-800 mt-0.5 leading-relaxed">
                          {cust.preferencesNote}
                        </p>
                      </div>
                    </div>

                    {/* Linked AI Extractions */}
                    {custExtractions.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                          Structured Holiday Extractions ({custExtractions.length})
                        </p>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          {custExtractions.map((ex) => (
                            <div
                              key={ex.id}
                              className="p-3.5 rounded-lg border border-slate-200 bg-white text-xs space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="font-semibold text-slate-900">{ex.resortName}</p>
                                  <p className="text-[11px] font-mono text-slate-500">
                                    {ex.checkIn} → {ex.checkOut} · {ex.mealPlan} · {ex.guestsSummary}
                                  </p>
                                </div>
                                <span
                                  className={`text-[11px] font-mono font-semibold whitespace-nowrap ${provenanceColor(
                                    ex.resortProvenance
                                  )}`}
                                >
                                  {ex.resortProvenance} ({ex.confidencePct}%)
                                </span>
                              </div>
                              <p className="text-slate-600">
                                {ex.villaCategory} · {ex.transfers}
                                {ex.budgetUsd ? ` · Est. Budget $${ex.budgetUsd.toLocaleString()}` : ''}
                              </p>
                              <p className="text-[11px] font-mono text-slate-600">
                                Received by Atoll Desk: {new Date(ex.receivedAt).toLocaleString('en-GB', {
                                  timeZone: 'Indian/Maldives',
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                  hour12: false,
                                })} MVT
                              </p>
                              <p className="text-[11px] font-mono text-slate-500">
                                msg_id: {ex.providerMessageId}
                              </p>
                              {ex.missingFields.length > 0 && (
                                <p className="text-[11px] text-amber-800">
                                  Missing before quote: {ex.missingFields.join(' · ')}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: DRAFT-ONLY COMPOSER & PERSISTENT HUMAN APPROVAL QUEUE          */}
      {/* ===================================================================== */}
      {subTab === 'composer' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Luxury Draft Composer */}
          <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-200 pb-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Draft-Only Outbound Composer
                </h2>
                <span className="text-xs font-mono text-teal-800">1–3 Lines · Luxury Standard</span>
              </div>
              <p className="text-xs text-slate-500">
                Target:{' '}
                <span className="font-mono text-slate-900">{composerTarget.maskedRef}</span> (
                <span className="font-mono">{composerTarget.contactHash}</span>)
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium text-slate-700">Selected WhatsApp Thread</span>
                <select
                  value={composerTargetMode === 'chat' ? selectedChatId : '__lead__'}
                  onChange={(e) => {
                    if (e.target.value === '__lead__') {
                      setComposerTargetMode('lead');
                    } else {
                      setComposerTargetMode('chat');
                      setSelectedChatId(e.target.value);
                    }
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  {chats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.maskedRef} — {c.threadTitle}
                    </option>
                  ))}
                  {activeLead && (
                    <option value="__lead__">
                      MSRA Lead — {activeLead.name}
                    </option>
                  )}
                </select>
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium text-slate-700">Verified Resort Context</span>
                <select
                  value={draftPropId}
                  onChange={(e) => {
                    const nextProp = properties.find((p) => p.id === e.target.value);
                    setDraftPropId(e.target.value);
                    if (nextProp?.rooms[0]) setDraftRoomId(nextProp.rooms[0].id);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.atoll} Atoll)
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Check-in</span>
                <input
                  type="date"
                  value={draftCheckIn}
                  onChange={(e) => setDraftCheckIn(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-xs"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Nights</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={draftNights}
                    onChange={(e) =>
                      setDraftNights(Math.max(1, Math.min(30, Number(e.target.value) || 1)))
                    }
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">Meal Plan</span>
                  <select
                    value={draftMeal}
                    onChange={(e) => setDraftMeal(e.target.value as MealPlan)}
                    className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white text-xs"
                  >
                    <option value="BB">BB</option>
                    <option value="HB">HB</option>
                    <option value="FB">FB</option>
                    <option value="AI">AI</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="text-xs text-slate-600 space-y-1 py-2.5 border-y border-slate-100">
              <div className="flex items-center justify-between">
                <span>MV-TAX-2025-V1 Verified Quote</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {stayBreakdown && luxuryTotal
                    ? `$${luxuryTotal.alignedUsd.toLocaleString()} (digit sum → ${luxuryTotal.digitalRoot})`
                    : 'BLOCKED_UNVERIFIED_RATE'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Uses &ldquo;a better rate&rdquo; phrasing · USD digits sum to 3, 6, or 9 · Offer PDF
                sent only after human approval
              </p>
            </div>

            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-slate-700">Draft Reply Text (PII Auto-Scrubbed)</span>
              <textarea
                rows={4}
                value={customDraftText}
                onChange={(e) => setCustomDraftText(e.target.value)}
                className="w-full p-3 rounded-lg border border-slate-300 text-xs leading-relaxed text-slate-900 resize-none"
              />
            </label>

            {forbiddenMatches.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
                <span>
                  Luxury copy guard: avoid &ldquo;{forbiddenMatches.join(', ')}&rdquo; — use
                  &ldquo;a better rate&rdquo; instead.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleStageDraft}
                disabled={busyKey === 'stage-draft'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>
                  {busyKey === 'stage-draft' ? 'Staging...' : 'Stage to Approval Queue'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => copyText('composer-draft', customDraftText)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'composer-draft' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'composer-draft' ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                type="button"
                onClick={handleAttemptDirectSend}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Auto-Send Blocked</span>
              </button>
            </div>
          </section>

          {/* Right: Persistent Human Approval Queue */}
          <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Human Commercial Approval Queue ({approvals.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every outbound reply and quotation draft requires explicit human sign-off before
                  manual WhatsApp delivery.
                </p>
              </div>
              <span className="text-xs font-mono text-amber-800 font-semibold">
                {pendingApprovalCount} awaiting sign-off
              </span>
            </div>

            <div className="divide-y divide-slate-200">
              {approvals.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No staged WhatsApp drafts in the approval queue yet.
                </div>
              ) : (
                approvals.map((apr) => (
                  <div key={apr.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-[11px] font-mono text-slate-500">
                          {apr.id} · {apr.maskedRef} · {apr.contactHash}
                          {apr.luxuryUsdTotal
                            ? ` · $${apr.luxuryUsdTotal.toLocaleString()} USD`
                            : ''}
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900">
                          {apr.propertyName} — {apr.threadLabel}
                        </h3>
                        <p className="text-[11px] font-mono text-slate-600">
                          Rate: {apr.rateGateStatus} · Availability: {apr.availabilityGateStatus}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono font-semibold whitespace-nowrap ${
                          apr.deliveryStatus === 'Sent Manually & Logged'
                            ? 'text-emerald-700'
                            : apr.humanApprovedToSend
                            ? 'text-teal-800'
                            : 'text-amber-700'
                        }`}
                      >
                        {apr.deliveryStatus}
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                      {apr.draftText}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11px] font-mono text-slate-500">
                        {apr.humanApprovedToSend && apr.approvedBy
                          ? `Approved by ${apr.approvedBy} (${apr.approvedAt}) · Manual delivery only`
                          : 'human_approved_to_send = false · raw_contact_persisted = false'}
                      </p>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyText(apr.id, apr.draftText)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          {copiedKey === apr.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey === apr.id ? 'Copied' : 'Copy Text'}</span>
                        </button>

                        {!apr.humanApprovedToSend && (
                          <button
                            type="button"
                            disabled={busyKey === `apr-${apr.id}-approve_manual_send`}
                            onClick={() => handleApprovalAction(apr, 'approve_manual_send')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Approve for Manual Send</span>
                          </button>
                        )}

                        {apr.humanApprovedToSend &&
                          apr.deliveryStatus !== 'Sent Manually & Logged' && (
                            <button
                              type="button"
                              disabled={busyKey === `apr-${apr.id}-mark_sent_manually`}
                              onClick={() => handleApprovalAction(apr, 'mark_sent_manually')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Log Manual Send</span>
                            </button>
                          )}

                        {apr.humanApprovedToSend && (
                          <button
                            type="button"
                            disabled={busyKey === `apr-${apr.id}-revert_draft`}
                            onClick={() => handleApprovalAction(apr, 'revert_draft')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Return to Draft
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
