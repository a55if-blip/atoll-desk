export type ModuleId =
  | 'overview'
  | 'resorts'
  | 'media_studio'
  | 'spatial_atlas'
  | 'availability'
  | 'enquiries'
  | 'whatsapp'
  | 'ads_channels'
  | 'ai_desk'
  | 'workforce'
  | 'accounting'
  | 'treasury'
  | 'partner_platform'
  | 'readiness'
  | 'market_intelligence';

export type PropertyKind = 'resort' | 'hotel' | 'guesthouse';
export type TransferType = 'Seaplane' | 'Speedboat' | 'Domestic + Speedboat';
export type MealPlan = 'BB' | 'HB' | 'FB' | 'AI';

export type SourceTier =
  | 'supplier_contract'
  | 'authorized_partner'
  | 'public_bar'
  | 'ota_scrape';

export type RateStatus = 'VERIFIED' | 'BLOCKED_UNVERIFIED_RATE';

export type AvailabilityState =
  | 'Available'
  | 'Restricted'
  | 'Stop Sale'
  | 'Unknown'
  | 'Expired';

export interface RoomCategory {
  id: string;
  name: string;
  maxAdults: number;
  maxChildren: number;
  sqm: number;
  mealPlanRatesUsd: Record<MealPlan, number>;
}

export interface Property {
  id: string;
  name: string;
  atoll: string;
  kind: PropertyKind;
  starRating: number;
  transferType: TransferType;
  transferReturnAdultUsd: number;
  transferReturnChildUsd: number;
  greenTaxPerPaxNightUsd: number; // $12 resort, $6 guesthouse under MV-TAX-2025-V1
  defaultCommissionPct: number;
  imageUrl: string;
  imageAlt: string;
  supplierName: string;
  rooms: RoomCategory[];
}

export interface RateRecord {
  id: string;
  propertyId: string;
  roomCategoryId: string;
  seasonLabel: string;
  validFrom: string;
  validTo: string;
  rateUsd: number | null;
  sourceTier: SourceTier;
  sourceUrl: string;
  collectedAt: string; // ISO date YYYY-MM-DD
  taxRuleVersion: string;
  offerNote?: string;
  status: RateStatus;
  blockReason?: string;
}

export interface AvailabilityRecord {
  id: string;
  propertyId: string;
  roomCategoryId: string;
  date: string; // YYYY-MM-DD
  state: AvailabilityState;
  source: string;
  verifiedAt: string;
  restrictionNote?: string;
  minStayNights?: number;
}

export interface EnquiryRecord {
  id: string;
  channel: 'Email' | 'WhatsApp';
  receivedAt: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
  contactVerified: boolean;
  propertyId: string;
  roomCategoryId: string;
  checkIn: string;
  nights: number;
  adults: number;
  children: number;
  mealPlan: MealPlan;
  assignedTo: string;
  duplicateFlag: boolean;
  quoteStatus: 'Draft' | 'Blocked' | 'Awaiting Human Approval' | 'Approved Ready' | 'Booked';
  humanApprovedToSend: boolean;
  approvedBy?: string;
  approvedAt?: string;
  blockReason?: string;
  quotedTotalUsd?: number;
  supplierCostUsd?: number;
  commissionUsd?: number;
  quoteVersionHash?: string;
  approvedQuoteHash?: string;
  bookingConfirmationRef?: string;
}

export interface QuoteBreakdown {
  baseRoomSubtotalUsd: number;
  mealPlanSubtotalUsd: number;
  serviceChargeUsd: number; // 10%
  tgstUsd: number; // 17% on (room + meal + service charge)
  greenTaxUsd: number; // $12 or $6 per pax per night
  transfersUsd: number;
  supplierNetUsd: number;
  agencyCommissionUsd: number;
  guestTotalUsd: number;
  taxRuleVersion: string;
}

export type BotDivision =
  | 'Command & Orchestration'
  | 'Resort Intelligence'
  | 'Rates & Availability'
  | 'Enquiry & Sales'
  | 'Accounting & Finance';

export interface JevBot {
  code: string;
  division: BotDivision;
  responsibility: string;
  inputContract: string;
  outputSchema: string;
  permissions: string;
  retryPolicy: string;
  canAuthorizeFunds: boolean;
  status: 'Active' | 'Monitoring' | 'Standby' | 'Recovering';
  tasksCompleted: number;
}

