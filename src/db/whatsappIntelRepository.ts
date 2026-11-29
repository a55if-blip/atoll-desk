import crypto from 'crypto';
import { asc, desc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured, withTransientDbRetry } from './index.ts';
import {
  ciAiExtractions,
  ciApprovalRecords,
  ciCustomers,
  ciRolloutChecklist,
  ciWhatsappChats,
  whatsappAccounts,
} from './schema.ts';
import { insertAuditEventRow } from './financeRepository.ts';

export type ProvenanceLevel = 'Verified' | 'Customer-Provided' | 'AI-Extracted' | 'Unknown';
export type AccountStatus = 'Disconnected' | 'Awaiting QR Pairing' | 'Connected' | 'Unregistered';
export type HistoryScope = 'selected_chats' | 'all_authorized' | 'new_only';
export type ChecklistStatus = 'Checked' | 'Designed' | 'Pending' | 'Completed';
export type DeliveryStatus =
  | 'Draft Staged'
  | 'Human Approved (Manual Send Ready)'
  | 'Sent Manually & Logged';

export interface WhatsAppAccountDto {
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

export interface CiCustomerDto {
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

export interface CiWhatsappChatDto {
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

export interface CiAiExtractionDto {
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
}

export interface CiApprovalRecordDto {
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

export interface CiChecklistItemDto {
  id: string;
  stageNumber: number;
  phaseLabel: string;
  title: string;
  status: ChecklistStatus;
  ownerBot: string;
}

export interface WhatsAppIntelState {
  accounts: WhatsAppAccountDto[];
  customers: CiCustomerDto[];
  chats: CiWhatsappChatDto[];
  extractions: CiAiExtractionDto[];
  approvals: CiApprovalRecordDto[];
  checklist: CiChecklistItemDto[];
  rolloutConfig: {
    selectedNumberPolicy: 'existing';
    historyImportPolicy: 'selected';
    humanApprovedToSendDefault: false;
    rawContactPersisted: false;
    neverStoreQrOrSessionSecrets: true;
  };
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function stampUtc(): string {
  return `${getTodayIsoDate()} ${new Date().toISOString().slice(11, 16)} UTC`;
}

export function scrubRawPii(input: string): string {
  return input
    .replace(/\b\d{7,15}@s\.whatsapp\.net\b/gi, '[REDACTED_JID]')
    .replace(/\b\d{7,15}@lid\b/gi, '[REDACTED_LID]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/(\+?\d[\d\s\-()]{7,18}\d)/g, '[REDACTED_PHONE]');
}

const FORBIDDEN_SECRET_PATTERNS = [
  /qr[_-]?code/i,
  /pairing[_-]?secret/i,
  /session[_-]?token/i,
  /baileys[_-]?creds/i,
  /auth[_-]?secret/i,
];

export function containsSecretMaterial(input: string): boolean {
  return FORBIDDEN_SECRET_PATTERNS.some((rx) => rx.test(input));
}

function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

const SEED_ACCOUNTS = [
  {
    id: 'wa-acc-werify',
    provider: 'Werify',
    accountLabel: 'Maldives Reservations & Sales Agent (Existing Business Line)',
    maskedNumber: '******3388',
    connectionMode: 'existing_qr',
    status: 'Disconnected',
    historyScope: 'selected_chats',
    captureFunded: false,
    capturePaused: false,
    webhookEventsJson: JSON.stringify([
      'chat.selected.authorized',
      'message.inbound.captured',
      'account.qr.disconnected',
    ]),
    lastCheckedAt: '2026-11-29 03:40 UTC',
  },
  {
    id: 'wa-acc-timelines',
    provider: 'TimelinesAI',
    accountLabel: 'Team Sales Workspace (Owner Active · Awaiting Number Registration)',
    maskedNumber: 'Unregistered',
    connectionMode: 'existing_qr',
    status: 'Unregistered',
    historyScope: 'selected_chats',
    captureFunded: false,
    capturePaused: false,
    webhookEventsJson: JSON.stringify([
      'message:received:new',
      'message:sent:new',
      'whatsapp:account:connected',
      'whatsapp:account:disconnected',
      'chat:responsible:assigned',
    ]),
    lastCheckedAt: '2026-11-29 03:40 UTC',
  },
  {
    id: 'wa-acc-pulse',
    provider: 'Pulse/Baileys',
    accountLabel: 'Local Loopback Bridge (127.0.0.1:8787 · Read-Only Stage Check)',
    maskedNumber: '******3388',
    connectionMode: 'existing_qr',
    status: 'Awaiting QR Pairing',
    historyScope: 'selected_chats',
    captureFunded: true,
    capturePaused: false,
    webhookEventsJson: JSON.stringify([
      'GET /status',
      'GET /chats',
      'GET /contacts',
      'bot_08_whatsapp_stage_check.py',
    ]),
    lastCheckedAt: '2026-11-29 03:40 UTC',
  },
];

const SEED_CUSTOMERS = [
  {
    id: 'CI-CUST-001',
    displayLabel: 'Guest Profile — Milaidhoo Honeymoon (Europe)',
    maskedWhatsapp: '******4170',
    contactHash: 'wa_7c41a0b94170',
    maskedEmail: 'e***@***-travel.ch',
    emailProvenance: 'Verified',
    country: 'Switzerland',
    countryProvenance: 'Verified',
    assignedAgent: 'Mohamed Asif (Sales Desk)',
    customerStatus: 'Active',
    duplicateReviewFlag: false,
    duplicateNote: null,
    authorizedChat: true,
    authorizedBy: 'Mohamed Asif',
    capturePaused: false,
    preferencesNote: 'Water Pool Villa, seaplane transfer, late check-out request, honeymoon amenities.',
    nextFollowUp: '2026-11-30',
  },
  {
    id: 'CI-CUST-002',
    displayLabel: 'Guest Profile — Soneva Fushi Family Villa (UK)',
    maskedWhatsapp: '******8821',
    contactHash: 'wa_91b2e4c78821',
    maskedEmail: 'k***@***mail.co.uk',
    emailProvenance: 'Customer-Provided',
    country: 'United Kingdom',
    countryProvenance: 'Customer-Provided',
    assignedAgent: 'Mohamed Asif (Sales Desk)',
    customerStatus: 'Quoted',
    duplicateReviewFlag: false,
    duplicateNote: null,
    authorizedChat: true,
    authorizedBy: 'Mohamed Asif',
    capturePaused: false,
    preferencesNote: '2-bedroom beach villa with slide, Half Board, vegetarian dining preference.',
    nextFollowUp: '2026-12-01',
  },
  {
    id: 'CI-CUST-003',
    displayLabel: 'Guest Profile — JOALI / Patina Split-Stay (UAE)',
    maskedWhatsapp: '******6504',
    contactHash: 'wa_4d88f1a36504',
    maskedEmail: 'Unverified / Pending',
    emailProvenance: 'Unknown',
    country: 'United Arab Emirates',
    countryProvenance: 'AI-Extracted',
    assignedAgent: 'Hussain M. (Commercial Lead)',
    customerStatus: 'New',
    duplicateReviewFlag: true,
    duplicateNote:
      'Possible match with prior email enquiry (m***@***group.ae) for December 2026 festive dates. Flagged for human verification — never auto-merged.',
    authorizedChat: true,
    authorizedBy: 'Mohamed Asif',
    capturePaused: false,
    preferencesNote: 'Festive 7-night split stay, private yacht or speedboat preferred, privacy focused.',
    nextFollowUp: '2026-11-29',
  },
  {
    id: 'CI-CUST-004',
    displayLabel: 'Agency Partner — B2B Luxury Concierge (Germany)',
    maskedWhatsapp: '******1932',
    contactHash: 'wa_3f09c2d51932',
    maskedEmail: 'r***@***reisen.de',
    emailProvenance: 'Verified',
    country: 'Germany',
    countryProvenance: 'Verified',
    assignedAgent: 'Mohamed Asif (Sales Desk)',
    customerStatus: 'Active',
    duplicateReviewFlag: false,
    duplicateNote: null,
    authorizedChat: false,
    authorizedBy: null,
    capturePaused: false,
    preferencesNote: 'Recurring B2B partner requesting net/commissionable resort rates for Q1 2027.',
    nextFollowUp: '2026-12-03',
  },
];

const SEED_CHATS = [
  {
    id: 'CI-CHAT-101',
    accountId: 'wa-acc-werify',
    customerId: 'CI-CUST-001',
    providerChatId: 'werify_chat_4170_milaidhoo',
    threadTitle: 'Milaidhoo Baa Atoll — Dec 10–15 Honeymoon Enquiry',
    maskedRef: '******4170',
    authorizedForIntake: true,
    authorizedBy: 'Mohamed Asif',
    historyWindow: 'Last 30 days (Selected)',
    messageCount: 18,
    waitingOnUs: true,
    lastMessagePreview:
      'Hi, could you check if Water Pool Villa is available Dec 10 to Dec 15 on Half Board with seaplane transfers for 2 adults?',
  },
  {
    id: 'CI-CHAT-102',
    accountId: 'wa-acc-werify',
    customerId: 'CI-CUST-002',
    providerChatId: 'werify_chat_8821_soneva',
    threadTitle: 'Soneva Fushi — Family 2BR Villa + Seaplane Quote',
    maskedRef: '******8821',
    authorizedForIntake: true,
    authorizedBy: 'Mohamed Asif',
    historyWindow: 'Last 14 days (Selected)',
    messageCount: 24,
    waitingOnUs: true,
    lastMessagePreview:
      'Thanks for the villa overview! Can you confirm total USD including taxes and transfers for 2 adults + 2 children (ages 7 & 10)?',
  },
  {
    id: 'CI-CHAT-103',
    accountId: 'wa-acc-werify',
    customerId: 'CI-CUST-003',
    providerChatId: 'werify_chat_6504_patina',
    threadTitle: 'Patina / JOALI — Dec Festive 7-Night Private Transfer',
    maskedRef: '******6504',
    authorizedForIntake: true,
    authorizedBy: 'Mohamed Asif',
    historyWindow: 'Last 7 days (Selected)',
    messageCount: 9,
    waitingOnUs: true,
    lastMessagePreview:
      'Looking for 7 nights late December, overwater pool villa, speedboat transfer from Male. Do you have a better rate than direct?',
  },
  {
    id: 'CI-CHAT-104',
    accountId: 'wa-acc-werify',
    customerId: 'CI-CUST-004',
    providerChatId: 'werify_chat_1932_b2b',
    threadTitle: 'B2B Partner — Q1 2027 Resort Contracting & Availability',
    maskedRef: '******1932',
    authorizedForIntake: false,
    authorizedBy: null,
    historyWindow: 'Preview pending authorization (90 days)',
    messageCount: 41,
    waitingOnUs: false,
    lastMessagePreview:
      'Please hold capture until we authorize this B2B partner thread for JEV Nano Bot selected-history import.',
  },
];

const SEED_EXTRACTIONS = [
  {
    customerId: 'CI-CUST-001',
    chatId: 'CI-CHAT-101',
    providerMessageId: 'wamid.werify.101.001',
    resortName: 'Milaidhoo Maldives',
    resortProvenance: 'Customer-Provided',
    checkIn: '2026-12-10',
    checkOut: '2026-12-15',
    guestsSummary: '2 Adults (Honeymoon)',
    villaCategory: 'Water Pool Villa',
    mealPlan: 'HB',
    transfers: 'Seaplane (Round-trip MLE)',
    budgetUsd: 16500,
    missingFieldsJson: JSON.stringify(['Live resort availability confirmation', 'Flight arrival times at MLE']),
    confidencePct: 94,
    sourceExcerpt:
      'Water Pool Villa Dec 10 to Dec 15 on Half Board with seaplane transfers for 2 adults.',
  },
  {
    customerId: 'CI-CUST-002',
    chatId: 'CI-CHAT-102',
    providerMessageId: 'wamid.werify.102.001',
    resortName: 'Soneva Fushi',
    resortProvenance: 'Customer-Provided',
    checkIn: '2026-12-18',
    checkOut: '2026-12-24',
    guestsSummary: '2 Adults, 2 Children (7 & 10 yrs)',
    villaCategory: '2 Bedroom Crusoe Suite with Pool',
    mealPlan: 'HB',
    transfers: 'Seaplane (Round-trip MLE)',
    budgetUsd: 34000,
    missingFieldsJson: JSON.stringify(['Child supplementary transfer tariff confirmation']),
    confidencePct: 91,
    sourceExcerpt:
      'Confirm total USD including taxes and transfers for 2 adults + 2 children (ages 7 & 10).',
  },
  {
    customerId: 'CI-CUST-003',
    chatId: 'CI-CHAT-103',
    providerMessageId: 'wamid.werify.103.001',
    resortName: 'Patina Maldives, Fari Islands',
    resortProvenance: 'AI-Extracted',
    checkIn: '2026-12-26',
    checkOut: '2027-01-02',
    guestsSummary: '2 Adults (Ages/count pending)',
    villaCategory: 'One Bedroom Water Pool Villa',
    mealPlan: 'Unknown',
    transfers: 'Luxury Speedboat (Fari Islands)',
    budgetUsd: null,
    missingFieldsJson: JSON.stringify([
      'Exact check-in/check-out dates',
      'Preferred meal plan (BB/HB/FB)',
      'Compulsory Festive Eve gala dinner verification',
      'Duplicate identity human review',
    ]),
    confidencePct: 76,
    sourceExcerpt:
      '7 nights late December, overwater pool villa, speedboat transfer from Male.',
  },
];

const SEED_APPROVALS = [
  {
    id: 'APR-WA-001',
    customerId: 'CI-CUST-001',
    chatId: 'CI-CHAT-101',
    contactHash: 'wa_7c41a0b94170',
    maskedRef: '******4170',
    threadLabel: 'Milaidhoo Baa Atoll — Dec 10–15 Honeymoon Enquiry',
    propertyName: 'Milaidhoo Maldives',
    draftText:
      'Thank you for your enquiry for Milaidhoo Maldives (Water Pool Villa, Dec 10–15, HB + Seaplane).\nWe can secure a better rate at $15,696 all-inclusive (MV-TAX-2025-V1) subject to live villa confirmation — shall I share the formal offer PDF?',
    luxuryUsdTotal: 15696,
    rateGateStatus: 'VERIFIED (TTL <= 14d · MV-TAX-2025-V1)',
    availabilityGateStatus: 'BLOCKED_UNCONFIRMED_AVAILABILITY',
    humanApprovedToSend: false,
    approvedBy: null,
    approvedAt: null,
    deliveryStatus: 'Draft Staged',
    rawContactPersisted: false,
  },
  {
    id: 'APR-WA-002',
    customerId: 'CI-CUST-003',
    chatId: 'CI-CHAT-103',
    contactHash: 'wa_4d88f1a36504',
    maskedRef: '******6504',
    threadLabel: 'Patina / JOALI — Dec Festive 7-Night Private Transfer',
    propertyName: 'Patina Maldives, Fari Islands',
    draftText:
      'Thank you for reaching out for a festive 7-night overwater pool villa stay with speedboat transfers.\nCould you share your exact travel dates and preferred meal plan so we can verify live resort availability and prepare a better rate offer PDF?',
    luxuryUsdTotal: null,
    rateGateStatus: 'BLOCKED_UNVERIFIED_RATE',
    availabilityGateStatus: 'BLOCKED_UNCONFIRMED_AVAILABILITY',
    humanApprovedToSend: false,
    approvedBy: null,
    approvedAt: null,
    deliveryStatus: 'Draft Staged',
    rawContactPersisted: false,
  },
];

// Exact 12-Point Connection & Pilot Checklist from Section 12 of the Rollout Brief
const SEED_CHECKLIST = [
  {
    id: 'CHK-01',
    stageNumber: 1,
    phaseLabel: 'Stage 1 · Connection',
    title: 'Inspect existing Werify account & confirm existing business WhatsApp registration',
    status: 'Checked',
    ownerBot: 'JEV-WA-01 (Connector)',
  },
  {
    id: 'CHK-02',
    stageNumber: 1,
    phaseLabel: 'Stage 1 · Connection',
    title: 'Identify existing business WhatsApp number (Maldives Reservations & Sales Agent · ******3388)',
    status: 'Checked',
    ownerBot: 'JEV-WA-01 (Connector)',
  },
  {
    id: 'CHK-03',
    stageNumber: 1,
    phaseLabel: 'Stage 1 · Connection',
    title: 'Inspect TimelinesAI team workspace (Owner permissions active; webhook subscriptions mapped)',
    status: 'Checked',
    ownerBot: 'JEV-WA-01 (Connector)',
  },
  {
    id: 'CHK-04',
    stageNumber: 1,
    phaseLabel: 'Stage 1 · Connection',
    title: 'Re-pair existing business WhatsApp number (******3388) via Werify QR without new archive',
    status: 'Pending',
    ownerBot: 'Human Operator (QR Scan)',
  },
  {
    id: 'CHK-05',
    stageNumber: 2,
    phaseLabel: 'Stage 2 · Intake',
    title: 'Select individual customer and enquiry chats for authorized selected-history import',
    status: 'Pending',
    ownerBot: 'Human Operator + JEV-WA-02',
  },
  {
    id: 'CHK-06',
    stageNumber: 2,
    phaseLabel: 'Stage 2 · Intake',
    title: 'Preview history periods and message counts per selected chat before starting capture',
    status: 'Pending',
    ownerBot: 'JEV-WA-02 (Intake)',
  },
  {
    id: 'CHK-07',
    stageNumber: 2,
    phaseLabel: 'Stage 2 · Intake',
    title: 'Confirm history capture scope, permissions, and Werify capture funding before import',
    status: 'Pending',
    ownerBot: 'Commercial Admin',
  },
  {
    id: 'CHK-08',
    stageNumber: 2,
    phaseLabel: 'Stage 2 · Intake',
    title: 'Start authorized selected-chat capture and verify idempotent JEV message ingestion',
    status: 'Pending',
    ownerBot: 'JEV-WA-02 (Intake)',
  },
  {
    id: 'CHK-09',
    stageNumber: 3,
    phaseLabel: 'Stage 3 · Customer Intelligence',
    title: 'Design canonical JEV customer identity schema, 4-level provenance & duplicate review guard',
    status: 'Designed',
    ownerBot: 'JEV-CI-03 (Identity)',
  },
  {
    id: 'CHK-10',
    stageNumber: 4,
    phaseLabel: 'Stage 4 · Sales Workflow',
    title: 'Design human approval queue, draft-only outbound lock & zero-PII permission controls',
    status: 'Designed',
    ownerBot: 'JEV-SALES-04 (Drafts)',
  },
  {
    id: 'CHK-11',
    stageNumber: 5,
    phaseLabel: 'Stage 5 · Team Workflow',
    title: 'Validate customer matching, missing-field flags, and evidence-backed sales quotation drafts',
    status: 'Pending',
    ownerBot: 'Sales Desk + JEV-SALES-04',
  },
  {
    id: 'CHK-12',
    stageNumber: 6,
    phaseLabel: 'Stage 6 · Production',
    title: 'Enable disconnect alerting, capture pause switch, and customer deletion/correction controls',
    status: 'Designed',
    ownerBot: 'JEV-OPS-06 (Governance)',
  },
];

let intelSeedPromise: Promise<void> | null = null;

const memoryIntel = {
  initialized: false,
  accounts: [] as WhatsAppAccountDto[],
  customers: [] as CiCustomerDto[],
  chats: [] as CiWhatsappChatDto[],
  extractions: [] as CiAiExtractionDto[],
  approvals: [] as CiApprovalRecordDto[],
  checklist: [] as CiChecklistItemDto[],
  nextExtractionId: 1,
};

function ensureMemoryIntelSeeded() {
  if (memoryIntel.initialized) return;
  const nowIso = new Date().toISOString();
  memoryIntel.accounts = SEED_ACCOUNTS.map((a) => ({
    id: a.id,
    provider: a.provider,
    accountLabel: a.accountLabel,
    maskedNumber: a.maskedNumber,
    connectionMode: a.connectionMode,
    status: a.status as AccountStatus,
    historyScope: a.historyScope as HistoryScope,
    captureFunded: a.captureFunded,
    capturePaused: a.capturePaused,
    webhookEvents: safeJsonArray(a.webhookEventsJson),
    lastCheckedAt: a.lastCheckedAt,
  }));
  memoryIntel.customers = SEED_CUSTOMERS.map((c) => ({
    ...c,
    emailProvenance: c.emailProvenance as ProvenanceLevel,
    countryProvenance: c.countryProvenance as ProvenanceLevel,
  }));
  memoryIntel.chats = SEED_CHATS.map((ch) => ({ ...ch }));
  memoryIntel.extractions = SEED_EXTRACTIONS.map((ex, idx) => ({
    id: idx + 1,
    customerId: ex.customerId,
    chatId: ex.chatId,
    providerMessageId: ex.providerMessageId,
    resortName: ex.resortName,
    resortProvenance: ex.resortProvenance as ProvenanceLevel,
    checkIn: ex.checkIn,
    checkOut: ex.checkOut,
    guestsSummary: ex.guestsSummary,
    villaCategory: ex.villaCategory,
    mealPlan: ex.mealPlan,
    transfers: ex.transfers,
    budgetUsd: ex.budgetUsd,
    missingFields: safeJsonArray(ex.missingFieldsJson),
    confidencePct: ex.confidencePct,
    sourceExcerpt: ex.sourceExcerpt,
    createdAt: nowIso,
  }));
  memoryIntel.nextExtractionId = memoryIntel.extractions.length + 1;
  memoryIntel.approvals = SEED_APPROVALS.map((ap) => ({
    ...ap,
    deliveryStatus: ap.deliveryStatus as DeliveryStatus,
    rawContactPersisted: false as const,
    createdAt: nowIso,
  }));
  memoryIntel.checklist = SEED_CHECKLIST.map((ck) => ({
    ...ck,
    status: ck.status as ChecklistStatus,
  }));
  memoryIntel.initialized = true;
}

export async function ensureWhatsAppIntelSeeded(): Promise<void> {
  if (!isDatabaseConfigured()) {
    ensureMemoryIntelSeeded();
    return;
  }
  if (intelSeedPromise) {
    return intelSeedPromise;
  }

  intelSeedPromise = (async () => {
    await withTransientDbRetry(async () => {
      const existing = await db.select().from(whatsappAccounts).limit(1);
      if (existing.length > 0) return;

      await db.transaction(async (tx) => {
        const recheck = await tx.select().from(whatsappAccounts).limit(1);
        if (recheck.length > 0) return;

        await tx.insert(whatsappAccounts).values(SEED_ACCOUNTS).onConflictDoNothing();
        await tx.insert(ciCustomers).values(SEED_CUSTOMERS).onConflictDoNothing();
        await tx.insert(ciWhatsappChats).values(SEED_CHATS).onConflictDoNothing();
        await tx.insert(ciAiExtractions).values(SEED_EXTRACTIONS).onConflictDoNothing();
        await tx.insert(ciApprovalRecords).values(SEED_APPROVALS).onConflictDoNothing();
        await tx.insert(ciRolloutChecklist).values(SEED_CHECKLIST).onConflictDoNothing();
      });
    });
  })().catch((err) => {
    intelSeedPromise = null;
    throw err;
  });

  return intelSeedPromise;
}

export async function getWhatsAppIntelState(): Promise<WhatsAppIntelState> {
  await ensureWhatsAppIntelSeeded();

  if (!isDatabaseConfigured()) {
    return {
      accounts: [...memoryIntel.accounts].sort((a, b) => a.id.localeCompare(b.id)),
      customers: [...memoryIntel.customers].sort((a, b) => a.id.localeCompare(b.id)),
      chats: [...memoryIntel.chats].sort((a, b) => a.id.localeCompare(b.id)),
      extractions: [...memoryIntel.extractions].sort((a, b) => b.id - a.id),
      approvals: [...memoryIntel.approvals].reverse(),
      checklist: [...memoryIntel.checklist].sort((a, b) => a.id.localeCompare(b.id)),
      rolloutConfig: {
        selectedNumberPolicy: 'existing',
        historyImportPolicy: 'selected',
        humanApprovedToSendDefault: false,
        rawContactPersisted: false,
        neverStoreQrOrSessionSecrets: true,
      },
    };
  }

  return await withTransientDbRetry(async () => {
    const [accRows, custRows, chatRows, extRows, aprRows, chkRows] = await Promise.all([
      db.select().from(whatsappAccounts).orderBy(asc(whatsappAccounts.id)),
      db.select().from(ciCustomers).orderBy(asc(ciCustomers.id)),
      db.select().from(ciWhatsappChats).orderBy(asc(ciWhatsappChats.id)),
      db.select().from(ciAiExtractions).orderBy(desc(ciAiExtractions.id)),
      db.select().from(ciApprovalRecords).orderBy(desc(ciApprovalRecords.createdAt)),
      db.select().from(ciRolloutChecklist).orderBy(asc(ciRolloutChecklist.id)),
    ]);

    return {
      accounts: accRows.map((a) => ({
        id: a.id,
        provider: a.provider,
        accountLabel: a.accountLabel,
        maskedNumber: a.maskedNumber,
        connectionMode: a.connectionMode,
        status: a.status as AccountStatus,
        historyScope: a.historyScope as HistoryScope,
        captureFunded: a.captureFunded,
        capturePaused: a.capturePaused,
        webhookEvents: safeJsonArray(a.webhookEventsJson),
        lastCheckedAt: a.lastCheckedAt,
      })),
      customers: custRows.map((c) => ({
        id: c.id,
        displayLabel: c.displayLabel,
        maskedWhatsapp: c.maskedWhatsapp,
        contactHash: c.contactHash,
        maskedEmail: c.maskedEmail,
        emailProvenance: c.emailProvenance as ProvenanceLevel,
        country: c.country,
        countryProvenance: c.countryProvenance as ProvenanceLevel,
        assignedAgent: c.assignedAgent,
        customerStatus: c.customerStatus,
        duplicateReviewFlag: c.duplicateReviewFlag,
        duplicateNote: c.duplicateNote,
        authorizedChat: c.authorizedChat,
        authorizedBy: c.authorizedBy,
        capturePaused: c.capturePaused,
        preferencesNote: c.preferencesNote,
        nextFollowUp: c.nextFollowUp,
      })),
      chats: chatRows.map((ch) => ({
        id: ch.id,
        accountId: ch.accountId,
        customerId: ch.customerId,
        providerChatId: ch.providerChatId,
        threadTitle: ch.threadTitle,
        maskedRef: ch.maskedRef,
        authorizedForIntake: ch.authorizedForIntake,
        authorizedBy: ch.authorizedBy,
        historyWindow: ch.historyWindow,
        messageCount: ch.messageCount,
        waitingOnUs: ch.waitingOnUs,
        lastMessagePreview: ch.lastMessagePreview,
      })),
      extractions: extRows.map((ex) => ({
        id: ex.id,
        customerId: ex.customerId,
        chatId: ex.chatId,
        providerMessageId: ex.providerMessageId,
        resortName: ex.resortName,
        resortProvenance: ex.resortProvenance as ProvenanceLevel,
        checkIn: ex.checkIn,
        checkOut: ex.checkOut,
        guestsSummary: ex.guestsSummary,
        villaCategory: ex.villaCategory,
        mealPlan: ex.mealPlan,
        transfers: ex.transfers,
        budgetUsd: ex.budgetUsd,
        missingFields: safeJsonArray(ex.missingFieldsJson),
        confidencePct: ex.confidencePct,
        sourceExcerpt: ex.sourceExcerpt,
        createdAt: ex.createdAt.toISOString(),
      })),
      approvals: aprRows.map((ap) => ({
        id: ap.id,
        customerId: ap.customerId,
        chatId: ap.chatId,
        contactHash: ap.contactHash,
        maskedRef: ap.maskedRef,
        threadLabel: ap.threadLabel,
        propertyName: ap.propertyName,
        draftText: ap.draftText,
        luxuryUsdTotal: ap.luxuryUsdTotal,
        rateGateStatus: ap.rateGateStatus,
        availabilityGateStatus: ap.availabilityGateStatus,
        humanApprovedToSend: ap.humanApprovedToSend,
        approvedBy: ap.approvedBy,
        approvedAt: ap.approvedAt,
        deliveryStatus: ap.deliveryStatus as DeliveryStatus,
        rawContactPersisted: false as const,
        createdAt: ap.createdAt.toISOString(),
      })),
      checklist: chkRows.map((ck) => ({
        id: ck.id,
        stageNumber: ck.stageNumber,
        phaseLabel: ck.phaseLabel,
        title: ck.title,
        status: ck.status as ChecklistStatus,
        ownerBot: ck.ownerBot,
      })),
      rolloutConfig: {
        selectedNumberPolicy: 'existing',
        historyImportPolicy: 'selected',
        humanApprovedToSendDefault: false,
        rawContactPersisted: false,
        neverStoreQrOrSessionSecrets: true,
      },
    };
  });
}

export async function updateWhatsAppAccountTx(payload: {
  accountId: string;
  status?: AccountStatus;
  historyScope?: HistoryScope;
  captureFunded?: boolean;
  capturePaused?: boolean;
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (!isDatabaseConfigured()) {
    const prev = memoryIntel.accounts.find((a) => a.id === payload.accountId);
    if (!prev) throw new Error('WhatsApp connector account not found.');
    const nextStatus = payload.status ?? prev.status;
    const nextScope = payload.historyScope ?? prev.historyScope;
    const nextFunded =
      typeof payload.captureFunded === 'boolean' ? payload.captureFunded : prev.captureFunded;
    const nextPaused =
      typeof payload.capturePaused === 'boolean' ? payload.capturePaused : prev.capturePaused;
    prev.status = nextStatus;
    prev.historyScope = nextScope;
    prev.captureFunded = nextFunded;
    prev.capturePaused = nextPaused;
    prev.lastCheckedAt = stampUtc();

    if (payload.accountId === 'wa-acc-werify' && nextStatus === 'Connected') {
      const chk4 = memoryIntel.checklist.find((c) => c.id === 'CHK-04');
      if (chk4) chk4.status = 'Completed';
    }
    if (payload.accountId === 'wa-acc-werify' && nextFunded) {
      const chk7 = memoryIntel.checklist.find((c) => c.id === 'CHK-07');
      if (chk7) chk7.status = 'Completed';
    }
    const updatedMem = {
      provider: prev.provider,
      maskedNumber: prev.maskedNumber,
      status: nextStatus,
      historyScope: nextScope,
      captureFunded: nextFunded,
      capturePaused: nextPaused,
    };
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Governance',
      action: `Updated ${updatedMem.provider} Connector (${updatedMem.maskedNumber})`,
      detail: `Status: ${updatedMem.status} · Scope: ${updatedMem.historyScope} · Funded: ${updatedMem.captureFunded} · Paused: ${updatedMem.capturePaused}. Zero QR/session secrets stored.`,
    });
    return updatedMem;
  }

  const updated = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(whatsappAccounts)
        .where(eq(whatsappAccounts.id, payload.accountId));
      if (!existing[0]) {
        throw new Error('WhatsApp connector account not found.');
      }
      const prev = existing[0];
      const nextStatus = payload.status ?? (prev.status as AccountStatus);
      const nextScope = payload.historyScope ?? (prev.historyScope as HistoryScope);
      const nextFunded =
        typeof payload.captureFunded === 'boolean' ? payload.captureFunded : prev.captureFunded;
      const nextPaused =
        typeof payload.capturePaused === 'boolean' ? payload.capturePaused : prev.capturePaused;

      await tx
        .update(whatsappAccounts)
        .set({
          status: nextStatus,
          historyScope: nextScope,
          captureFunded: nextFunded,
          capturePaused: nextPaused,
          lastCheckedAt: stampUtc(),
          updatedAt: new Date(),
        })
        .where(eq(whatsappAccounts.id, payload.accountId));

      // Auto-sync Section 12 checklist progress when Werify QR pairing or funding is confirmed
      if (payload.accountId === 'wa-acc-werify' && nextStatus === 'Connected') {
        await tx
          .update(ciRolloutChecklist)
          .set({ status: 'Completed', updatedAt: new Date() })
          .where(eq(ciRolloutChecklist.id, 'CHK-04'));
      }
      if (payload.accountId === 'wa-acc-werify' && nextFunded) {
        await tx
          .update(ciRolloutChecklist)
          .set({ status: 'Completed', updatedAt: new Date() })
          .where(eq(ciRolloutChecklist.id, 'CHK-07'));
      }

      return {
        provider: prev.provider,
        maskedNumber: prev.maskedNumber,
        status: nextStatus,
        historyScope: nextScope,
        captureFunded: nextFunded,
        capturePaused: nextPaused,
      };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Governance',
    action: `Updated ${updated.provider} Connector (${updated.maskedNumber})`,
    detail: `Status: ${updated.status} · Scope: ${updated.historyScope} · Funded: ${updated.captureFunded} · Paused: ${updated.capturePaused}. Zero QR/session secrets stored.`,
  });

