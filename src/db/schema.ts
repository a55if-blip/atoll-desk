import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const propertyMedia = pgTable('property_media', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  propertyKey: text('property_key').notNull(),
  propertyName: text('property_name').notNull(),
  category: text('category').notNull(),
  title: text('title').notNull(),
  caption: text('caption'),
  imageUrl: text('image_url').notNull(),
  source: text('source').notNull(),
  isHero: boolean('is_hero').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const propertyVideos = pgTable('property_videos', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  propertyKey: text('property_key').notNull(),
  propertyName: text('property_name').notNull(),
  prompt: text('prompt').notNull(),
  aspectRatio: text('aspect_ratio').notNull(),
  duration: text('duration').notNull(),
  sourceImageTitle: text('source_image_title'),
  videoUrl: text('video_url').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sessionId: text('session_id').notNull(),
  role: text('role').notNull(),
  modelUsed: text('model_used').notNull(),
  content: text('content').notNull(),
  groundingSourcesJson: text('grounding_sources_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Accounting, AR/AP, Refunds, Treasury & Immutable Audit Tables (Cloud SQL asia-southeast1 · integral-vim-515612-s9)
export const ledgerAccounts = pgTable('ledger_accounts', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(), // Asset | Liability | Equity | Revenue | Expense
  currency: text('currency').notNull(), // USD | EUR | GBP | MVR
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalEntries = pgTable('journal_entries', {
  id: text('id').primaryKey(),
  entryDate: text('entry_date').notNull(),
  reference: text('reference').notNull(),
  memo: text('memo').notNull(),
  postedBy: text('posted_by').notNull(),
  approvedBy: text('approved_by').notNull(),
  bookingRef: text('booking_ref'),
  isReversal: boolean('is_reversal').default(false).notNull(),
  reversesEntryId: text('reverses_entry_id'),
  reversedByEntryId: text('reversed_by_entry_id'),
  createdByUserId: integer('created_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalLines = pgTable('journal_lines', {
  id: serial('id').primaryKey(),
  journalId: text('journal_id')
    .references(() => journalEntries.id, { onDelete: 'cascade' })
    .notNull(),
  accountCode: text('account_code')
    .references(() => ledgerAccounts.code)
    .notNull(),
  description: text('description').notNull(),
  debitUsd: doublePrecision('debit_usd').default(0).notNull(),
  creditUsd: doublePrecision('credit_usd').default(0).notNull(),
});

export const bookingFinanceLinks = pgTable('booking_finance_links', {
  bookingRef: text('booking_ref').primaryKey(),
  enquiryId: text('enquiry_id').notNull(),
  guestName: text('guest_name').notNull(),
  propertyId: text('property_id').notNull(),
  propertyName: text('property_name').notNull(),
  supplierName: text('supplier_name').notNull(),
  checkIn: text('check_in').notNull(),
  nights: integer('nights').notNull(),
  guestInvoiceUsd: doublePrecision('guest_invoice_usd').notNull(),
  guestPaidUsd: doublePrecision('guest_paid_usd').default(0).notNull(),
  arStatus: text('ar_status').notNull(), // Paid | Deposit Received | Outstanding
  supplierPayableUsd: doublePrecision('supplier_payable_usd').notNull(),
  supplierPaidUsd: doublePrecision('supplier_paid_usd').default(0).notNull(),
  apStatus: text('ap_status').notNull(), // Settled | Pending Human Approval | Scheduled
  commissionUsd: doublePrecision('commission_usd').notNull(),
  dueDate: text('due_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const refundCases = pgTable('refund_cases', {
  id: text('id').primaryKey(),
  bookingRef: text('booking_ref').notNull(),
  guestName: text('guest_name').notNull(),
  propertyName: text('property_name').notNull(),
  originalPaymentUsd: doublePrecision('original_payment_usd').notNull(),
  refundableAmountUsd: doublePrecision('refundable_amount_usd').notNull(),
  commissionAdjustmentUsd: doublePrecision('commission_adjustment_usd').notNull(),
  cancellationTerm: text('cancellation_term').notNull(),
  supplierRefundConfirmed: boolean('supplier_refund_confirmed').default(false).notNull(),
  humanApproved: boolean('human_approved').default(false).notNull(),
  approvedBy: text('approved_by'),
  executed: boolean('executed').default(false).notNull(),
  executedAt: text('executed_at'),
  reconciled: boolean('reconciled').default(false).notNull(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  channel: text('channel').notNull(),
  currentStep: integer('current_step').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const treasuryAccounts = pgTable('treasury_accounts', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  channel: text('channel').notNull(),
  institution: text('institution').notNull(),
  currency: text('currency').notNull(),
  nativeBalance: doublePrecision('native_balance').notNull(),
  fxRateToUsd: doublePrecision('fx_rate_to_usd').notNull(),
  custodyControl: text('custody_control').notNull(),
  humanSignoffRequired: boolean('human_signoff_required').default(true).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const bankFeedLines = pgTable('bank_feed_lines', {
  id: text('id').primaryKey(),
  lineDate: text('line_date').notNull(),
  accountId: text('account_id')
    .references(() => treasuryAccounts.id)
    .notNull(),
  counterparty: text('counterparty').notNull(),
  reference: text('reference').notNull(),
  amountUsd: doublePrecision('amount_usd').notNull(),
  direction: text('direction').notNull(), // Inflow | Outflow
  matchedJournalId: text('matched_journal_id').references(() => journalEntries.id, {
    onDelete: 'set null',
  }),
  status: text('status').notNull(), // Reconciled | Unmatched
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditEvents = pgTable('audit_events', {
  id: text('id').primaryKey(),
  eventTimestamp: text('event_timestamp').notNull(),
  actor: text('actor').notNull(),
  domain: text('domain').notNull(),
  action: text('action').notNull(),
  detail: text('detail').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  propertyMedia: many(propertyMedia),
  propertyVideos: many(propertyVideos),
  chatMessages: many(chatMessages),
  journalEntries: many(journalEntries),
}));

export const propertyMediaRelations = relations(propertyMedia, ({ one }) => ({
  uploader: one(users, {
    fields: [propertyMedia.userId],
    references: [users.id],
  }),
}));

export const propertyVideosRelations = relations(propertyVideos, ({ one }) => ({
  creator: one(users, {
    fields: [propertyVideos.userId],
    references: [users.id],
  }),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  author: one(users, {
    fields: [chatMessages.userId],
    references: [users.id],
  }),
}));

export const journalEntriesRelations = relations(journalEntries, ({ one, many }) => ({
  lines: many(journalLines),
  creator: one(users, {
    fields: [journalEntries.createdByUserId],
    references: [users.id],
  }),
}));

export const journalLinesRelations = relations(journalLines, ({ one }) => ({
  journal: one(journalEntries, {
    fields: [journalLines.journalId],
    references: [journalEntries.id],
  }),
  account: one(ledgerAccounts, {
    fields: [journalLines.accountCode],
    references: [ledgerAccounts.code],
  }),
}));

export const bankFeedLinesRelations = relations(bankFeedLines, ({ one }) => ({
  account: one(treasuryAccounts, {
    fields: [bankFeedLines.accountId],
    references: [treasuryAccounts.id],
  }),
  matchedJournal: one(journalEntries, {
    fields: [bankFeedLines.matchedJournalId],
    references: [journalEntries.id],
  }),
}));

// JEV Nano Bot WhatsApp & Customer Intelligence Tables (Cloud SQL asia-southeast1 · integral-vim-515612-s9)
export const whatsappAccounts = pgTable('whatsapp_accounts', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(), // Werify | TimelinesAI | Pulse/Baileys
  accountLabel: text('account_label').notNull(),
  maskedNumber: text('masked_number').notNull(), // Never raw phone numbers
  connectionMode: text('connection_mode').notNull(), // existing_qr | dedicated_qr | cloud_api
  status: text('status').notNull(), // Disconnected | Awaiting QR Pairing | Connected | Unregistered
  historyScope: text('history_scope').notNull(), // selected_chats | all_authorized | new_only
  captureFunded: boolean('capture_funded').default(false).notNull(),
  capturePaused: boolean('capture_paused').default(false).notNull(),
  webhookEventsJson: text('webhook_events_json').notNull(),
  lastCheckedAt: text('last_checked_at').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ciCustomers = pgTable('ci_customers', {
  id: text('id').primaryKey(),
  displayLabel: text('display_label').notNull(),
  maskedWhatsapp: text('masked_whatsapp').notNull(),
  contactHash: text('contact_hash').notNull().unique(),
  maskedEmail: text('masked_email').notNull(),
  emailProvenance: text('email_provenance').notNull(), // Verified | Customer-Provided | AI-Extracted | Unknown
  country: text('country').notNull(),
  countryProvenance: text('country_provenance').notNull(), // Verified | Customer-Provided | AI-Extracted | Unknown
  assignedAgent: text('assigned_agent').notNull(),
  customerStatus: text('customer_status').notNull(), // New | Active | Quoted | Booked
  duplicateReviewFlag: boolean('duplicate_review_flag').default(false).notNull(),
  duplicateNote: text('duplicate_note'),
  authorizedChat: boolean('authorized_chat').default(false).notNull(),
  authorizedBy: text('authorized_by'),
  capturePaused: boolean('capture_paused').default(false).notNull(),
  preferencesNote: text('preferences_note').notNull(),
  nextFollowUp: text('next_follow_up').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ciWhatsappChats = pgTable('ci_whatsapp_chats', {
  id: text('id').primaryKey(),
  accountId: text('account_id')
    .references(() => whatsappAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: text('customer_id')
    .references(() => ciCustomers.id, { onDelete: 'cascade' })
    .notNull(),
  providerChatId: text('provider_chat_id').notNull().unique(),
  threadTitle: text('thread_title').notNull(),
  maskedRef: text('masked_ref').notNull(),
  authorizedForIntake: boolean('authorized_for_intake').default(false).notNull(),
  authorizedBy: text('authorized_by'),
  historyWindow: text('history_window').notNull(),
  messageCount: integer('message_count').default(0).notNull(),
  waitingOnUs: boolean('waiting_on_us').default(false).notNull(),
  lastMessagePreview: text('last_message_preview').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ciAiExtractions = pgTable('ci_ai_extractions', {
  id: serial('id').primaryKey(),
  customerId: text('customer_id')
    .references(() => ciCustomers.id, { onDelete: 'cascade' })
    .notNull(),
  chatId: text('chat_id')
    .references(() => ciWhatsappChats.id, { onDelete: 'cascade' })
    .notNull(),
  providerMessageId: text('provider_message_id').notNull().unique(),
  resortName: text('resort_name').notNull(),
  resortProvenance: text('resort_provenance').notNull(), // Verified | Customer-Provided | AI-Extracted | Unknown
  checkIn: text('check_in').notNull(),
  checkOut: text('check_out').notNull(),
  guestsSummary: text('guests_summary').notNull(),
  villaCategory: text('villa_category').notNull(),
  mealPlan: text('meal_plan').notNull(),
  transfers: text('transfers').notNull(),
  budgetUsd: doublePrecision('budget_usd'),
  missingFieldsJson: text('missing_fields_json').notNull(),
  confidencePct: integer('confidence_pct').default(85).notNull(),
  sourceExcerpt: text('source_excerpt').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const ciApprovalRecords = pgTable('ci_approval_records', {
  id: text('id').primaryKey(),
  customerId: text('customer_id').references(() => ciCustomers.id, { onDelete: 'set null' }),
  chatId: text('chat_id').references(() => ciWhatsappChats.id, { onDelete: 'set null' }),
  contactHash: text('contact_hash').notNull(),
  maskedRef: text('masked_ref').notNull(),
  threadLabel: text('thread_label').notNull(),
  propertyName: text('property_name').notNull(),
  draftText: text('draft_text').notNull(),
  luxuryUsdTotal: doublePrecision('luxury_usd_total'),
  rateGateStatus: text('rate_gate_status').notNull(),
  availabilityGateStatus: text('availability_gate_status').notNull(),
  humanApprovedToSend: boolean('human_approved_to_send').default(false).notNull(),
  approvedBy: text('approved_by'),
  approvedAt: text('approved_at'),
  deliveryStatus: text('delivery_status').notNull(), // Draft Staged | Human Approved (Manual Send Ready) | Sent Manually & Logged
  rawContactPersisted: boolean('raw_contact_persisted').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ciRolloutChecklist = pgTable('ci_rollout_checklist', {
  id: text('id').primaryKey(),
  stageNumber: integer('stage_number').notNull(),
  phaseLabel: text('phase_label').notNull(),
  title: text('title').notNull(),
  status: text('status').notNull(), // Checked | Designed | Pending | Completed
  ownerBot: text('owner_bot').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const whatsappAccountsRelations = relations(whatsappAccounts, ({ many }) => ({
  chats: many(ciWhatsappChats),
}));

export const ciCustomersRelations = relations(ciCustomers, ({ many }) => ({
  chats: many(ciWhatsappChats),
  extractions: many(ciAiExtractions),
  approvals: many(ciApprovalRecords),
}));

export const ciWhatsappChatsRelations = relations(ciWhatsappChats, ({ one, many }) => ({
  account: one(whatsappAccounts, {
    fields: [ciWhatsappChats.accountId],
    references: [whatsappAccounts.id],
  }),
  customer: one(ciCustomers, {
    fields: [ciWhatsappChats.customerId],
    references: [ciCustomers.id],
  }),
  extractions: many(ciAiExtractions),
  approvals: many(ciApprovalRecords),
}));

export const ciAiExtractionsRelations = relations(ciAiExtractions, ({ one }) => ({
  customer: one(ciCustomers, {
    fields: [ciAiExtractions.customerId],
    references: [ciCustomers.id],
  }),
  chat: one(ciWhatsappChats, {
    fields: [ciAiExtractions.chatId],
    references: [ciWhatsappChats.id],
  }),
}));

export const ciApprovalRecordsRelations = relations(ciApprovalRecords, ({ one }) => ({
  customer: one(ciCustomers, {
    fields: [ciApprovalRecords.customerId],
    references: [ciCustomers.id],
  }),
  chat: one(ciWhatsappChats, {
    fields: [ciApprovalRecords.chatId],
    references: [ciWhatsappChats.id],
  }),
}));

// Commercial Operations Tables: Properties, Verified Rate Triplets, 5-State Availability & Enquiries
export const commercialProperties = pgTable('commercial_properties', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  atoll: text('atoll').notNull(),
  kind: text('kind').notNull(), // resort | hotel | guesthouse
  starRating: doublePrecision('star_rating').notNull(),
  transferType: text('transfer_type').notNull(),
  transferReturnAdultUsd: doublePrecision('transfer_return_adult_usd').notNull(),
  transferReturnChildUsd: doublePrecision('transfer_return_child_usd').notNull(),
  greenTaxPerPaxNightUsd: doublePrecision('green_tax_per_pax_night_usd').notNull(),
  defaultCommissionPct: doublePrecision('default_commission_pct').notNull(),
  imageUrl: text('image_url').notNull(),
  imageAlt: text('image_alt').notNull(),
  supplierName: text('supplier_name').notNull(),
  roomsJson: text('rooms_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const rateRecords = pgTable(
  'rate_records',
  {
    id: text('id').primaryKey(),
    propertyId: text('property_id')
      .references(() => commercialProperties.id, { onDelete: 'cascade' })
      .notNull(),
    roomCategoryId: text('room_category_id').notNull(),
    seasonLabel: text('season_label').notNull(),
    validFrom: text('valid_from').notNull(),
    validTo: text('valid_to').notNull(),
    rateUsd: doublePrecision('rate_usd'),
    sourceTier: text('source_tier').notNull(), // supplier_contract | authorized_partner | public_bar | ota_scrape
    sourceUrl: text('source_url').notNull(),
    collectedAt: text('collected_at').notNull(),
    taxRuleVersion: text('tax_rule_version').notNull(),
    offerNote: text('offer_note'),
    status: text('status').notNull(), // VERIFIED | BLOCKED_UNVERIFIED_RATE
    blockReason: text('block_reason'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('rate_records_prop_room_status_idx').on(
      table.propertyId,
      table.roomCategoryId,
      table.status
    ),
  ]
);

export const availabilityRecords = pgTable(
  'availability_records',
  {
    id: text('id').primaryKey(),
    propertyId: text('property_id')
      .references(() => commercialProperties.id, { onDelete: 'cascade' })
      .notNull(),
    roomCategoryId: text('room_category_id').notNull(),
    date: text('date').notNull(),
    state: text('state').notNull(), // Available | Restricted | Stop Sale | Unknown | Expired
    source: text('source').notNull(),
    verifiedAt: text('verified_at').notNull(),
    restrictionNote: text('restriction_note'),
    minStayNights: integer('min_stay_nights'),
    updatedByUserId: integer('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('availability_prop_room_date_uniq').on(
      table.propertyId,
      table.roomCategoryId,
      table.date
    ),
  ]
);

export const commercialEnquiries = pgTable(
  'commercial_enquiries',
  {
    id: text('id').primaryKey(),
    channel: text('channel').notNull(), // Email | WhatsApp
    receivedAt: text('received_at').notNull(),
    guestName: text('guest_name').notNull(),
    guestEmail: text('guest_email').notNull(),
    guestPhone: text('guest_phone').notNull(),
    contactHash: text('contact_hash').notNull(),
    contactVerified: boolean('contact_verified').default(false).notNull(),
    propertyId: text('property_id')
      .references(() => commercialProperties.id, { onDelete: 'cascade' })
      .notNull(),
    roomCategoryId: text('room_category_id').notNull(),
    checkIn: text('check_in').notNull(),
    nights: integer('nights').notNull(),
    adults: integer('adults').notNull(),
    children: integer('children').notNull(),
    mealPlan: text('meal_plan').notNull(), // BB | HB | FB | AI
    assignedTo: text('assigned_to').notNull(),
    duplicateFlag: boolean('duplicate_flag').default(false).notNull(),
    quoteStatus: text('quote_status').notNull(), // Draft | Blocked | Awaiting Human Approval | Approved Ready | Booked
    humanApprovedToSend: boolean('human_approved_to_send').default(false).notNull(),
    approvedBy: text('approved_by'),
    approvedAt: text('approved_at'),
    blockReason: text('block_reason'),
    quotedTotalUsd: doublePrecision('quoted_total_usd'),
    supplierCostUsd: doublePrecision('supplier_cost_usd'),
    commissionUsd: doublePrecision('commission_usd'),
    quoteVersionHash: text('quote_version_hash'),
    approvedQuoteHash: text('approved_quote_hash'),
    bookingConfirmationRef: text('booking_confirmation_ref'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('commercial_enquiries_contact_hash_idx').on(table.contactHash),
    index('commercial_enquiries_prop_room_idx').on(table.propertyId, table.roomCategoryId),
  ]
);

export const commercialPropertiesRelations = relations(commercialProperties, ({ many }) => ({
  rates: many(rateRecords),
  availability: many(availabilityRecords),
  enquiries: many(commercialEnquiries),
}));

export const rateRecordsRelations = relations(rateRecords, ({ one }) => ({
  property: one(commercialProperties, {
    fields: [rateRecords.propertyId],
    references: [commercialProperties.id],
  }),
  creator: one(users, {
    fields: [rateRecords.createdByUserId],
    references: [users.id],
  }),
}));

export const availabilityRecordsRelations = relations(availabilityRecords, ({ one }) => ({
  property: one(commercialProperties, {
    fields: [availabilityRecords.propertyId],
    references: [commercialProperties.id],
  }),
  updater: one(users, {
    fields: [availabilityRecords.updatedByUserId],
    references: [users.id],
  }),
}));

export const commercialEnquiriesRelations = relations(commercialEnquiries, ({ one }) => ({
  property: one(commercialProperties, {
    fields: [commercialEnquiries.propertyId],
    references: [commercialProperties.id],
  }),
  creator: one(users, {
    fields: [commercialEnquiries.createdByUserId],
    references: [users.id],
  }),
}));