export type SelfHealingPhase =
  | 'Observe'
  | 'Detect'
  | 'Diagnose'
  | 'Recover'
  | 'Validate'
  | 'Audit';

export interface HealingIncident {
  id: string;
  timestamp: string;
  title: string;
  botCode: string;
  severity: 'Operational' | 'Data Quality' | 'Security Boundary';
  boundaryBlocked: boolean;
  diagnosis: string;
  actionTaken: string;
  phaseReached: SelfHealingPhase;
  resolved: boolean;
  requiresHuman: boolean;
}

export type AccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';

export interface LedgerAccount {
  code: string;
  name: string;
  type: AccountType;
  currency: 'USD' | 'EUR' | 'GBP' | 'MVR';
}

export interface JournalLine {
  accountCode: string;
  description: string;
  debitUsd: number;
  creditUsd: number;
}

export interface JournalEntry {
  id: string;
  date: string;
  reference: string;
  memo: string;
  postedBy: string;
  approvedBy: string;
  bookingRef?: string;
  isReversal?: boolean;
  reversesEntryId?: string;
  reversedByEntryId?: string;
  lines: JournalLine[];
}

export interface BookingFinanceLink {
  bookingRef: string;
  enquiryId: string;
  guestName: string;
  propertyId: string;
  propertyName: string;
  supplierName: string;
  checkIn: string;
  nights: number;
  guestInvoiceUsd: number;
  guestPaidUsd: number;
  arStatus: 'Paid' | 'Deposit Received' | 'Outstanding';
  supplierPayableUsd: number;
  supplierPaidUsd: number;
  apStatus: 'Settled' | 'Pending Human Approval' | 'Scheduled';
  commissionUsd: number;
  dueDate: string;
}

export interface RefundCase {
  id: string;
  bookingRef: string;
  guestName: string;
  propertyName: string;
  originalPaymentUsd: number;
  refundableAmountUsd: number;
  commissionAdjustmentUsd: number;
  cancellationTerm: string;
  supplierRefundConfirmed: boolean;
  humanApproved: boolean;
  approvedBy?: string;
  executed: boolean;
  executedAt?: string;
  reconciled: boolean;
  idempotencyKey: string;
  channel: 'Original Card Gateway' | 'SWIFT Bank Wire' | 'Controlled USD Wallet';
  currentStep: number; // 1..10
}

export interface TreasuryAccount {
  id: string;
  label: string;
  channel: 'Bank Account' | 'Card Gateway' | 'Digital Wallet' | 'Custody Settlement';
  institution: string;
  currency: 'USD' | 'EUR' | 'GBP' | 'MVR' | 'USDC';
  ledgerAccountCode?: string;
  nativeBalance: number;
  fxRateToUsd: number;
  custodyControl: string;
  humanSignoffRequired: boolean;
}

export interface BankFeedLine {
  id: string;
  date: string;
  accountId: string;
  counterparty: string;
  reference: string;
  amountUsd: number;
  direction: 'Inflow' | 'Outflow';
  matchedJournalId: string | null;
  status: 'Reconciled' | 'Unmatched';
}

export interface RolloutPR {
  pr: number;
  wave: string;
  deliverable: string;
  branch: string;
  acceptanceCriteria: string;
  testsReported: number;
  status: 'Merged' | 'Open' | 'Next' | 'Planned';
  commitHash?: string;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  actor: string;
  domain: 'Rates' | 'Availability' | 'Sales' | 'JEV Healer' | 'Accounting' | 'Treasury' | 'Governance';
  action: string;
  detail: string;
}

export interface AcceptanceTestResult {
  id: number;
  statement: string;
  passed: boolean;
  evidence: string;
}

export interface CompetitivePricingResult {
  lowestComparableUsd: number;
  ninePercentTargetUsd: number;
  supplierCostUsd: number;
  minimumMarginUsd: number;
  floorPriceUsd: number;
  finalQuoteUsd: number;
  effectiveMarginUsd: number;
  effectiveMarginPct: number;
  floorTriggered: boolean;
  benchmarkApplied: boolean;
}