  return updated;
}

export async function toggleChatAuthorizationTx(payload: {
  chatId: string;
  authorizedForIntake: boolean;
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (!isDatabaseConfigured()) {
    const chat = memoryIntel.chats.find((c) => c.id === payload.chatId);
    if (!chat) throw new Error('WhatsApp chat thread not found.');
    chat.authorizedForIntake = payload.authorizedForIntake;
    chat.authorizedBy = payload.authorizedForIntake ? payload.actor : null;
    const cust = memoryIntel.customers.find((cu) => cu.id === chat.customerId);
    if (cust) {
      cust.authorizedChat = payload.authorizedForIntake;
      cust.authorizedBy = payload.authorizedForIntake ? payload.actor : null;
    }
    const result = {
      chatId: chat.id,
      maskedRef: chat.maskedRef,
      threadTitle: chat.threadTitle,
      authorizedForIntake: payload.authorizedForIntake,
    };
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Governance',
      action: `${result.authorizedForIntake ? 'Authorized' : 'Paused'} Selected Chat ${result.chatId}`,
      detail: `Ref ${result.maskedRef} (${result.threadTitle}) — selected-history scope enforced; raw_contact_persisted=false.`,
    });
    return result;
  }

  const result = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(ciWhatsappChats)
        .where(eq(ciWhatsappChats.id, payload.chatId));
      if (!rows[0]) throw new Error('WhatsApp chat thread not found.');
      const chat = rows[0];

