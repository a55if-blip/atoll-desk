import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { getGeminiClient } from './src/server/geminiClient.ts';
import { type AuthRequest, requireAuth } from './src/middleware/auth.ts';
import {
  clearChatSession,
  deletePropertyMedia,
  insertChatMessage,
  insertPropertyMedia,
  insertPropertyVideo,
  listChatMessages,
  listPropertyMedia,
  listPropertyVideos,
  setHeroPropertyMedia,
} from './src/db/repositories.ts';
import {
  CLOUD_SQL_PROJECT_ID,
  CLOUD_SQL_REGION,
  isDatabaseConfigured,
  isPersistenceRequired,
  verifyCloudSqlConnection,
} from './src/lib/db.ts';
import {
  approveRefundCaseTx,
  createBookingFinanceTx,
  executeRefundCaseTx,
  getFinanceState,
  insertAuditEventRow,
  postJournalEntryTx,
  reconcileBankFeedLineTx,
  recordGuestPaymentTx,
  reverseJournalEntryTx,
  settleSupplierPayableTx,
} from './src/db/financeRepository.ts';
import {
  type AccountStatus,
  type ChecklistStatus,
  containsSecretMaterial,
  extractChatIntelligenceTx,
  getWhatsAppIntelState,
  type HistoryScope,
  importLiveWhatsAppChatTx,
  ingestMsraEnquiryTx,
  reviewApprovalDraftTx,
  stageApprovalDraftTx,
  toggleChatAuthorizationTx,
  toggleChecklistItemTx,
  updateCustomerPrivacyTx,
  updateWhatsAppAccountTx,
} from './src/db/whatsappIntelRepository.ts';
import { whatsappWebManager } from './src/server/whatsappWebManager.ts';
import { parseMsraEnquiryBatch } from './src/utils/msraEnquiryParser.ts';
import {
  approveEnquiryQuoteTx,
  confirmBookingAtomicTx,
  createEnquiryTx,
  getCommercialState,
  ingestRateTripletTx,
  updateAvailabilityRecordTx,
  updateEnquiryQuoteTx,
  upsertCommercialPropertyTx,
  verifyEnquiryContactTx,
} from './src/db/commercialRepository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const VIDEO_DIR = '/tmp/atoll-videos';

fs.mkdirSync(VIDEO_DIR, { recursive: true });

const ALLOWED_CHAT_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.1-flash-lite',
]);

const ALLOWED_IMAGE_RATIOS = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);
const ALLOWED_IMAGE_SIZES = new Set(['1K', '2K']);
const ALLOWED_VIDEO_RATIOS = new Set(['16:9', '9:16']);
const ALLOWED_VIDEO_DURATIONS = new Set(['5s', '6s', '8s', '10s']);

interface GroundingSource {
  kind: 'web' | 'maps';
  title: string;
  uri: string;
  snippet?: string;
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  return {
    mimeType: match[1],
    data: match[2].replace(/\s+/g, ''),
  };
}

function extractGroundingSources(response: any): GroundingSource[] {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];

  for (const chunk of chunks) {
    if (chunk?.web?.uri) {
      const uri = String(chunk.web.uri);
      if (!seen.has(uri)) {
        seen.add(uri);
        sources.push({
          kind: 'web',
          title: String(chunk.web.title || uri),
          uri,
        });
      }
    }
    if (chunk?.maps?.uri) {
      const uri = String(chunk.maps.uri);
      const reviewSnippets = chunk.maps.placeAnswerSources?.reviewSnippets;
      const firstSnippet =
        Array.isArray(reviewSnippets) && reviewSnippets[0]
          ? String(
              reviewSnippets[0].reviewText ||
                reviewSnippets[0].text ||
                reviewSnippets[0].snippet ||
                ''
            )
          : undefined;
      if (!seen.has(uri)) {
        seen.add(uri);
        sources.push({
          kind: 'maps',
          title: String(chunk.maps.title || 'Google Maps Place'),
          uri,
          snippet: firstSnippet,
        });
      }
      if (Array.isArray(reviewSnippets)) {
        for (const rev of reviewSnippets) {
          if (rev?.googleMapsUri && !seen.has(String(rev.googleMapsUri))) {
            seen.add(String(rev.googleMapsUri));
            sources.push({
              kind: 'maps',
              title: String(rev.title || `${chunk.maps.title || 'Place'} Review`),
              uri: String(rev.googleMapsUri),
              snippet: rev.reviewText ? String(rev.reviewText) : undefined,
            });
          }
        }
      }
    }
  }
  return sources;
}

function formatGeminiError(error: any): { status: number; message: string } {
  const rawMessage =
    typeof error?.message === 'string' ? error.message : 'Upstream AI request failed.';
  const status =
    typeof error?.status === 'number'
      ? error.status
      : rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')
      ? 429
      : rawMessage.includes('403') || rawMessage.includes('PERMISSION_DENIED')
      ? 403
      : rawMessage.includes('400') || rawMessage.includes('API_KEY_INVALID')
      ? 400
      : 500;

  if (status === 403 || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status,
      message:
        'Gemini API access error. Please check your selected API key in Settings > Secrets.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached. Verify your billing-enabled API key in Settings > Secrets.',
    };
  }
  return { status, message: rawMessage };
}