export interface KeywordGroupPerformance {
  groupLabel: string;
  pattern: string;
  matchType: 'Exact' | 'Phrase';
  spendUsd: number;
  clicks: number;
  enquiries: number;
  qualifiedLeads: number;
  quotations: number;
  bookings: number;
  revenueUsd: number;
}

export interface ResortAdCampaign {
  id: string;
  propertyId: string;
  resortName: string;
  subdomainUrl: string;
  targetMarkets: string[];
  negativeKeywords: string[];
  status: 'Active' | 'Draft' | 'Paused';
  groups: KeywordGroupPerformance[];
}

export interface ChannelConnection {
  id: string;
  channel: 'Gmail Enquiry Inbox' | 'Gmail Admin Account' | 'WhatsApp Business' | 'Legacy Capture (Paused)';
  identifier: string;
  role: string;
  outboundPolicy: string;
  status: 'Active' | 'Verification Pending' | 'Migration Planned' | 'Paused (Cost Avoided)';
  notes: string;
}

export interface SalesPlaybookPattern {
  id: string;
  category:
    | 'Message Structure'
    | 'Pricing Presentation'
    | 'Objection Handling'
    | 'Follow-Up Cadence'
    | 'Negotiation';
  title: string;
  observedFrequency: string;
  guidance: string;
  sampleSnippet: string;
}

export interface CatalogProperty {
  id: string;
  index: number;
  name: string;
  kind: PropertyKind;
  atoll: string;
  island: string;
  district?: string;
  address?: string;
  rooms: number;
  beds: number;
  phone: string;
  resortPhone?: string;
  email: string;
  resortEmail?: string;
  website?: string;
  operator: string;
  ownerLessee: string;
  management?: string;
  /** Candidate microsite URL on the company's registered domain. Not verified live. */
  subdomainUrl: string;
  state: 'Operating' | 'Not Operating';
}

export interface CatalogCounts {
  resorts: number;
  hotels: number;
  guesthouses: number;
  totalProperties: number;
  operatingCount: number;
  totalRooms: number;
  totalBeds: number;
}

export interface InterceptedLead {
  name: string;
  jid: string;
  score: number;
  tier: string;
  waiting_on_us: boolean;
  signals: string[];
  distractions: string[];
  osint_email_profile: string;
  last_preview: string;
}

export interface ExtractedPlaybookJson {
  direct_chats_scanned: number;
  messages_scanned: number;
  top_greetings: string[];
  top_followups: string[];
  top_closings: string[];
}

export interface LeadScoreResult {
  score: number;
  tier: 'HOT (Intercept <15m)' | 'WARM (Intercept 2-4h)' | 'COOL (Nurture 24-48h)';
  signals: string[];
  distractions: string[];
  osintEmailProfile: string;
  recommendedWindow: string;
}

export interface JevMiniStep {
  id: string;
  label: string;
  done: boolean;
  guard?: string;
}

export interface JevMicroTask {
  id: string;
  botCode: string;
  division: BotDivision;
  wave: string;
  prNumber: number;
  title: string;
  dataBinding: string;
  humanGateRequired: boolean;
  status: 'Pending' | 'Verified' | 'Human Gate';
  lastRunAt?: string;
  lastEvidence?: string;
  miniSteps: JevMiniStep[];
}

export type MediaCategory =
  | 'Hero'
  | 'Overwater Villa'
  | 'Beach Villa'
  | 'Lagoon & Aerial'
  | 'Dining & Spa'
  | 'Transfer'
  | 'Floor Plan';

export interface PropertyMediaItem {
  id: number;
  userId: number | null;
  propertyKey: string;
  propertyName: string;
  category: MediaCategory | string;
  title: string;
  caption: string | null;
  imageUrl: string;
  source: 'upload' | 'url' | 'ai_generated' | 'ai_edited' | string;
  isHero: boolean;
  createdAt: string;
}

export interface PropertyVideoItem {
  id: number;
  userId: number | null;
  propertyKey: string;
  propertyName: string;
  prompt: string;
  aspectRatio: '16:9' | '9:16' | string;
  duration: string;
  sourceImageTitle: string | null;
  videoUrl: string;
  createdAt: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
  kind: 'web' | 'maps';
  snippet?: string;
}

export interface ChatMessageItem {
  id: number | string;
  role: 'user' | 'model';
  modelUsed?: string;
  content: string;
  sources?: GroundingSource[];
  createdAt?: string;
}