      await tx
        .update(ciWhatsappChats)
        .set({
          authorizedForIntake: payload.authorizedForIntake,
          authorizedBy: payload.authorizedForIntake ? payload.actor : null,
          updatedAt: new Date(),
        })
        .where(eq(ciWhatsappChats.id, payload.chatId));

      await tx
        .update(ciCustomers)
        .set({
          authorizedChat: payload.authorizedForIntake,
          authorizedBy: payload.authorizedForIntake ? payload.actor : null,
          updatedAt: new Date(),
        })
        .where(eq(ciCustomers.id, chat.customerId));

      return {
        chatId: chat.id,
        maskedRef: chat.maskedRef,
        threadTitle: chat.threadTitle,
        authorizedForIntake: payload.authorizedForIntake,
      };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Governance',
    action: `${result.authorizedForIntake ? 'Authorized' : 'Paused'} Selected Chat ${result.chatId}`,
    detail: `Ref ${result.maskedRef} (${result.threadTitle}) — selected-history scope enforced; raw_contact_persisted=false.`,
  });

  return result;
}

export async function extractChatIntelligenceTx(payload: {
  chatId: string;
  providerMessageId: string;
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  const safeMsgId = payload.providerMessageId.replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
  if (!safeMsgId) {
    throw new Error('A valid providerMessageId is required for idempotent deduplication.');
  }

  if (!isDatabaseConfigured()) {
    const chat = memoryIntel.chats.find((c) => c.id === payload.chatId);
    if (!chat) throw new Error('WhatsApp chat thread not found.');
    if (!chat.authorizedForIntake) {
      throw new Error(
        'Selected-history guard: authorize this chat for intake before running JEV extraction.'
      );
    }
    const cust = memoryIntel.customers.find((cu) => cu.id === chat.customerId);
    if (cust?.capturePaused) {
      throw new Error('Capture is paused for this customer profile. Resume capture before extracting.');
    }
    const existing = memoryIntel.extractions.find((ex) => ex.providerMessageId === safeMsgId);
    if (existing) {
      await insertAuditEventRow({
        actor: payload.actor,
        domain: 'Sales',
        action: `Deduplicated JEV Intake (${safeMsgId})`,
        detail: `Chat ${chat.id} (${chat.maskedRef}) · provider_message_id=${safeMsgId} · provenance=AI-Extracted · raw_contact_persisted=false.`,
      });
      return { deduplicated: true, extractionId: existing.id, chat };
    }
    const preview = scrubRawPii(chat.lastMessagePreview);
    const lower = `${chat.threadTitle} ${preview}`.toLowerCase();
    const resortName = lower.includes('milaidhoo')
      ? 'Milaidhoo Maldives'
      : lower.includes('soneva')
      ? 'Soneva Fushi'
      : lower.includes('patina')
      ? 'Patina Maldives, Fari Islands'
      : lower.includes('joali')
      ? 'JOALI Maldives'
      : 'Maldives Luxury Resort (TBD)';
    const mealPlan = lower.includes('all inclusive') || lower.includes(' ai')
      ? 'AI'
      : lower.includes('full board') || lower.includes(' fb')
      ? 'FB'
      : lower.includes('half board') || lower.includes(' hb')
      ? 'HB'
      : 'Unknown';
    const transfers = lower.includes('seaplane')
      ? 'Seaplane (Round-trip MLE)'
      : lower.includes('speedboat') || lower.includes('yacht')
      ? 'Luxury Speedboat (MLE)'
      : 'Pending Transfer Confirmation';
    const missing: string[] = [];
    if (mealPlan === 'Unknown') missing.push('Preferred meal plan (BB/HB/FB/AI)');
    missing.push('Positive resort availability confirmation (Available)');
    missing.push('Verified supplier contract rate within RATE_TTL_DAYS = 14');

    const extractionId = memoryIntel.nextExtractionId++;
    memoryIntel.extractions.push({
      id: extractionId,
      customerId: chat.customerId,
      chatId: chat.id,
      providerMessageId: safeMsgId,
      resortName,
      resortProvenance: 'AI-Extracted',
      checkIn: '2026-12-15',
      checkOut: '2026-12-20',
      guestsSummary: lower.includes('children') ? '2 Adults, 2 Children' : '2 Adults',
      villaCategory: lower.includes('water')
        ? 'Overwater Pool Villa'
        : lower.includes('2br') || lower.includes('2-bedroom')
        ? '2-Bedroom Beach Pool Villa'
        : 'Pool Villa (Category Pending)',
      mealPlan,
      transfers,
      budgetUsd: null,
      missingFields: missing,
      confidencePct: 86,
      sourceExcerpt: preview.slice(0, 240),
      createdAt: new Date().toISOString(),
    });
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Sales',
      action: `Extracted Structured Enquiry #${extractionId}`,
      detail: `Chat ${chat.id} (${chat.maskedRef}) · provider_message_id=${safeMsgId} · provenance=AI-Extracted · raw_contact_persisted=false.`,
    });
    return { deduplicated: false, extractionId, chat };
  }

  const outcome = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const chatRows = await tx
        .select()
        .from(ciWhatsappChats)
        .where(eq(ciWhatsappChats.id, payload.chatId));
      if (!chatRows[0]) throw new Error('WhatsApp chat thread not found.');
      const chat = chatRows[0];

      if (!chat.authorizedForIntake) {
        throw new Error(
          'Selected-history guard: authorize this chat for intake before running JEV extraction.'
        );
      }

      const custRows = await tx
        .select()
        .from(ciCustomers)
        .where(eq(ciCustomers.id, chat.customerId));
      if (custRows[0]?.capturePaused) {
        throw new Error('Capture is paused for this customer profile. Resume capture before extracting.');
      }

      const existing = await tx
        .select()
        .from(ciAiExtractions)
        .where(eq(ciAiExtractions.providerMessageId, safeMsgId));
      if (existing[0]) {
        return { deduplicated: true, extractionId: existing[0].id, chat };
      }

      const preview = scrubRawPii(chat.lastMessagePreview);
      const lower = `${chat.threadTitle} ${preview}`.toLowerCase();
      const resortName = lower.includes('milaidhoo')
        ? 'Milaidhoo Maldives'
        : lower.includes('soneva')
        ? 'Soneva Fushi'
        : lower.includes('patina')
        ? 'Patina Maldives, Fari Islands'
        : lower.includes('joali')
        ? 'JOALI Maldives'
        : 'Maldives Luxury Resort (TBD)';

      const mealPlan = lower.includes('all inclusive') || lower.includes(' ai')
        ? 'AI'
        : lower.includes('full board') || lower.includes(' fb')
        ? 'FB'
        : lower.includes('half board') || lower.includes(' hb')
        ? 'HB'
        : 'Unknown';

      const transfers = lower.includes('seaplane')
        ? 'Seaplane (Round-trip MLE)'
        : lower.includes('speedboat') || lower.includes('yacht')
        ? 'Luxury Speedboat (MLE)'
        : 'Pending Transfer Confirmation';

      const missing: string[] = [];
      if (mealPlan === 'Unknown') missing.push('Preferred meal plan (BB/HB/FB/AI)');
      missing.push('Positive resort availability confirmation (Available)');
      missing.push('Verified supplier contract rate within RATE_TTL_DAYS = 14');

      const [inserted] = await tx
        .insert(ciAiExtractions)
        .values({
          customerId: chat.customerId,
          chatId: chat.id,
          providerMessageId: safeMsgId,
          resortName,
          resortProvenance: 'AI-Extracted',
          checkIn: '2026-12-15',
          checkOut: '2026-12-20',
          guestsSummary: lower.includes('children') ? '2 Adults, 2 Children' : '2 Adults',
          villaCategory: lower.includes('water')
            ? 'Overwater Pool Villa'
            : lower.includes('2br') || lower.includes('2-bedroom')
            ? '2-Bedroom Beach Pool Villa'
            : 'Pool Villa (Category Pending)',
          mealPlan,
          transfers,
          budgetUsd: null,
          missingFieldsJson: JSON.stringify(missing),
          confidencePct: 86,
          sourceExcerpt: preview.slice(0, 240),
        })
        .returning({ id: ciAiExtractions.id });

      return { deduplicated: false, extractionId: inserted.id, chat };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Sales',
    action: outcome.deduplicated
      ? `Deduplicated JEV Intake (${safeMsgId})`
      : `Extracted Structured Enquiry #${outcome.extractionId}`,
    detail: `Chat ${outcome.chat.id} (${outcome.chat.maskedRef}) · provider_message_id=${safeMsgId} · provenance=AI-Extracted · raw_contact_persisted=false.`,
  });

  return outcome;
}