async function startServer() {
  if (isPersistenceRequired() && !isDatabaseConfigured()) {
    throw new Error(
      'Refusing to start in persistence-required mode without Cloud SQL PostgreSQL configuration.'
    );
  }
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Authenticated profile sync
  app.get('/api/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.dbUser });
  });

  // ============================================================================
  // Cloud SQL Persistent Accounting, AR/AP, Refunds, Treasury & Audit API
  // ============================================================================
  const ALLOWED_AUDIT_DOMAINS = new Set([
    'Rates',
    'Availability',
    'Sales',
    'Accounting',
    'Treasury',
    'JEV Healer',
    'Governance',
  ]);

  const sanitizeFinanceError = (error: any, fallback: string): { status: number; message: string } => {
    const raw = typeof error?.message === 'string' ? error.message : '';
    const lower = raw.toLowerCase();
    const isBusinessError =
      raw.includes('Unbalanced') ||
      raw.includes('double-entry journal') ||
      raw.includes('Journal line') ||
      raw.includes('not found') ||
      raw.includes('already reversed') ||
      raw.includes('already fully paid') ||
      raw.includes('already settled') ||
      raw.includes('Idempotency') ||
      lower.includes('mandatory') ||
      raw.includes('BLOCKED_UNVERIFIED_RATE') ||
      raw.includes('Invalid ') ||
      raw.includes('are required') ||
      raw.includes('Availability state must') ||
      raw.includes('Selected-history guard') ||
      raw.includes('Capture is paused') ||
      raw.includes('Security policy block') ||
      raw.includes('Booked') ||
      raw.includes('providerMessageId');

    if (isBusinessError) {
      const status = raw.includes('not found')
        ? 404
        : raw.includes('already') || raw.includes('Booked')
        ? 409
        : 400;
      return { status, message: raw };
    }
    console.error('Cloud SQL operation failed:', error);
    return { status: 500, message: fallback };
  };

  function formatVerifiedOperator(user: NonNullable<AuthRequest['dbUser']>): string {
    return user.displayName ? `${user.displayName} (${user.email})` : user.email;
  }

  app.use('/api/finance', requireAuth, (_req, res, next) => {
    res.setHeader('X-Cloud-SQL-Project', CLOUD_SQL_PROJECT_ID);
    res.setHeader('X-Cloud-SQL-Region', CLOUD_SQL_REGION);
    next();
  });

  app.get('/api/finance/health', async (_req, res) => {
    try {
      const health = await verifyCloudSqlConnection();
      res.json(health);
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Finance database health check failed.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.get('/api/finance/state', async (_req, res) => {
    try {
      const state = await getFinanceState();
      res.json(state);
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to load finance state. Please try again.');
      res.status(safe.status).json({ error: safe.message });
    }
  });

  app.post('/api/finance/journals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { reference, memo, lines } = req.body ?? {};
      if (!reference || !memo || !Array.isArray(lines)) {
        return res.status(400).json({
          ok: false,
          error: 'reference, memo, and balanced journal lines are required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);

      const result = await postJournalEntryTx({
        reference: String(reference),
        memo: String(memo),
        approvedBy: actor,
        lines,
        userId: req.dbUser?.id ?? null,
      });
      const state = await getFinanceState();
      res.status(201).json({ ok: true, ...result, state });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to post journal entry.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/finance/journals/:id/reverse', requireAuth, async (req: AuthRequest, res) => {
    try {
      const entryId = String(req.params.id || '').trim();
      if (!entryId) {
        return res.status(400).json({ ok: false, error: 'Journal entry ID is required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);

      const result = await reverseJournalEntryTx({
        entryId,
        approvedBy: actor,
        userId: req.dbUser?.id ?? null,
      });
      const state = await getFinanceState();
      res.status(201).json({ ok: true, ...result, state });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to reverse journal entry.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/finance/bookings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const {
        enquiryId,
        guestName,
        propertyId,
        propertyName,
        supplierName,
        checkIn,
        nights,
        guestInvoiceUsd,
        supplierPayableUsd,
        commissionUsd,
        defaultCommissionPct = 15,
        bookingConfirmationRef,
      } = req.body ?? {};

      if (
        !enquiryId ||
        !guestName ||
        !propertyId ||
        !propertyName ||
        !supplierName ||
        !checkIn ||
        !bookingConfirmationRef ||
        !Number.isFinite(Number(nights)) ||
        !Number.isFinite(Number(guestInvoiceUsd)) ||
        !Number.isFinite(Number(supplierPayableUsd)) ||
        !Number.isFinite(Number(commissionUsd))
      ) {
        return res.status(400).json({
          ok: false,
          error:
            'Complete booking details, financial amounts, and supplier bookingConfirmationRef are required.',
        });
      }

      const actor = formatVerifiedOperator(req.dbUser!);
      const confRef = String(bookingConfirmationRef).trim();

      const result = await confirmBookingAtomicTx({
        enquiryId: String(enquiryId),
        bookingConfirmationRef: confRef,
        actor,
        createFinanceRecord: (txOverride) =>
          createBookingFinanceTx({
            enquiryId: String(enquiryId),
            guestName: String(guestName),
            propertyId: String(propertyId),
            propertyName: String(propertyName),
            supplierName: String(supplierName),
            checkIn: String(checkIn),
            nights: Number(nights),
            guestInvoiceUsd: Number(guestInvoiceUsd),
            supplierPayableUsd: Number(supplierPayableUsd),
            commissionUsd: Number(commissionUsd),
            defaultCommissionPct: Number(defaultCommissionPct),
            approvedBy: actor,
            userId: req.dbUser?.id ?? null,
            txOverride,
          }),
      });
      const [state, commercialState] = await Promise.all([
        getFinanceState(),
        getCommercialState(),
      ]);
      res.status(201).json({ ok: true, ...result, state, commercialState });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to create booking finance record.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post(
    '/api/finance/bookings/:bookingRef/guest-payment',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const bookingRef = String(req.params.bookingRef || '').trim();
        if (!bookingRef) {
          return res.status(400).json({ ok: false, error: 'bookingRef is required.' });
        }
        const actor = formatVerifiedOperator(req.dbUser!);

        const result = await recordGuestPaymentTx({
          bookingRef,
          approvedBy: actor,
          userId: req.dbUser?.id ?? null,
        });
        const state = await getFinanceState();
        res.status(201).json({ ok: true, ...result, state });
      } catch (error: any) {
        const safe = sanitizeFinanceError(error, 'Failed to record guest payment.');
        res.status(safe.status).json({ ok: false, error: safe.message });
      }
    }
  );

  app.post(
    '/api/finance/bookings/:bookingRef/supplier-settlement',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const bookingRef = String(req.params.bookingRef || '').trim();
        if (!bookingRef) {
          return res.status(400).json({ ok: false, error: 'bookingRef is required.' });
        }
        const actor = formatVerifiedOperator(req.dbUser!);

        const result = await settleSupplierPayableTx({
          bookingRef,
          approvedBy: actor,
          userId: req.dbUser?.id ?? null,
        });
        const state = await getFinanceState();
        res.status(201).json({ ok: true, ...result, state });
      } catch (error: any) {
        const safe = sanitizeFinanceError(error, 'Failed to settle supplier payable.');
        res.status(safe.status).json({ ok: false, error: safe.message });
      }
    }
  );

  app.post('/api/finance/refunds/:id/approve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const refundId = String(req.params.id || '').trim();
      if (!refundId) {
        return res.status(400).json({ ok: false, error: 'refundId is required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);

      const result = await approveRefundCaseTx({
        refundId,
        approvedBy: actor,
      });
      const state = await getFinanceState();
      res.json({ ok: true, ...result, state });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to approve refund case.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/finance/refunds/:id/execute', requireAuth, async (req: AuthRequest, res) => {
    try {
      const refundId = String(req.params.id || '').trim();
      if (!refundId) {
        return res.status(400).json({ ok: false, message: 'refundId is required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);

      const result = await executeRefundCaseTx({
        refundId,
        approvedBy: actor,
        userId: req.dbUser?.id ?? null,
      });
      const state = await getFinanceState();
      res.json({ ...result, state });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to execute refund payout.');
      res.status(safe.status).json({ ok: false, message: safe.message });
    }
  });

  app.post('/api/finance/bank-feed/:id/reconcile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const feedId = String(req.params.id || '').trim();
      const journalId = String(req.body?.journalId || '').trim();
      if (!feedId || !journalId) {
        return res.status(400).json({ ok: false, error: 'feedId and journalId are required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);

      const result = await reconcileBankFeedLineTx({
        feedId,
        journalId,
        actor,
      });
      const state = await getFinanceState();
      res.json({ ok: true, ...result, state });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to reconcile statement line.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/finance/audit', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { actor, domain, action, detail } = req.body ?? {};
      if (!domain || !action || !detail) {
        return res.status(400).json({
          ok: false,
          error: 'domain, action, and detail are required.',
        });
      }
      const safeDomain = ALLOWED_AUDIT_DOMAINS.has(String(domain))
        ? (String(domain) as
            | 'Rates'
            | 'Availability'
            | 'Sales'
            | 'Accounting'
            | 'Treasury'
            | 'JEV Healer'
            | 'Governance')
        : 'Governance';

      const verifiedUser = formatVerifiedOperator(req.dbUser!);
      const taggedActor =
        typeof actor === 'string' && actor.trim()
          ? `${actor.trim().slice(0, 60)} · ${verifiedUser}`
          : verifiedUser;

      const event = await insertAuditEventRow({
        actor: taggedActor,
        domain: safeDomain,
        action: String(action),
        detail: String(detail),
      });
      res.status(201).json({ ok: true, event });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to log audit event.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  // ============================================================================
  // Commercial Operations API (Properties, Verified Rate Triplets, 5-State Availability & Enquiries)
  // ============================================================================
  app.use('/api/commercial', requireAuth, (_req, res, next) => {
    res.setHeader('X-Cloud-SQL-Project', CLOUD_SQL_PROJECT_ID);
    res.setHeader('X-Cloud-SQL-Region', CLOUD_SQL_REGION);
    next();
  });

  app.get('/api/commercial/health', async (_req, res) => {
    try {
      const health = await verifyCloudSqlConnection();
      res.json(health);
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Commercial database health check failed.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.get('/api/commercial/state', async (_req, res) => {
    try {
      const state = await getCommercialState();
      res.json(state);
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to load commercial state.');
      res.status(safe.status).json({ error: safe.message });
    }
  });

  app.post('/api/commercial/properties', async (req: AuthRequest, res) => {
    try {
      const property = req.body?.property;
      if (!property || typeof property !== 'object' || !property.id || !property.name) {
        return res.status(400).json({ ok: false, error: 'Valid commercial property payload is required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const saved = await upsertCommercialPropertyTx({ property, actor });
      const state = await getCommercialState();
      res.status(201).json({ ok: true, property: saved, state });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to save commercial property.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/commercial/rates', async (req: AuthRequest, res) => {
    try {
      const candidate = req.body ?? {};
      if (
        !candidate.propertyId ||
        !candidate.roomCategoryId ||
        !candidate.seasonLabel ||
        !candidate.sourceTier ||
        !candidate.sourceUrl ||
        !candidate.collectedAt ||
        !candidate.taxRuleVersion
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Complete rate triplet metadata (propertyId, roomCategoryId, sourceTier, sourceUrl, collectedAt, taxRuleVersion) is required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const evaluated = await ingestRateTripletTx({
        candidate: {
          propertyId: String(candidate.propertyId),
          roomCategoryId: String(candidate.roomCategoryId),
          seasonLabel: String(candidate.seasonLabel),
          validFrom: String(candidate.validFrom || ''),
          validTo: String(candidate.validTo || ''),
          rateUsd: candidate.rateUsd === null ? null : Number(candidate.rateUsd),
          sourceTier: candidate.sourceTier,
          sourceUrl: String(candidate.sourceUrl),
          collectedAt: String(candidate.collectedAt),
          taxRuleVersion: String(candidate.taxRuleVersion),
          offerNote: candidate.offerNote ? String(candidate.offerNote) : undefined,
        },
        actor,
        userId: req.dbUser?.id ?? null,
      });
      const [state, financeState] = await Promise.all([getCommercialState(), getFinanceState()]);
      res.status(201).json({
        ok: true,
        ...evaluated,
        state,
        auditEvents: financeState.auditEvents,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to ingest rate triplet.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.put('/api/commercial/availability/:id', async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const body = req.body ?? {};
      if (!id || !body.propertyId || !body.roomCategoryId || !body.date || !body.state || !body.source) {
        return res.status(400).json({
          ok: false,
          error: 'Availability id, propertyId, roomCategoryId, date, state, and source are required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const updated = await updateAvailabilityRecordTx({
        record: {
          id,
          propertyId: String(body.propertyId),
          roomCategoryId: String(body.roomCategoryId),
          date: String(body.date),
          state: body.state,
          source: String(body.source),
          verifiedAt: String(body.verifiedAt || ''),
          restrictionNote: body.restrictionNote ? String(body.restrictionNote) : undefined,
          minStayNights:
            body.minStayNights !== undefined && body.minStayNights !== null
              ? Number(body.minStayNights)
              : undefined,
        },
        actor,
        userId: req.dbUser?.id ?? null,
      });
      const [state, financeState] = await Promise.all([getCommercialState(), getFinanceState()]);
      res.json({
        ok: true,
        record: updated,
        state,
        auditEvents: financeState.auditEvents,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to update availability record.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/commercial/enquiries', async (req: AuthRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!body.guestName || !body.propertyId || !body.roomCategoryId || !body.checkIn) {
        return res.status(400).json({
          ok: false,
          error: 'guestName, propertyId, roomCategoryId, and checkIn are required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const created = await createEnquiryTx({
        payload: {
          channel: body.channel === 'WhatsApp' ? 'WhatsApp' : 'Email',
          guestName: String(body.guestName),
          guestEmail: String(body.guestEmail || ''),
          guestPhone: String(body.guestPhone || ''),
          contactVerified: Boolean(body.contactVerified),
          propertyId: String(body.propertyId),
          roomCategoryId: String(body.roomCategoryId),
          checkIn: String(body.checkIn),
          nights: Math.max(1, Number(body.nights || 1)),
          adults: Math.max(1, Number(body.adults || 2)),
          children: Math.max(0, Number(body.children || 0)),
          mealPlan: body.mealPlan || 'HB',
          assignedTo: String(body.assignedTo || actor),
          duplicateFlag: Boolean(body.duplicateFlag),
          quoteStatus: body.quoteStatus === 'Blocked' ? 'Blocked' : 'Draft',
          humanApprovedToSend: false,
          blockReason: body.blockReason ? String(body.blockReason) : undefined,
          quotedTotalUsd:
            typeof body.quotedTotalUsd === 'number' ? body.quotedTotalUsd : undefined,
          supplierCostUsd:
            typeof body.supplierCostUsd === 'number' ? body.supplierCostUsd : undefined,
          commissionUsd:
            typeof body.commissionUsd === 'number' ? body.commissionUsd : undefined,
        },
        actor,
        userId: req.dbUser?.id ?? null,
      });
      const [state, financeState] = await Promise.all([getCommercialState(), getFinanceState()]);
      res.status(201).json({
        ok: true,
        enquiry: created,
        state,
        auditEvents: financeState.auditEvents,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to create enquiry.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/commercial/enquiries/:id', async (req: AuthRequest, res) => {
    try {
      const enquiryId = String(req.params.id || '').trim();
      if (!enquiryId) {
        return res.status(400).json({ ok: false, error: 'enquiryId is required.' });
      }
      const body = req.body ?? {};
      const actor = formatVerifiedOperator(req.dbUser!);
      const result = await updateEnquiryQuoteTx({
        enquiryId,
        patch: {
          roomCategoryId: body.roomCategoryId ? String(body.roomCategoryId) : undefined,
          checkIn: body.checkIn ? String(body.checkIn) : undefined,
          nights: body.nights !== undefined ? Number(body.nights) : undefined,
          adults: body.adults !== undefined ? Number(body.adults) : undefined,
          children: body.children !== undefined ? Number(body.children) : undefined,
          mealPlan: body.mealPlan,
          quotedTotalUsd:
            typeof body.quotedTotalUsd === 'number' ? body.quotedTotalUsd : undefined,
          supplierCostUsd:
            typeof body.supplierCostUsd === 'number' ? body.supplierCostUsd : undefined,
          commissionUsd:
            typeof body.commissionUsd === 'number' ? body.commissionUsd : undefined,
          blockReason: typeof body.blockReason === 'string' ? body.blockReason : undefined,
        },
        actor,
      });
      const [state, financeState] = await Promise.all([getCommercialState(), getFinanceState()]);
      res.json({
        ok: true,
        ...result,
        state,
        auditEvents: financeState.auditEvents,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to update enquiry quotation.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/commercial/enquiries/:id/verify-contact', async (req: AuthRequest, res) => {
    try {
      const enquiryId = String(req.params.id || '').trim();
      if (!enquiryId) {
        return res.status(400).json({ ok: false, error: 'enquiryId is required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const updated = await verifyEnquiryContactTx({ enquiryId, actor });
      const [state, financeState] = await Promise.all([getCommercialState(), getFinanceState()]);
      res.json({
        ok: true,
        enquiry: updated,
        state,
        auditEvents: financeState.auditEvents,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to verify enquiry contact.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/commercial/enquiries/:id/approve', async (req: AuthRequest, res) => {
    try {
      const enquiryId = String(req.params.id || '').trim();
      if (!enquiryId) {
        return res.status(400).json({ ok: false, error: 'enquiryId is required.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const updated = await approveEnquiryQuoteTx({ enquiryId, actor });
      const [state, financeState] = await Promise.all([getCommercialState(), getFinanceState()]);
      res.json({
        ok: true,
        enquiry: updated,
        state,
        auditEvents: financeState.auditEvents,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to approve quotation.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  // ============================================================================
  // WhatsApp Bridge (Port 8787) Probe & Draft-Only Staging API
  // Enforces human_approved_to_send = false and raw_contact_persisted = false
  // ============================================================================
  const rawBridgePort = Number(process.env.WHATSAPP_BRIDGE_PORT || 8787);
  const WHATSAPP_BRIDGE_PORT =
    Number.isInteger(rawBridgePort) && rawBridgePort >= 1024 && rawBridgePort <= 65535
      ? rawBridgePort
      : 8787;

  const scrubWhatsAppPii = (text: string): string =>
    text
      .replace(/\b\d{7,15}@s\.whatsapp\.net\b/gi, '[REDACTED_JID]')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
      .replace(/(\+?\d[\d\s\-()]{7,18}\d)/g, '[REDACTED_PHONE]');

  app.use('/api/whatsapp', requireAuth);

  app.get('/api/whatsapp/bridge-status', async (_req, res) => {
    const checkedAt = new Date().toISOString();
    const guards = {
      human_approved_to_send: false as const,
      raw_contact_persisted: false as const,
    };

    const probeEndpoint = async (endpointPath: '/status' | '/chats' | '/contacts') => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);
      try {
        const resp = await fetch(`http://127.0.0.1:${WHATSAPP_BRIDGE_PORT}${endpointPath}`, {
          signal: controller.signal,
        });
        const text = await resp.text();
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        return { ok: resp.ok, status: resp.status, json };
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      const statusProbe = await probeEndpoint('/status');
      const payload = statusProbe.json || {};
      const sessionLinked = Boolean(
        payload.linked === true ||
          payload.session_linked === true ||
          payload.connected === true ||
          payload.state === 'linked' ||
          payload.status === 'connected' ||
          payload.status === 'ready'
      );

      let syncedChatsCount =
        typeof payload.synced_chats === 'number'
          ? payload.synced_chats
          : typeof payload.chatCount === 'number'
          ? payload.chatCount
          : 0;
      let contactsCount = 0;
      let unmappedLidCount = 0;

      if (statusProbe.ok) {
        try {
          const [chatsProbe, contactsProbe] = await Promise.all([
            probeEndpoint('/chats'),
            probeEndpoint('/contacts'),
          ]);
          if (Array.isArray(chatsProbe.json)) {
            syncedChatsCount = chatsProbe.json.length;
          } else if (Array.isArray(chatsProbe.json?.chats)) {
            syncedChatsCount = chatsProbe.json.chats.length;
          }
          const contactList = Array.isArray(contactsProbe.json)
            ? contactsProbe.json
            : Array.isArray(contactsProbe.json?.contacts)
            ? contactsProbe.json.contacts
            : [];
          contactsCount = contactList.length;
          unmappedLidCount = contactList.filter((c: any) =>
            String(c?.jid || c?.id || '').includes('@lid') && !c?.name && !c?.displayName
          ).length;
        } catch {
          // Secondary endpoint check is best-effort
        }
      }

      return res.json({
        port: WHATSAPP_BRIDGE_PORT,
        host: '127.0.0.1',
        reachable: true,
        sessionLinked,
        syncedChatsCount,
        contactsCount,
        unmappedLidCount,
        state: sessionLinked ? 'linked' : 'awaiting_qr_session',
        message: sessionLinked
          ? `Pulse / Baileys bridge connected on 127.0.0.1:${WHATSAPP_BRIDGE_PORT} (${syncedChatsCount} synced chats).`
          : `Pulse / Baileys bridge reachable on 127.0.0.1:${WHATSAPP_BRIDGE_PORT}, waiting for QR session link.`,
        checkedAt,
        guards,
      });
    } catch {
      return res.json({
        port: WHATSAPP_BRIDGE_PORT,
        host: '127.0.0.1',
        reachable: false,
        sessionLinked: false,
        syncedChatsCount: 0,
        contactsCount: 0,
        unmappedLidCount: 0,
        state: 'stopped_or_unbound',
        message: `No active Pulse / Baileys bridge listener on 127.0.0.1:${WHATSAPP_BRIDGE_PORT}. Start whatsapp-2-26-46-21-bridge locally and run bot_08_whatsapp_stage_check.py.`,
        checkedAt,
        guards,
      });
    }
  });

  app.get('/api/whatsapp/intel', async (_req, res) => {
    try {
      const intel = await getWhatsAppIntelState();
      res.json(intel);
    } catch (error: any) {
      const safe = sanitizeFinanceError(
        error,
        'Failed to load WhatsApp Customer Intelligence workspace.'
      );
      res.status(safe.status).json({ error: safe.message });
    }
  });

  const ALLOWED_ACCOUNT_STATUSES = new Set<AccountStatus>([
    'Disconnected',
    'Awaiting QR Pairing',
    'Connected',
    'Unregistered',
  ]);
  const ALLOWED_HISTORY_SCOPES = new Set<HistoryScope>([
    'selected_chats',
    'all_authorized',
    'new_only',
  ]);
  const ALLOWED_CHECKLIST_STATUSES = new Set<ChecklistStatus>([
    'Checked',
    'Designed',
    'Pending',
    'Completed',
  ]);

  app.patch('/api/whatsapp/accounts/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const accountId = String(req.params.id || '').trim();
      const bodyStr = JSON.stringify(req.body ?? {});
      if (containsSecretMaterial(bodyStr)) {
        return res.status(403).json({
          ok: false,
          error:
            'Security policy block: QR codes, pairing secrets, and session tokens must never be sent or stored.',
        });
      }
      const { status, historyScope, captureFunded, capturePaused } = req.body ?? {};
      const actor = formatVerifiedOperator(req.dbUser!);

      const updated = await updateWhatsAppAccountTx({
        accountId,
        status: ALLOWED_ACCOUNT_STATUSES.has(status) ? status : undefined,
        historyScope: ALLOWED_HISTORY_SCOPES.has(historyScope) ? historyScope : undefined,
        captureFunded: typeof captureFunded === 'boolean' ? captureFunded : undefined,
        capturePaused: typeof capturePaused === 'boolean' ? capturePaused : undefined,
        actor,
      });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, updated, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to update WhatsApp connector.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/whatsapp/chats/:id/authorize', requireAuth, async (req: AuthRequest, res) => {
    try {
      const chatId = String(req.params.id || '').trim();
      if (typeof req.body?.authorizedForIntake !== 'boolean') {
        return res.status(400).json({
          ok: false,
          error: 'authorizedForIntake boolean is required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const result = await toggleChatAuthorizationTx({
        chatId,
        authorizedForIntake: req.body.authorizedForIntake,
        actor,
      });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, result, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to update chat authorization.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/whatsapp/intake/extract', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { chatId, providerMessageId } = req.body ?? {};
      if (!chatId || !providerMessageId) {
        return res.status(400).json({
          ok: false,
          error: 'chatId and providerMessageId are required for idempotent extraction.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const result = await extractChatIntelligenceTx({
        chatId: String(chatId),
        providerMessageId: String(providerMessageId),
        actor,
      });
      const intel = await getWhatsAppIntelState();
      res.status(result.deduplicated ? 200 : 201).json({ ok: true, ...result, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to extract structured WhatsApp enquiry.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/whatsapp/msra-enquiries/ingest', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { rawMessage, resortCodeOverride } = req.body ?? {};
      if (!rawMessage || typeof rawMessage !== 'string' || !rawMessage.trim()) {
        return res.status(400).json({
          ok: false,
          error: 'Paste an MSRA Enquiries WhatsApp group message to parse and ingest.',
        });
      }
      if (containsSecretMaterial(rawMessage)) {
        return res.status(403).json({
          ok: false,
          error:
            'Security policy block: QR codes, session tokens, or auth secrets cannot be ingested.',
        });
      }

      const parsedList = parseMsraEnquiryBatch(
        rawMessage,
        typeof resortCodeOverride === 'string' ? resortCodeOverride : undefined
      );
      if (parsedList.length === 0) {
        return res.status(400).json({
          ok: false,
          error:
            'Could not parse MSRA Enquiries fields. Include Name, Resort header, Accommodation, Check-in, and Check-out lines.',
        });
      }

      const actor = formatVerifiedOperator(req.dbUser!);

      const results = [];
      for (const item of parsedList) {
        const ingested = await ingestMsraEnquiryTx({
          resortName: item.resortName,
          resortCode: item.resortCode,
          contactSaveName: item.contactSaveName,
          contactHash: item.contactHash,
          maskedPhone: item.maskedPhone,
          maskedEmail: item.maskedEmail,
          country: item.country,
          villaType: item.villaType,
          checkIn: item.checkIn,
          checkOut: item.checkOut,
          nights: item.nights,
          occupancyLabel: item.occupancyLabel,
          notes: item.notes,
          dedupeKey: item.dedupeKey,
          missingFields: item.missingFields,
          actor,
        });
        results.push({
          ...ingested,
          resortCode: item.resortCode,
          resortName: item.resortName,
          maskedPhone: item.maskedPhone,
          maskedEmail: item.maskedEmail,
          checkIn: item.checkIn,
          checkOut: item.checkOut,
          nights: item.nights,
          occupancyLabel: item.occupancyLabel,
          villaType: item.villaType,
          country: item.country,
        });
      }

      const intel = await getWhatsAppIntelState();
      res.status(201).json({
        ok: true,
        ingestedCount: results.filter((r) => !r.deduplicated).length,
        deduplicatedCount: results.filter((r) => r.deduplicated).length,
        results,
        intel,
        human_approved_to_send: false,
        raw_contact_persisted: false,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to ingest MSRA Enquiries message.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.post('/api/whatsapp/drafts/stage', requireAuth, async (req: AuthRequest, res) => {
    try {
      const {
        customerId,
        chatId,
        contactHash,
        maskedRef,
        threadLabel,
        propertyName,
        draftBody,
        luxuryUsdTotal,
        rateGateStatus,
        availabilityGateStatus,
        human_approved_to_send,
      } = req.body ?? {};

      if (human_approved_to_send === true) {
        return res.status(403).json({
          ok: false,
          error:
            'Outbound WhatsApp auto-send is forbidden. Replies must remain draft-only (human_approved_to_send = false).',
        });
      }

      if (!contactHash || !draftBody || typeof draftBody !== 'string') {
        return res.status(400).json({
          ok: false,
          error: 'contactHash and draftBody are required to stage a draft.',
        });
      }

      const actor = formatVerifiedOperator(req.dbUser!);

      const staged = await stageApprovalDraftTx({
        customerId: typeof customerId === 'string' ? customerId : null,
        chatId: typeof chatId === 'string' ? chatId : null,
        contactHash: String(contactHash),
        maskedRef: typeof maskedRef === 'string' ? maskedRef : undefined,
        threadLabel: scrubWhatsAppPii(String(threadLabel || contactHash)),
        propertyName: scrubWhatsAppPii(String(propertyName || 'Maldives Resort')),
        draftBody: scrubWhatsAppPii(draftBody),
        luxuryUsdTotal: typeof luxuryUsdTotal === 'number' ? luxuryUsdTotal : null,
        rateGateStatus: typeof rateGateStatus === 'string' ? rateGateStatus : undefined,
        availabilityGateStatus:
          typeof availabilityGateStatus === 'string' ? availabilityGateStatus : undefined,
        actor,
      });

      const intel = await getWhatsAppIntelState();
      res.status(201).json({
        ok: true,
        ...staged,
        intel,
      });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to stage WhatsApp draft.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/whatsapp/approvals/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const approvalId = String(req.params.id || '').trim();
      const action = req.body?.action;
      if (
        action !== 'approve_manual_send' &&
        action !== 'mark_sent_manually' &&
        action !== 'revert_draft'
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Valid action (approve_manual_send | mark_sent_manually | revert_draft) is required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const updated = await reviewApprovalDraftTx({
        approvalId,
        action,
        actor,
      });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, updated, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to update approval draft.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/whatsapp/checklist/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const itemId = String(req.params.id || '').trim();
      const status = req.body?.status;
      if (!ALLOWED_CHECKLIST_STATUSES.has(status)) {
        return res.status(400).json({
          ok: false,
          error: 'Valid checklist status (Checked | Designed | Pending | Completed) is required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const item = await toggleChecklistItemTx({ itemId, status, actor });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, item, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to update rollout checklist item.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  app.patch('/api/whatsapp/customers/:id/privacy', requireAuth, async (req: AuthRequest, res) => {
    try {
      const customerId = String(req.params.id || '').trim();
      const action = req.body?.action;
      if (
        action !== 'toggle_pause' &&
        action !== 'resolve_duplicate' &&
        action !== 'scrub_extractions'
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Valid action (toggle_pause | resolve_duplicate | scrub_extractions) is required.',
        });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const outcome = await updateCustomerPrivacyTx({ customerId, action, actor });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, outcome, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to apply customer privacy control.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  // Live WhatsApp Web Multi-Device QR Pairing & Read-Only All-Chats Sync (Zero Auto-Send, Zero QR DB Storage)
  app.get('/api/whatsapp/web/status', (_req, res) => {
    res.json(whatsappWebManager.getStatus());
  });

  app.post('/api/whatsapp/web/connect', requireAuth, async (req: AuthRequest, res) => {
    try {
      const reset = req.body?.reset === true;
      const snapshot = await whatsappWebManager.startSession({ reset });
      res.json({ ok: true, ...snapshot });
    } catch (error: any) {
      res.status(500).json({
        ok: false,
        error: error?.message || 'Unable to start WhatsApp Web QR pairing session.',
      });
    }
  });

  app.post('/api/whatsapp/web/disconnect', requireAuth, async (req: AuthRequest, res) => {
    try {
      const logout = req.body?.logout === true;
      const snapshot = await whatsappWebManager.disconnect({ logout });
      res.json({ ok: true, ...snapshot });
    } catch (error: any) {
      res.status(500).json({
        ok: false,
        error: error?.message || 'Unable to disconnect WhatsApp Web session.',
      });
    }
  });

  app.post('/api/whatsapp/web/refresh-groups', requireAuth, async (_req, res) => {
    try {
      const snapshot = await whatsappWebManager.refreshGroups();
      res.json({ ok: true, ...snapshot });
    } catch (error: any) {
      res.status(500).json({
        ok: false,
        error: error?.message || 'Unable to refresh WhatsApp groups.',
      });
    }
  });

  app.get('/api/whatsapp/web/chats', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const filterRaw = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const filter =
      filterRaw === 'groups' || filterRaw === 'direct' ? filterRaw : 'all';
    const chats = whatsappWebManager.listChats({ query, filter, limit: 250 });
    res.json({
      ok: true,
      status: whatsappWebManager.getStatus(),
      chats,
    });
  });

  app.get('/api/whatsapp/web/chats/:chatKey/messages', (req, res) => {
    const chatKey = String(req.params.chatKey || '').trim();
    if (!/^wa_[a-f0-9]{16}$/.test(chatKey)) {
      return res.status(400).json({ ok: false, error: 'Invalid chatKey format.' });
    }
    const chat = whatsappWebManager.getChatByKey(chatKey);
    if (!chat) {
      return res.status(404).json({ ok: false, error: 'Synced chat not found in active session.' });
    }
    const messages = whatsappWebManager.getChatMessages(chatKey);
    res.json({ ok: true, chat, messages });
  });

  app.post('/api/whatsapp/web/chats/:chatKey/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      const chatKey = String(req.params.chatKey || '').trim();
      if (!/^wa_[a-f0-9]{16}$/.test(chatKey)) {
        return res.status(400).json({ ok: false, error: 'Invalid chatKey format.' });
      }
      const chat = whatsappWebManager.getChatByKey(chatKey);
      if (!chat) {
        return res.status(404).json({ ok: false, error: 'Synced chat not found in active session.' });
      }
      const actor = formatVerifiedOperator(req.dbUser!);
      const outcome = await importLiveWhatsAppChatTx({
        chatKey: chat.chatKey,
        title: chat.title,
        maskedRef: chat.maskedRef,
        isGroup: chat.isGroup,
        messageCount: chat.messageCount,
        lastMessagePreview: chat.lastMessagePreview,
        actor,
      });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, outcome, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to import live WhatsApp chat.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  // Property Image Galleries (PostgreSQL via Drizzle)
  app.get('/api/properties/media', async (req, res) => {
    try {
      const propertyKey =
        typeof req.query.propertyKey === 'string' && req.query.propertyKey.trim()
          ? req.query.propertyKey.trim()
          : undefined;
      const items = await listPropertyMedia(propertyKey);
      res.json({ items });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load property media.' });
    }
  });

  app.post('/api/properties/media', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { propertyKey, propertyName, category, title, caption, imageUrl, source, isHero } =
        req.body ?? {};
      if (!propertyKey || !propertyName || !title || !imageUrl) {
        return res.status(400).json({
          error: 'propertyKey, propertyName, title, and imageUrl are required.',
        });
      }
      const trimmedUrl = String(imageUrl).trim();
      const validUrl =
        trimmedUrl.startsWith('https://') ||
        trimmedUrl.startsWith('http://') ||
        trimmedUrl.startsWith('/src/assets/') ||
        trimmedUrl.startsWith('/assets/') ||
        trimmedUrl.startsWith('data:image/');
      if (!validUrl) {
        return res.status(400).json({
          error: 'Image URL must be an http(s) URL, local asset path, or uploaded image data URI.',
        });
      }

      const item = await insertPropertyMedia({
        userId: req.dbUser?.id ?? null,
        propertyKey: String(propertyKey).slice(0, 120),
        propertyName: String(propertyName).slice(0, 180),
        category: String(category || 'Overwater Villa').slice(0, 60),
        title: String(title).slice(0, 160),
        caption: caption ? String(caption).slice(0, 400) : null,
        imageUrl: trimmedUrl,
        source: String(source || 'upload').slice(0, 40),
        isHero: Boolean(isHero),
      });
      res.status(201).json({ item });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to ingest property image.' });
    }
  });

  app.patch('/api/properties/media/:id/hero', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      const propertyKey = String(req.body?.propertyKey || '').trim();
      if (!Number.isInteger(id) || id <= 0 || !propertyKey) {
        return res.status(400).json({ error: 'Valid media id and propertyKey are required.' });
      }
      const updated = await setHeroPropertyMedia(id, propertyKey);
      if (!updated) {
        return res.status(404).json({ error: 'Property gallery image not found.' });
      }
      res.json({ item: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to set property hero image.' });
    }
  });

  app.delete('/api/properties/media/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0 || !req.dbUser) {
        return res.status(400).json({ error: 'Valid media id is required.' });
      }
      const deleted = await deletePropertyMedia(id, req.dbUser.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Image not found or owned by another operator.' });
      }
      res.json({ deleted });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to delete property image.' });
    }
  });

  // Property Videos (PostgreSQL + local MP4 file serving)
  app.get('/api/properties/videos', async (req, res) => {
    try {
      const propertyKey =
        typeof req.query.propertyKey === 'string' && req.query.propertyKey.trim()
          ? req.query.propertyKey.trim()
          : undefined;
      const items = await listPropertyVideos(propertyKey);
      res.json({ items });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load property videos.' });
    }
  });

  app.get('/api/media/video-file/:fileName', (req, res) => {
    const fileName = req.params.fileName;
    if (!/^[a-zA-Z0-9_-]+\.mp4$/.test(fileName)) {
      return res.status(400).json({ error: 'Invalid video filename.' });
    }
    const filePath = path.join(VIDEO_DIR, fileName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Video file not found.' });
    }
    res.setHeader('Content-Type', 'video/mp4');
    res.sendFile(filePath);
  });

  // Create & Edit Property Images via gemini-nano-banana-2.1
  app.post('/api/media/image', requireAuth, async (req: AuthRequest, res) => {
    try {
      const {
        prompt,
        aspectRatio = '16:9',
        imageSize = '1K',
        sourceImageDataUrl,
        useSearchGrounding = false,
        saveToGallery = true,
        propertyKey,
        propertyName,
        category = 'Overwater Villa',
        title,
        isHero = false,
      } = req.body ?? {};

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'An image prompt is required.' });
      }

      const safeRatio = ALLOWED_IMAGE_RATIOS.has(aspectRatio) ? aspectRatio : '16:9';
      const safeSize = ALLOWED_IMAGE_SIZES.has(imageSize) ? imageSize : '1K';
      const ai = getGeminiClient();

      const parts: any[] = [];
      let isEdit = false;
      if (typeof sourceImageDataUrl === 'string' && sourceImageDataUrl.trim()) {
        const parsed = parseDataUrl(sourceImageDataUrl.trim());
        if (!parsed) {
          return res.status(400).json({
            error: 'Source image must be a valid base64 data URI for AI image editing.',
          });
        }
        parts.push({
          inlineData: {
            data: parsed.data,
            mimeType: parsed.mimeType,
          },
        });
        isEdit = true;
      }
      parts.push({ text: prompt.trim() });

      const config: any = {
        imageConfig: {
          aspectRatio: safeRatio,
          imageSize: safeSize,
        },
      };

      if (useSearchGrounding) {
        config.tools = [
          {
            googleSearch: {
              searchTypes: {
                webSearch: {},
                imageSearch: {},
              },
            },
          },
        ];
      }

      const response = await ai.models.generateContent({
        model: 'gemini-nano-banana-2.1',
        contents: { parts },
        config,
      });

      let imageUrl: string | null = null;
      let notes = '';

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data && !imageUrl) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          notes += part.text;
        }
      }

      if (!imageUrl) {
        return res.status(502).json({
          error: notes || 'Model did not return an image. Refine your prompt and retry.',
        });
      }

      let savedItem = null;
      if (saveToGallery && propertyKey && propertyName) {
        savedItem = await insertPropertyMedia({
          userId: req.dbUser?.id ?? null,
          propertyKey: String(propertyKey).slice(0, 120),
          propertyName: String(propertyName).slice(0, 180),
          category: String(category).slice(0, 60),
          title: String(title || `${propertyName} — ${category}`).slice(0, 160),
          caption: prompt.trim().slice(0, 400),
          imageUrl,
          source: isEdit ? 'ai_edited' : 'ai_generated',
          isHero: Boolean(isHero),
        });
      }

      res.json({ imageUrl, notes: notes.trim(), savedItem });
    } catch (error: any) {
      console.error('Gemini image generation error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Text-to-Video & Image-to-Video Animation via gemini-omni-1.2-flash (Interactions API)
  app.post('/api/media/video', requireAuth, async (req: AuthRequest, res) => {
    try {
      const {
        prompt,
        aspectRatio = '16:9',
        duration = '6s',
        sourceImageDataUrl,
        sourceImageTitle,
        propertyKey = 'general-maldives',
        propertyName = 'Maldives Resort Showcase',
      } = req.body ?? {};

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'A video motion prompt is required.' });
      }

      const safeRatio = ALLOWED_VIDEO_RATIOS.has(aspectRatio) ? aspectRatio : '16:9';
      const safeDuration = ALLOWED_VIDEO_DURATIONS.has(duration) ? duration : '6s';
      const ai = getGeminiClient();

      let input: any = prompt.trim();
      if (typeof sourceImageDataUrl === 'string' && sourceImageDataUrl.trim()) {
        const parsed = parseDataUrl(sourceImageDataUrl.trim());
        if (!parsed) {
          return res.status(400).json({
            error: 'Starting frame must be a valid uploaded/base64 image.',
          });
        }
        input = [
          {
            type: 'image',
            mime_type: parsed.mimeType,
            data: parsed.data,
          },
          {
            type: 'text',
            text: prompt.trim(),
          },
        ];
      }

      const interaction: any = await (ai.interactions.create as any)(
        {
          model: 'gemini-omni-1.2-flash',
          input,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: safeRatio,
            duration: safeDuration,
            resolution: '720p',
          },
        },
        { timeout: 300000 }
      );

      const videoPart = interaction?.output_video;
      if (!videoPart?.data) {
        return res.status(502).json({
          error: 'Video generation completed without MP4 payload. Please retry.',
        });
      }

      const fileName = `atoll_${crypto.randomBytes(8).toString('hex')}.mp4`;
      const filePath = path.join(VIDEO_DIR, fileName);
      fs.writeFileSync(filePath, Buffer.from(videoPart.data, 'base64'));
      const videoUrl = `/api/media/video-file/${fileName}`;

      const savedVideo = await insertPropertyVideo({
        userId: req.dbUser?.id ?? null,
        propertyKey: String(propertyKey).slice(0, 120),
        propertyName: String(propertyName).slice(0, 180),
        prompt: prompt.trim().slice(0, 500),
        aspectRatio: safeRatio,
        duration: safeDuration,
        sourceImageTitle: sourceImageTitle ? String(sourceImageTitle).slice(0, 160) : null,
        videoUrl,
      });

      res.json({ videoUrl, savedVideo });
    } catch (error: any) {
      console.error('Gemini Omni video error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Live Grounded Property Intelligence (Google Search OR Google Maps on gemini-4-hydrogen)
  app.post('/api/intel/ground', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { query, mode = 'search', lat, lng } = req.body ?? {};
      if (!query || typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'A query is required for grounded lookup.' });
      }
      const ai = getGeminiClient();

      if (mode === 'maps') {
        const latitude = typeof lat === 'number' ? lat : 4.1755;
        const longitude = typeof lng === 'number' ? lng : 73.5093;
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: query.trim(),
          config: {
            systemInstruction:
              'You are Atoll Desk Maldives Resort Intelligence. Provide concise, accurate geographic and property facts grounded strictly in Google Maps data. Highlight island atoll, transfer access from Velana International Airport (MLE), and notable nearby islands or amenities.',
            tools: [{ googleMaps: {} }],
            toolConfig: {
              retrievalConfig: {
                latLng: { latitude, longitude },
              },
            },
          },
        });
        return res.json({
          text: response.text || '',
          sources: extractGroundingSources(response),
          mode: 'maps',
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: query.trim(),
        config: {
          systemInstruction:
            'You are Atoll Desk Maldives Resort Intelligence. Summarize live verified facts for Maldives hospitality commercial operations (villa categories, transfer logistics, dining, official resort highlights, seasonal updates). Never fabricate contract rates.',
          tools: [{ googleSearch: {} }],
        },
      });

      res.json({
        text: response.text || '',
        sources: extractGroundingSources(response),
        mode: 'search',
      });
    } catch (error: any) {
      console.error('Gemini grounding error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Multi-turn Atoll AI Desk Chatbot (persisted per signed-in user in PostgreSQL)
  app.get('/api/chat/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
          ? req.query.sessionId.trim()
          : 'default-desk';
      const rows = await listChatMessages(req.dbUser!.id, sessionId);
      const messages = rows.map((r) => ({
        id: r.id,
        role: r.role as 'user' | 'model',
        modelUsed: r.modelUsed,
        content: r.content,
        sources: r.groundingSourcesJson ? JSON.parse(r.groundingSourcesJson) : [],
        createdAt: r.createdAt,
      }));
      res.json({ messages });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load chat history.' });
    }
  });

  app.delete('/api/chat/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
          ? req.query.sessionId.trim()
          : 'default-desk';
      await clearChatSession(req.dbUser!.id, sessionId);
      res.json({ cleared: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to clear chat history.' });
    }
  });

  app.post('/api/chat', requireAuth, async (req: AuthRequest, res) => {
    try {
      const {
        sessionId = 'default-desk',
        model = 'gemini-4-hydrogen',
        groundingMode = 'none',
        propertyContext,
        messages,
      } = req.body ?? {};

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'At least one message is required.' });
      }

      const selectedModel = ALLOWED_CHAT_MODELS.has(model) ? model : 'gemini-4-hydrogen';
      const ai = getGeminiClient();

      const systemParts = [
        'You are the Atoll Desk Commercial & Operations Copilot for Maldives luxury resorts, hotels, and guesthouses.',
        'Strict operational invariants you MUST respect in every answer:',
        '1. Maldives Tax Rule MV-TAX-2025-V1: 10% Service Charge, 17% TGST on (room + meal + service charge), Green Tax $12/pax/night for resorts & hotels and $6/pax/night for guesthouses.',
        '2. Rate Provenance Guard: Never invent or guess unverified nightly USD rates; require verified supplier contract tariffs within RATE_TTL_DAYS = 14.',
        '3. Human Approval Guard: All outbound guest WhatsApp/email replies remain draft-only (human_approved_to_send = false) until human commercial sign-off, and no bot authorizes outbound financial transfers or refunds.',
        '4. Keep responses concise, structured, and actionable for Maldives DMC / reservations specialists.',
      ];

      if (propertyContext && typeof propertyContext === 'string') {
        systemParts.push(`Active property context bound by operator:\n${propertyContext}`);
      }

      const contents = messages.slice(-20).map((m: any) => ({
        role: m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.content || '') }],
      }));

      const config: any = {
        systemInstruction: systemParts.join('\n'),
      };

      if (groundingMode === 'search') {
        config.tools = [{ googleSearch: {} }];
      } else if (groundingMode === 'maps') {
        config.tools = [{ googleMaps: {} }];
        config.toolConfig = {
          retrievalConfig: {
            latLng: { latitude: 4.1755, longitude: 73.5093 },
          },
        };
      }

      const response = await ai.models.generateContent({
        model: selectedModel,
        contents,
        config,
      });

      const replyText = response.text || 'No response generated.';
      const sources = extractGroundingSources(response);

      const lastUserMessage = messages[messages.length - 1];
      if (req.dbUser && lastUserMessage?.content) {
        try {
          await insertChatMessage({
            userId: req.dbUser.id,
            sessionId: String(sessionId).slice(0, 80),
            role: 'user',
            modelUsed: selectedModel,
            content: String(lastUserMessage.content),
          });
          await insertChatMessage({
            userId: req.dbUser.id,
            sessionId: String(sessionId).slice(0, 80),
            role: 'model',
            modelUsed: selectedModel,
            content: replyText,
            groundingSourcesJson: sources.length > 0 ? JSON.stringify(sources) : null,
          });
        } catch (dbErr) {
          console.error('Non-fatal chat persistence error:', dbErr);
        }
      }

      res.json({
        reply: replyText,
        modelUsed: selectedModel,
        sources,
      });
    } catch (error: any) {
      console.error('Gemini chat error:', error);
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Frontend Serving: Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Atoll Desk server listening on http://0.0.0.0:${PORT} (Cloud SQL: ${CLOUD_SQL_PROJECT_ID} / ${CLOUD_SQL_REGION})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Atoll Desk server:', err);
  process.exit(1);
});