export async function stageApprovalDraftTx(payload: {
  customerId?: string | null;
  chatId?: string | null;
  contactHash: string;
  maskedRef?: string;
  threadLabel: string;
  propertyName: string;
  draftBody: string;
  luxuryUsdTotal?: number | null;
  rateGateStatus?: string;
  availabilityGateStatus?: string;
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (containsSecretMaterial(payload.draftBody)) {
    throw new Error(
      'Security policy block: QR codes, session tokens, or auth secrets cannot be persisted in drafts.'
    );
  }

  const safeHash = payload.contactHash.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'wa_masked';
  const safeMasked =
    payload.maskedRef && /^\*+\d{4}$/.test(payload.maskedRef.trim())
      ? payload.maskedRef.trim()
      : `******${safeHash.slice(-4)}`;
  const safeLabel = scrubRawPii(payload.threadLabel).slice(0, 140);
  const safeProp = scrubRawPii(payload.propertyName).slice(0, 120);
  const safeBody = scrubRawPii(payload.draftBody).slice(0, 1500);
  const draftId = `WAD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  if (!isDatabaseConfigured()) {
    memoryIntel.approvals.push({
      id: draftId,
      customerId: payload.customerId || null,
      chatId: payload.chatId || null,
      contactHash: safeHash,
      maskedRef: safeMasked,
      threadLabel: safeLabel,
      propertyName: safeProp,
      draftText: safeBody,
      luxuryUsdTotal:
        typeof payload.luxuryUsdTotal === 'number' && Number.isFinite(payload.luxuryUsdTotal)
          ? payload.luxuryUsdTotal
          : null,
      rateGateStatus: (payload.rateGateStatus || 'VERIFIED (MV-TAX-2025-V1)').slice(0, 80),
      availabilityGateStatus: (
        payload.availabilityGateStatus || 'BLOCKED_UNCONFIRMED_AVAILABILITY'
      ).slice(0, 80),
      humanApprovedToSend: false,
      approvedBy: null,
      approvedAt: null,
      deliveryStatus: 'Draft Staged',
      rawContactPersisted: false,
      createdAt: new Date().toISOString(),
    });
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Sales',
      action: `Staged WhatsApp Draft ${draftId} (Draft-Only)`,
      detail: `Ref ${safeMasked} (${safeHash}) for ${safeProp}. human_approved_to_send=false, raw_contact_persisted=false.`,
    });
    return {
      draftId,
      contactHash: safeHash,
      maskedRef: safeMasked,
      human_approved_to_send: false as const,
      raw_contact_persisted: false as const,
    };
  }

  await withTransientDbRetry(async () => {
    await db.insert(ciApprovalRecords).values({
      id: draftId,
      customerId: payload.customerId || null,
      chatId: payload.chatId || null,
      contactHash: safeHash,
      maskedRef: safeMasked,
      threadLabel: safeLabel,
      propertyName: safeProp,
      draftText: safeBody,
      luxuryUsdTotal:
        typeof payload.luxuryUsdTotal === 'number' && Number.isFinite(payload.luxuryUsdTotal)
          ? payload.luxuryUsdTotal
          : null,
      rateGateStatus: (payload.rateGateStatus || 'VERIFIED (MV-TAX-2025-V1)').slice(0, 80),
      availabilityGateStatus: (
        payload.availabilityGateStatus || 'BLOCKED_UNCONFIRMED_AVAILABILITY'
      ).slice(0, 80),
      humanApprovedToSend: false,
      approvedBy: null,
      approvedAt: null,
      deliveryStatus: 'Draft Staged',
      rawContactPersisted: false,
    });
  });

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Sales',
    action: `Staged WhatsApp Draft ${draftId} (Draft-Only)`,
    detail: `Ref ${safeMasked} (${safeHash}) for ${safeProp}. human_approved_to_send=false, raw_contact_persisted=false.`,
  });

  return {
    draftId,
    contactHash: safeHash,
    maskedRef: safeMasked,
    human_approved_to_send: false as const,
    raw_contact_persisted: false as const,
  };
}

export async function reviewApprovalDraftTx(payload: {
  approvalId: string;
  action: 'approve_manual_send' | 'mark_sent_manually' | 'revert_draft';
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (!isDatabaseConfigured()) {
    const record = memoryIntel.approvals.find((a) => a.id === payload.approvalId);
    if (!record) throw new Error('Approval draft record not found.');
    if (payload.action === 'mark_sent_manually' && !record.humanApprovedToSend) {
      throw new Error(
        'Human commercial approval is mandatory before logging manual WhatsApp delivery.'
      );
    }
    const now = stampUtc();
    const nextApproved =
      payload.action === 'approve_manual_send' || payload.action === 'mark_sent_manually';
    const nextStatus: DeliveryStatus =
      payload.action === 'approve_manual_send'
        ? 'Human Approved (Manual Send Ready)'
        : payload.action === 'mark_sent_manually'
        ? 'Sent Manually & Logged'
        : 'Draft Staged';
    record.humanApprovedToSend = nextApproved;
    record.approvedBy = nextApproved ? payload.actor : null;
    record.approvedAt = nextApproved ? now : null;
    record.deliveryStatus = nextStatus;
    const updatedMem = {
      id: record.id,
      maskedRef: record.maskedRef,
      deliveryStatus: nextStatus,
    };
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Sales',
      action: `Approval Queue ${updatedMem.id} → ${updatedMem.deliveryStatus}`,
      detail: `Ref ${updatedMem.maskedRef} updated by ${payload.actor}. Manual WhatsApp delivery only; zero autonomous dispatch.`,
    });
    return updatedMem;
  }

  const updated = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(ciApprovalRecords)
        .where(eq(ciApprovalRecords.id, payload.approvalId));
      if (!rows[0]) throw new Error('Approval draft record not found.');
      const record = rows[0];

      if (payload.action === 'mark_sent_manually' && !record.humanApprovedToSend) {
        throw new Error(
          'Human commercial approval is mandatory before logging manual WhatsApp delivery.'
        );
      }

      const now = stampUtc();
      const nextApproved =
        payload.action === 'approve_manual_send' || payload.action === 'mark_sent_manually';
      const nextStatus: DeliveryStatus =
        payload.action === 'approve_manual_send'
          ? 'Human Approved (Manual Send Ready)'
          : payload.action === 'mark_sent_manually'
          ? 'Sent Manually & Logged'
          : 'Draft Staged';

      await tx
        .update(ciApprovalRecords)
        .set({
          humanApprovedToSend: nextApproved,
          approvedBy: nextApproved ? payload.actor : null,
          approvedAt: nextApproved ? now : null,
          deliveryStatus: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(ciApprovalRecords.id, payload.approvalId));

      return { id: record.id, maskedRef: record.maskedRef, deliveryStatus: nextStatus };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Sales',
    action: `Approval Queue ${updated.id} → ${updated.deliveryStatus}`,
    detail: `Ref ${updated.maskedRef} updated by ${payload.actor}. Manual WhatsApp delivery only; zero autonomous dispatch.`,
  });

  return updated;
}

export async function toggleChecklistItemTx(payload: {
  itemId: string;
  status: ChecklistStatus;
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (!isDatabaseConfigured()) {
    const row = memoryIntel.checklist.find((c) => c.id === payload.itemId);
    if (!row) throw new Error('Rollout checklist item not found.');
    row.status = payload.status;
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Governance',
      action: `Rollout Checklist ${row.id} → ${payload.status}`,
      detail: row.title,
    });
    return { id: row.id, title: row.title, status: payload.status };
  }

  const item = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(ciRolloutChecklist)
        .where(eq(ciRolloutChecklist.id, payload.itemId));
      if (!rows[0]) throw new Error('Rollout checklist item not found.');

      await tx
        .update(ciRolloutChecklist)
        .set({ status: payload.status, updatedAt: new Date() })
        .where(eq(ciRolloutChecklist.id, payload.itemId));

      return { id: rows[0].id, title: rows[0].title, status: payload.status };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Governance',
    action: `Rollout Checklist ${item.id} → ${item.status}`,
    detail: item.title,
  });

  return item;
}

export async function updateCustomerPrivacyTx(payload: {
  customerId: string;
  action: 'toggle_pause' | 'resolve_duplicate' | 'scrub_extractions';
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (!isDatabaseConfigured()) {
    const cust = memoryIntel.customers.find((c) => c.id === payload.customerId);
    if (!cust) throw new Error('Customer intelligence profile not found.');
    let outcome: { customerId: string; maskedWhatsapp: string; summary: string };
    if (payload.action === 'toggle_pause') {
      cust.capturePaused = !cust.capturePaused;
      outcome = {
        customerId: cust.id,
        maskedWhatsapp: cust.maskedWhatsapp,
        summary: cust.capturePaused ? 'Paused WhatsApp capture' : 'Resumed WhatsApp capture',
      };
    } else if (payload.action === 'resolve_duplicate') {
      cust.duplicateReviewFlag = false;
      cust.duplicateNote = `Reviewed and kept distinct by ${payload.actor} on ${getTodayIsoDate()}.`;
      outcome = {
        customerId: cust.id,
        maskedWhatsapp: cust.maskedWhatsapp,
        summary: 'Human duplicate identity review completed (kept distinct)',
      };
    } else {
      memoryIntel.extractions = memoryIntel.extractions.filter(
        (ex) => ex.customerId !== payload.customerId
      );
      cust.capturePaused = true;
      cust.preferencesNote = '[REDACTED BY DATA DELETION / CORRECTION REQUEST]';
      outcome = {
        customerId: cust.id,
        maskedWhatsapp: cust.maskedWhatsapp,
        summary: 'Scrubbed AI extractions & paused capture per data deletion request',
      };
    }
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Governance',
      action: `Customer Privacy Action (${outcome.customerId})`,
      detail: `${outcome.summary} for ${outcome.maskedWhatsapp}.`,
    });
    return outcome;
  }

  const outcome = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(ciCustomers)
        .where(eq(ciCustomers.id, payload.customerId));
      if (!rows[0]) throw new Error('Customer intelligence profile not found.');
      const cust = rows[0];

      if (payload.action === 'toggle_pause') {
        const nextPaused = !cust.capturePaused;
        await tx
          .update(ciCustomers)
          .set({ capturePaused: nextPaused, updatedAt: new Date() })
          .where(eq(ciCustomers.id, payload.customerId));
        return {
          customerId: cust.id,
          maskedWhatsapp: cust.maskedWhatsapp,
          summary: nextPaused ? 'Paused WhatsApp capture' : 'Resumed WhatsApp capture',
        };
      }

      if (payload.action === 'resolve_duplicate') {
        await tx
          .update(ciCustomers)
          .set({
            duplicateReviewFlag: false,
            duplicateNote: `Reviewed and kept distinct by ${payload.actor} on ${getTodayIsoDate()}.`,
            updatedAt: new Date(),
          })
          .where(eq(ciCustomers.id, payload.customerId));
        return {
          customerId: cust.id,
          maskedWhatsapp: cust.maskedWhatsapp,
          summary: 'Human duplicate identity review completed (kept distinct)',
        };
      }

      // scrub_extractions: delete customer AI extractions & mark preferences redacted
      await tx.delete(ciAiExtractions).where(eq(ciAiExtractions.customerId, payload.customerId));
      await tx
        .update(ciCustomers)
        .set({
          capturePaused: true,
          preferencesNote: '[REDACTED BY DATA DELETION / CORRECTION REQUEST]',
          updatedAt: new Date(),
        })
        .where(eq(ciCustomers.id, payload.customerId));

      return {
        customerId: cust.id,
        maskedWhatsapp: cust.maskedWhatsapp,
        summary: 'Scrubbed AI extractions & paused capture per data deletion request',
      };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Governance',
    action: `Customer Privacy Action (${outcome.customerId})`,
    detail: `${outcome.summary} for ${outcome.maskedWhatsapp}.`,
  });

  return outcome;
}

export async function ingestMsraEnquiryTx(payload: {
  resortName: string;
  resortCode: string;
  contactSaveName: string;
  contactHash: string;
  maskedPhone: string;
  maskedEmail: string;
  country: string;
  villaType: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  occupancyLabel: string;
  notes: string;
  dedupeKey: string;
  missingFields: string[];
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  if (containsSecretMaterial(`${payload.notes} ${payload.contactSaveName}`)) {
    throw new Error(
      'Security policy block: QR codes, session tokens, or auth secrets cannot be stored.'
    );
  }

  const safeHash =
    payload.contactHash.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) ||
    `wa_${crypto.randomBytes(6).toString('hex')}`;
  const safeMaskedPhone = /^\*+\d{4}$/.test(payload.maskedPhone.trim())
    ? payload.maskedPhone.trim()
    : '******0000';
  const safeMaskedEmail = payload.maskedEmail.includes('***')
    ? payload.maskedEmail.slice(0, 120)
    : 'Unverified / Pending';
  const safeContactSaveName = scrubRawPii(payload.contactSaveName).slice(0, 160);
  const safeResort = scrubRawPii(payload.resortName).slice(0, 120);
  const safeVilla = scrubRawPii(payload.villaType).slice(0, 120);
  const safeCountry = scrubRawPii(payload.country || 'Unknown').slice(0, 80);
  const safeNotes = scrubRawPii(payload.notes || '').slice(0, 500);
  const safeDedupeKey =
    payload.dedupeKey.replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96) ||
    `wamid.msra.${crypto.randomBytes(6).toString('hex')}`;

  if (!isDatabaseConfigured()) {
    const existingExt = memoryIntel.extractions.find(
      (ex) => ex.providerMessageId === safeDedupeKey
    );
    if (existingExt) {
      const dedupeOutcome = {
        deduplicated: true,
        customerId: existingExt.customerId,
        chatId: existingExt.chatId,
        extractionId: existingExt.id,
        approvalId: null as string | null,
        contactSaveName: safeContactSaveName,
      };
      await insertAuditEventRow({
        actor: payload.actor,
        domain: 'Sales',
        action: `Deduplicated MSRA Enquiries Intake (${safeContactSaveName})`,
        detail: `Group: MSRA Enquiries · Ref ${safeMaskedPhone} (${safeHash}) · ${safeResort} (${safeVilla}, ${payload.checkIn}–${payload.checkOut}, ${payload.occupancyLabel}). human_approved_to_send=false, raw_contact_persisted=false.`,
      });
      return dedupeOutcome;
    }

    let cust = memoryIntel.customers.find((c) => c.contactHash === safeHash);
    let customerId: string;
    if (cust) {
      customerId = cust.id;
      cust.displayLabel = safeContactSaveName;
      if (safeCountry !== 'Unknown') {
        cust.country = safeCountry;
        cust.countryProvenance = 'Customer-Provided';
      }
      cust.preferencesNote = `${safeResort} · ${safeVilla} · ${payload.occupancyLabel}${
        safeNotes ? ` · Notes: ${safeNotes}` : ''
      }`.slice(0, 400);
    } else {
      customerId = `CI-CUST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      memoryIntel.customers.push({
        id: customerId,
        displayLabel: safeContactSaveName,
        maskedWhatsapp: safeMaskedPhone,
        contactHash: safeHash,
        maskedEmail: safeMaskedEmail,
        emailProvenance: safeMaskedEmail.includes('@') ? 'Customer-Provided' : 'Unknown',
        country: safeCountry,
        countryProvenance: safeCountry !== 'Unknown' ? 'Customer-Provided' : 'Unknown',
        assignedAgent: 'Mohamed Asif (Sales Desk)',
        customerStatus: 'New',
        duplicateReviewFlag: false,
        duplicateNote: null,
        authorizedChat: true,
        authorizedBy: payload.actor,
        capturePaused: false,
        preferencesNote: `${safeResort} · ${safeVilla} · ${payload.occupancyLabel}${
          safeNotes ? ` · Notes: ${safeNotes}` : ''
        }`.slice(0, 400),
        nextFollowUp: getTodayIsoDate(),
      });
    }

    const chatId = `CI-MSRA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const providerChatId = `msra_enquiries_${safeDedupeKey}`;
    const preview = `MSRA Enquiries · ${safeResort} · ${safeVilla} · ${payload.checkIn} to ${payload.checkOut} (${payload.occupancyLabel})${
      safeNotes ? ` · ${safeNotes}` : ''
    }`.slice(0, 320);

    memoryIntel.chats.push({
      id: chatId,
      accountId: 'wa-acc-werify',
      customerId,
      providerChatId,
      threadTitle: `[MSRA Enquiries] ${safeContactSaveName}`,
      maskedRef: safeMaskedPhone,
      authorizedForIntake: true,
      authorizedBy: payload.actor,
      historyWindow: 'MSRA Enquiries Group (Live Intake)',
      messageCount: 1,
      waitingOnUs: true,
      lastMessagePreview: preview,
    });

    const extractionId = memoryIntel.nextExtractionId++;
    memoryIntel.extractions.push({
      id: extractionId,
      customerId,
      chatId,
      providerMessageId: safeDedupeKey,
      resortName: safeResort,
      resortProvenance: 'Customer-Provided',
      checkIn: payload.checkIn.slice(0, 20),
      checkOut: payload.checkOut.slice(0, 20),
      guestsSummary: payload.occupancyLabel.slice(0, 80),
      villaCategory: safeVilla,
      mealPlan: 'Unknown',
      transfers: 'Pending Transfer Confirmation',
      budgetUsd: null,
      missingFields: Array.isArray(payload.missingFields)
        ? payload.missingFields.slice(0, 8).map(String)
        : [],
      confidencePct: 98,
      sourceExcerpt: preview,
      createdAt: new Date().toISOString(),
    });

    const approvalId = `WAD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const draftText = [
      `Thank you for your enquiry for ${safeResort} (${safeVilla}, ${payload.checkIn} to ${payload.checkOut}, ${payload.occupancyLabel}).`,
      `Could you share your preferred meal plan so we can confirm live villa availability and prepare a better rate offer PDF?`,
    ].join('\n');

    memoryIntel.approvals.push({
      id: approvalId,
      customerId,
      chatId,
      contactHash: safeHash,
      maskedRef: safeMaskedPhone,
      threadLabel: safeContactSaveName,
      propertyName: safeResort,
      draftText,
      luxuryUsdTotal: null,
      rateGateStatus: 'BLOCKED_UNVERIFIED_RATE',
      availabilityGateStatus: 'BLOCKED_UNCONFIRMED_AVAILABILITY',
      humanApprovedToSend: false,
      approvedBy: null,
      approvedAt: null,
      deliveryStatus: 'Draft Staged',
      rawContactPersisted: false,
      createdAt: new Date().toISOString(),
    });

    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Sales',
      action: `Ingested MSRA Enquiries Lead → ${safeContactSaveName}`,
      detail: `Group: MSRA Enquiries · Ref ${safeMaskedPhone} (${safeHash}) · ${safeResort} (${safeVilla}, ${payload.checkIn}–${payload.checkOut}, ${payload.occupancyLabel}). human_approved_to_send=false, raw_contact_persisted=false.`,
    });

    return {
      deduplicated: false,
      customerId,
      chatId,
      extractionId,
      approvalId,
      contactSaveName: safeContactSaveName,
    };
  }

  const outcome = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      // 1. Idempotent deduplication check via provider_message_id
      const existingExt = await tx
        .select()
        .from(ciAiExtractions)
        .where(eq(ciAiExtractions.providerMessageId, safeDedupeKey));
      if (existingExt[0]) {
        return {
          deduplicated: true,
          customerId: existingExt[0].customerId,
          chatId: existingExt[0].chatId,
          extractionId: existingExt[0].id,
          approvalId: null as string | null,
          contactSaveName: safeContactSaveName,
        };
      }

      // 2. Match or create canonical customer (never auto-merge ambiguous contacts; exact hash match only)
      const existingCust = await tx
        .select()
        .from(ciCustomers)
        .where(eq(ciCustomers.contactHash, safeHash));

      let customerId: string;
      if (existingCust[0]) {
        customerId = existingCust[0].id;
        await tx
          .update(ciCustomers)
          .set({
            displayLabel: safeContactSaveName,
            country: safeCountry !== 'Unknown' ? safeCountry : existingCust[0].country,
            countryProvenance:
              safeCountry !== 'Unknown' ? 'Customer-Provided' : existingCust[0].countryProvenance,
            preferencesNote: `${safeResort} · ${safeVilla} · ${payload.occupancyLabel}${
              safeNotes ? ` · Notes: ${safeNotes}` : ''
            }`.slice(0, 400),
            updatedAt: new Date(),
          })
          .where(eq(ciCustomers.id, customerId));
      } else {
        customerId = `CI-CUST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        await tx.insert(ciCustomers).values({
          id: customerId,
          displayLabel: safeContactSaveName,
          maskedWhatsapp: safeMaskedPhone,
          contactHash: safeHash,
          maskedEmail: safeMaskedEmail,
          emailProvenance: safeMaskedEmail.includes('@') ? 'Customer-Provided' : 'Unknown',
          country: safeCountry,
          countryProvenance: safeCountry !== 'Unknown' ? 'Customer-Provided' : 'Unknown',
          assignedAgent: 'Mohamed Asif (Sales Desk)',
          customerStatus: 'New',
          duplicateReviewFlag: false,
          duplicateNote: null,
          authorizedChat: true,
          authorizedBy: payload.actor,
          capturePaused: false,
          preferencesNote: `${safeResort} · ${safeVilla} · ${payload.occupancyLabel}${
            safeNotes ? ` · Notes: ${safeNotes}` : ''
          }`.slice(0, 400),
          nextFollowUp: getTodayIsoDate(),
        });
      }

      // 3. Register authorized chat entry linked to MSRA Enquiries WhatsApp group
      const chatId = `CI-MSRA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const providerChatId = `msra_enquiries_${safeDedupeKey}`;
      const preview = `MSRA Enquiries · ${safeResort} · ${safeVilla} · ${payload.checkIn} to ${payload.checkOut} (${payload.occupancyLabel})${
        safeNotes ? ` · ${safeNotes}` : ''
      }`.slice(0, 320);

      await tx.insert(ciWhatsappChats).values({
        id: chatId,
        accountId: 'wa-acc-werify',
        customerId,
        providerChatId,
        threadTitle: `[MSRA Enquiries] ${safeContactSaveName}`,
        maskedRef: safeMaskedPhone,
        authorizedForIntake: true,
        authorizedBy: payload.actor,
        historyWindow: 'MSRA Enquiries Group (Live Intake)',
        messageCount: 1,
        waitingOnUs: true,
        lastMessagePreview: preview,
      });

      // 4. Insert structured AI extraction with Customer-Provided provenance
      const [insertedExt] = await tx
        .insert(ciAiExtractions)
        .values({
          customerId,
          chatId,
          providerMessageId: safeDedupeKey,
          resortName: safeResort,
          resortProvenance: 'Customer-Provided',
          checkIn: payload.checkIn.slice(0, 20),
          checkOut: payload.checkOut.slice(0, 20),
          guestsSummary: payload.occupancyLabel.slice(0, 80),
          villaCategory: safeVilla,
          mealPlan: 'Unknown',
          transfers: 'Pending Transfer Confirmation',
          budgetUsd: null,
          missingFieldsJson: JSON.stringify(
            Array.isArray(payload.missingFields) ? payload.missingFields.slice(0, 8) : []
          ),
          confidencePct: 98,
          sourceExcerpt: preview,
        })
        .returning({ id: ciAiExtractions.id });

      // 5. Stage concise 1–3 line luxury draft-only reply (human_approved_to_send = false)
      const approvalId = `WAD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const draftText = [
        `Thank you for your enquiry for ${safeResort} (${safeVilla}, ${payload.checkIn} to ${payload.checkOut}, ${payload.occupancyLabel}).`,
        `Could you share your preferred meal plan so we can confirm live villa availability and prepare a better rate offer PDF?`,
      ].join('\n');

      await tx.insert(ciApprovalRecords).values({
        id: approvalId,
        customerId,
        chatId,
        contactHash: safeHash,
        maskedRef: safeMaskedPhone,
        threadLabel: safeContactSaveName,
        propertyName: safeResort,
        draftText,
        luxuryUsdTotal: null,
        rateGateStatus: 'BLOCKED_UNVERIFIED_RATE',
        availabilityGateStatus: 'BLOCKED_UNCONFIRMED_AVAILABILITY',
        humanApprovedToSend: false,
        approvedBy: null,
        approvedAt: null,
        deliveryStatus: 'Draft Staged',
        rawContactPersisted: false,
      });

      return {
        deduplicated: false,
        customerId,
        chatId,
        extractionId: insertedExt.id,
        approvalId,
        contactSaveName: safeContactSaveName,
      };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Sales',
    action: outcome.deduplicated
      ? `Deduplicated MSRA Enquiries Intake (${safeContactSaveName})`
      : `Ingested MSRA Enquiries Lead → ${safeContactSaveName}`,
    detail: `Group: MSRA Enquiries · Ref ${safeMaskedPhone} (${safeHash}) · ${safeResort} (${safeVilla}, ${payload.checkIn}–${payload.checkOut}, ${payload.occupancyLabel}). human_approved_to_send=false, raw_contact_persisted=false.`,
  });

  return outcome;
}

export async function importLiveWhatsAppChatTx(payload: {
  chatKey: string;
  title: string;
  maskedRef: string;
  isGroup: boolean;
  messageCount: number;
  lastMessagePreview: string;
  actor: string;
}) {
  await ensureWhatsAppIntelSeeded();

  const safeChatKey =
    payload.chatKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) ||
    `wa_${crypto.randomBytes(6).toString('hex')}`;
  const safeMaskedRef =
    payload.isGroup || payload.maskedRef === 'GROUP'
      ? 'GROUP'
      : /^\*+\d{4}$/.test(payload.maskedRef.trim())
      ? payload.maskedRef.trim()
      : '******0000';
  const safeTitle = scrubRawPii(payload.title || 'Synced WhatsApp Chat').slice(0, 140);
  const safePreview = scrubRawPii(payload.lastMessagePreview || 'Live synced thread').slice(0, 320);

  if (containsSecretMaterial(`${safeTitle} ${safePreview}`)) {
    throw new Error(
      'Security policy block: QR codes, session tokens, or auth secrets cannot be stored.'
    );
  }

  if (!isDatabaseConfigured()) {
    const providerChatId = `waweb_${safeChatKey}`;
    const existingChat = memoryIntel.chats.find((c) => c.providerChatId === providerChatId);
    let outcomeMem: {
      deduplicated: boolean;
      chatId: string;
      customerId: string;
      title: string;
    };
    if (existingChat) {
      existingChat.threadTitle = safeTitle;
      existingChat.messageCount = Math.max(
        existingChat.messageCount,
        payload.messageCount || 1
      );
      existingChat.lastMessagePreview = safePreview;
      existingChat.authorizedForIntake = true;
      existingChat.authorizedBy = payload.actor;
      outcomeMem = {
        deduplicated: true,
        chatId: existingChat.id,
        customerId: existingChat.customerId,
        title: safeTitle,
      };
    } else {
      let cust = memoryIntel.customers.find((c) => c.contactHash === safeChatKey);
      let customerId: string;
      if (cust) {
        customerId = cust.id;
      } else {
        customerId = `CI-CUST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        memoryIntel.customers.push({
          id: customerId,
          displayLabel: safeTitle,
          maskedWhatsapp: safeMaskedRef,
          contactHash: safeChatKey,
          maskedEmail: 'Unverified / Pending',
          emailProvenance: 'Unknown',
          country: 'Unknown',
          countryProvenance: 'Unknown',
          assignedAgent: 'Mohamed Asif (Sales Desk)',
          customerStatus: payload.isGroup ? 'Group Feed' : 'New',
          duplicateReviewFlag: false,
          duplicateNote: null,
          authorizedChat: true,
          authorizedBy: payload.actor,
          capturePaused: false,
          preferencesNote: `Imported from Live WhatsApp Web QR Sync (${payload.isGroup ? 'Group' : 'Direct'}).`,
          nextFollowUp: getTodayIsoDate(),
        });
      }
      const chatId = `CI-WA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      memoryIntel.chats.push({
        id: chatId,
        accountId: 'wa-acc-pulse-8787',
        customerId,
        providerChatId,
        threadTitle: safeTitle,
        maskedRef: safeMaskedRef,
        authorizedForIntake: true,
        authorizedBy: payload.actor,
        historyWindow: 'WhatsApp Web Live Sync (Selected)',
        messageCount: Math.max(1, payload.messageCount || 1),
        waitingOnUs: true,
        lastMessagePreview: safePreview,
      });
      outcomeMem = {
        deduplicated: false,
        chatId,
        customerId,
        title: safeTitle,
      };
    }
    await insertAuditEventRow({
      actor: payload.actor,
      domain: 'Sales',
      action: outcomeMem.deduplicated
        ? `Refreshed Synced WhatsApp Chat (${safeTitle})`
        : `Imported Live WhatsApp Chat (${safeTitle})`,
      detail: `Ref ${safeMaskedRef} (${safeChatKey}) · raw_contact_persisted=false · human_approved_to_send=false.`,
    });
    return outcomeMem;
  }

  const outcome = await withTransientDbRetry(() =>
    db.transaction(async (tx) => {
      const providerChatId = `waweb_${safeChatKey}`;
      const existingChat = await tx
        .select()
        .from(ciWhatsappChats)
        .where(eq(ciWhatsappChats.providerChatId, providerChatId));

      if (existingChat[0]) {
        await tx
          .update(ciWhatsappChats)
          .set({
            threadTitle: safeTitle,
            messageCount: Math.max(existingChat[0].messageCount, payload.messageCount || 1),
            lastMessagePreview: safePreview,
            authorizedForIntake: true,
            authorizedBy: payload.actor,
            updatedAt: new Date(),
          })
          .where(eq(ciWhatsappChats.id, existingChat[0].id));

        return {
          deduplicated: true,
          chatId: existingChat[0].id,
          customerId: existingChat[0].customerId,
          title: safeTitle,
        };
      }

      const existingCust = await tx
        .select()
        .from(ciCustomers)
        .where(eq(ciCustomers.contactHash, safeChatKey));

      let customerId: string;
      if (existingCust[0]) {
        customerId = existingCust[0].id;
      } else {
        customerId = `CI-CUST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        await tx.insert(ciCustomers).values({
          id: customerId,
          displayLabel: safeTitle,
          maskedWhatsapp: safeMaskedRef,
          contactHash: safeChatKey,
          maskedEmail: 'Unverified / Pending',
          emailProvenance: 'Unknown',
          country: 'Unknown',
          countryProvenance: 'Unknown',
          assignedAgent: 'Mohamed Asif (Sales Desk)',
          customerStatus: payload.isGroup ? 'Group Feed' : 'New',
          duplicateReviewFlag: false,
          duplicateNote: null,
          authorizedChat: true,
          authorizedBy: payload.actor,
          capturePaused: false,
          preferencesNote: `Imported from Live WhatsApp Web QR Sync (${payload.isGroup ? 'Group' : 'Direct'}).`,
          nextFollowUp: getTodayIsoDate(),
        });
      }

      const chatId = `CI-WA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      await tx.insert(ciWhatsappChats).values({
        id: chatId,
        accountId: 'wa-acc-pulse-8787',
        customerId,
        providerChatId,
        threadTitle: safeTitle,
        maskedRef: safeMaskedRef,
        authorizedForIntake: true,
        authorizedBy: payload.actor,
        historyWindow: 'WhatsApp Web Live Sync (Selected)',
        messageCount: Math.max(1, payload.messageCount || 1),
        waitingOnUs: true,
        lastMessagePreview: safePreview,
      });

      return {
        deduplicated: false,
        chatId,
        customerId,
        title: safeTitle,
      };
    })
  );

  await insertAuditEventRow({
    actor: payload.actor,
    domain: 'Sales',
    action: outcome.deduplicated
      ? `Refreshed Synced WhatsApp Chat (${safeTitle})`
      : `Imported Live WhatsApp Chat (${safeTitle})`,
    detail: `Ref ${safeMaskedRef} (${safeChatKey}) · raw_contact_persisted=false · human_approved_to_send=false.`,
  });

  return outcome;
}


