import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { getGeminiClient } from './src/server/geminiClient.ts';
import { type AuthRequest, requireAnyRole, requireAuth } from './src/middleware/auth.ts';
import { requireTenantAccess } from './src/middleware/tenantAccess.ts';
import { registerTenantDashboardRoutes } from './src/server/tenantDashboardRoutes.ts';
import { registerPartnerRegistrationRoutes } from './src/server/partnerRegistrationRoutes.ts';
import { registerMinistryCatalogAdminRoute } from './src/server/ministryCatalogAdminRoute.ts';
import { registerMarketIntelligenceRoute } from './src/server/marketIntelligenceRoute.ts';
import { registerTimelinesAiWebhook } from './src/server/timelinesAiWebhook.ts';
import { and, eq } from 'drizzle-orm';
import { db, pool } from './src/db/index.ts';
import { commercialProperties, tenantPropertyEntitlements, tenantLeads, tenantDomains, tenants, tenantAuditLog } from './src/db/schema.ts';
import { isConfiguredPlatformHostname, isLocalhostApiBypassAllowed, isMissingTenantDomainSchemaError, normalizeRequestHostname } from './src/server/tenantPolicy.ts';
import { findTenantDomainByHostname } from './src/db/tenantRepository.ts';

// Audit identity must be stable and verified; display names are mutable metadata.
function privateDataPath(filename: string): string {
  const configuredDirectory = process.env.ATOLL_PRIVATE_DATA_DIR?.trim();
  const privateDirectory = configuredDirectory || path.join(__dirname, 'private-data');
  return path.join(privateDirectory, filename);
}

function verifiedActor(req: AuthRequest): string {
  const uid = String(req.user?.uid || '').trim();
  if (!uid) throw new Error('A verified Firebase UID is required for audit attribution.');
  const email = String(req.user?.email || '').trim().toLowerCase();
  return email ? `${uid} (${email})` : uid;
}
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
  verifyCloudSqlConnection,
  isDatabaseConfigured,
  isPersistenceRequired,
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
import { createTenantLeadIdentityHashes } from './src/server/tenantLeadIdentity.ts';
import { encryptLeadContact, parseLeadContactKeyring } from './src/server/tenantLeadContactCrypto.ts';
import { isPhoneCountryConsistent, normalizeEmailForMatch, normalizePhoneForMatch } from './src/utils/contactIdentity.ts';
import { syncMinistryCatalog } from './src/server/ministryCatalogSync.ts';
import { buildReadinessChecks } from './src/server/readiness.ts';
import { seedStagingTenantFixtures } from './src/server/stagingFixtures.ts';
import { runProductionRecoveryExportOnStart, runProductionRecoveryRestoreVerification } from './src/server/recoveryExport.ts';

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
  if (process.env.CLOUD_RUN_JOB === 'atoll-desk-recovery-restore-verify') {
    if (process.env.ATOLL_RECOVERY_RESTORE_VERIFY !== 'true') {
      throw new Error('Recovery restore job requires its explicit execution flag.');
    }
    await runProductionRecoveryRestoreVerification();
    await pool.end();
    return;
  }

  // The dedicated Cloud Run Job runs the one-shot exporter and exits; it never
  // initializes HTTP routes or serves customer traffic.
  if (process.env.CLOUD_RUN_JOB === 'atoll-desk-recovery-export') {
    if (process.env.ATOLL_RECOVERY_EXPORT_ON_START !== 'true') {
      throw new Error('Recovery job requires its explicit execution flag.');
    }
    await runProductionRecoveryExportOnStart();
    await pool.end();
    return;
  }

  if (isPersistenceRequired() && !isDatabaseConfigured()) {
    throw new Error('Production requires an explicit PostgreSQL target. Set DATABASE_URL or Cloud SQL connection settings; refusing to start with an implicit local fallback.');
  }

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Customer, tenant and operational API payloads are never cacheable by a
  // browser, CDN or intermediate proxy, including authentication failures.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Prevent partner hosts from reaching legacy shared-workspace APIs that have
  // not yet been tenant-scoped. Public media reads remain public on the legacy
  // platform host; the dedicated partner intake route has its own tenant gate.
  const blockPartnerLegacyWorkspace = async (req: AuthRequest, res: express.Response, next: express.NextFunction) => {
    if (req.originalUrl.split('?')[0] === '/api/whatsapp/msra-enquiries/ingest') return next();
    if (req.headers['x-atoll-workspace-slug'] !== undefined) {
      return res.status(403).json({ error: 'Legacy shared-workspace APIs are disabled for platform-hosted partner sessions.' });
    }
    if (!req.tenant) {
      const requestHostname = normalizeRequestHostname(String(req.headers.host || ''));
      if (!requestHostname) return res.status(400).json({ error: 'Invalid workspace host.' });
      if (isLocalhostApiBypassAllowed(requestHostname, process.env.NODE_ENV, process.env.ATOLL_ALLOW_LOCALHOST_API)) {
        return next();
      }
      return requireTenantAccess(req, res, () => {
        if (req.tenant?.type !== 'platform') {
          return res.status(403).json({ error: 'Only authenticated platform members can access legacy platform workspace APIs.' });
        }
        return blockPartnerLegacyWorkspace(req, res, next);
      });
    }
    if (req.tenant.type !== 'platform') {
      return res.status(403).json({ error: 'Partner sessions cannot access legacy platform workspace APIs.' });
    }
    const hostname = normalizeRequestHostname(String(req.headers.host || ''));
    if (!hostname) return res.status(400).json({ error: 'Invalid workspace host.' });
    if (isLocalhostApiBypassAllowed(hostname, process.env.NODE_ENV, process.env.ATOLL_ALLOW_LOCALHOST_API)) return next();
    try {
      const domain = await findTenantDomainByHostname(hostname);
      if (!domain) return res.status(404).json({ error: 'This host is not registered to an Atoll Desk workspace.' });
      if (domain.tenantType !== 'platform') {
        return res.status(403).json({ error: 'Legacy shared-workspace APIs are disabled on partner domains. Use the tenant-scoped partner dashboard.' });
      }
      if (domain.tenantStatus !== 'active' || !domain.domainVerifiedAt) {
        return res.status(403).json({ error: 'Legacy platform APIs require an active, DNS-verified platform domain.' });
      }
      return next();
    } catch (error) {
      // Temporary migration compatibility: only exact platform service hosts
      // may pass this legacy boundary while tenant_domains is absent. Every
      // route-level Firebase authentication and role guard still runs. Partner
      // hosts and all other database failures remain closed.
      if (
        isMissingTenantDomainSchemaError(error) &&
        isConfiguredPlatformHostname(hostname, process.env.ATOLL_PLATFORM_HOSTS)
      ) {
        console.warn('Tenant-domain schema is not yet migrated; exact platform-host compatibility path used.');
        return next();
      }
      console.error('Legacy API tenant boundary check failed:', error);
      return res.status(503).json({ error: 'Workspace boundary check is temporarily unavailable.' });
    }
  };
  app.use('/api/whatsapp', requireAuth, blockPartnerLegacyWorkspace);

  // Scheduled Ministry of Tourism catalogue refresh. This endpoint is protected by a
  // dedicated secret and stages source records for human review; it never updates live rates.
  app.post('/api/internal/catalog/ministry-sync', async (req, res) => {
    const expected = process.env.CATALOG_SYNC_SECRET || '';
    const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, '') || '';
    if (!expected || !supplied || supplied.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
      return res.status(401).json({ error: 'Unauthorized scheduled catalogue sync.' });
    }
    try {
      const result = await syncMinistryCatalog();
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, ...result, reviewRequired: true });
    } catch (error) {
      console.error('Ministry catalogue sync failed:', error);
      return res.status(503).json({ error: 'Catalogue sync failed; existing catalogue was not replaced.' });
    }
  });

  registerTenantDashboardRoutes(app);
  registerPartnerRegistrationRoutes(app);
  registerTimelinesAiWebhook(app);
  registerMinistryCatalogAdminRoute(app);
  registerMarketIntelligenceRoute(app);

  // Default-deny tenant boundary for every legacy API route. New partner
  // endpoints must be explicitly tenant-scoped and registered above this
  // guard; a forgotten middleware on a future route must not expose shared
  // platform records to a partner hostname.
  app.use('/api', (req: AuthRequest, res: express.Response, next: express.NextFunction) => {
    const path = req.originalUrl.split('?')[0];
    const hostname = normalizeRequestHostname(String(req.headers.host || ''));
    if (isLocalhostApiBypassAllowed(hostname, process.env.NODE_ENV, process.env.ATOLL_ALLOW_LOCALHOST_API)) return next();
    // These routes enforce their own Firebase and tenant authorization, or are
    // deliberately public availability/media reads. Partner lead ingestion is
    // separately protected by requireTenantAccess on the route itself.
    if (
      path === '/api/me' ||
      path === '/api/tenant/context' ||
      path === '/api/tenant/properties' ||
      path === '/api/finance/health' ||
      path === '/api/properties/media' ||
      path === '/api/properties/videos' ||
      path.startsWith('/api/media/video-file/') ||
      path === '/api/whatsapp/msra-enquiries/ingest'
    ) {
      return next();
    }
    // Every legacy workspace API now requires a verified identity and a
    // platform-tenant membership. A platform-hosted partner selector resolves
    // to a partner tenant and is denied before any legacy handler can run.
    return requireAuth(req, res, () => requireTenantAccess(req, res, () => {
      if (req.tenant?.type !== 'platform') {
        return res.status(403).json({ error: 'Legacy shared-workspace APIs are disabled for partner workspaces.' });
      }
      return blockPartnerLegacyWorkspace(req, res, next);
    }));
  });

  // Authenticated profile sync
  app.get('/api/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.dbUser });
  });

  // Live release readiness is read-only, admin-only and secret-safe. It
  // inspects schema metadata and configuration presence, never customer rows
  // or secret values. Provider credentials still require a real provider test.
  app.get('/api/system/readiness', requireAuth, requireAnyRole('admin'), blockPartnerLegacyWorkspace, async (_req, res) => {
    let databaseOk = false;
    let tables = new Set<string>();
    try {
      const result = await pool.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'"
      );
      tables = new Set(result.rows.map((row) => row.table_name));
      databaseOk = true;
    } catch (error) {
      console.error('System readiness schema inspection failed:', error instanceof Error ? error.name : 'unknown error');
    }
    const checks = buildReadinessChecks({ tables, env: process.env, databaseOk });
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    return res.json({ generatedAt: new Date().toISOString(), checks });
  });

  // Tenant context is derived only from the verified identity and Host mapping.
  // The legacy single-workspace APIs are not yet tenant-scoped; do not expose
  // partner workspaces until the remaining repository migrations are complete.
  app.get('/api/tenant/context', requireAuth, requireTenantAccess, (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    return res.json({ tenant: req.tenant });
  });

  app.get('/api/tenant/properties', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select({
          propertyId: commercialProperties.id,
          propertyName: commercialProperties.name,
          atoll: commercialProperties.atoll,
          kind: commercialProperties.kind,
          entitlementStatus: tenantPropertyEntitlements.status,
          approvedAt: tenantPropertyEntitlements.approvedAt,
        })
        .from(tenantPropertyEntitlements)
        .innerJoin(commercialProperties, eq(tenantPropertyEntitlements.propertyId, commercialProperties.id))
        .where(and(
          eq(tenantPropertyEntitlements.tenantId, req.tenant!.id),
          eq(tenantPropertyEntitlements.status, 'active'),
        ));
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.json({ properties: rows });
    } catch (error) {
      console.error('Unable to load tenant property entitlements:', error);
      return res.status(503).json({ error: 'Partner property portfolio is temporarily unavailable.' });
    }
  });

  app.get('/api/leads/interception-report', requireAuth, requireAnyRole('admin', 'sales', 'reservations'), blockPartnerLegacyWorkspace, (_req, res) => {
    try {
      const reportPath = privateDataPath('lead_interception_report_0546ca1d.json');
      if (!fs.existsSync(reportPath)) {
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        return res.json([]);
      }
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      if (!Array.isArray(report)) return res.status(500).json({ error: 'Lead report format is invalid.' });
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.json(report);
    } catch (error) {
      console.error('Unable to load protected lead report:', error);
      res.status(503).json({ error: 'Lead report is temporarily unavailable.' });
    }
  });

  app.get('/api/sales/playbook', requireAuth, requireAnyRole('admin', 'sales', 'reservations'), blockPartnerLegacyWorkspace, (_req, res) => {
    try {
      const playbookPath = privateDataPath('whatsapp_sales_playbook_7ff22e74.json');
      const empty = { direct_chats_scanned: 0, messages_scanned: 0, top_greetings: [], top_followups: [], top_closings: [] };
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      if (!fs.existsSync(playbookPath)) return res.json(empty);
      const raw = JSON.parse(fs.readFileSync(playbookPath, 'utf8')) as Record<string, unknown>;
      const strings = (value: unknown) => Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string').slice(0, 20).map((item) => item.slice(0, 240))
        : [];
      return res.json({
        direct_chats_scanned: Number.isSafeInteger(raw.direct_chats_scanned) ? raw.direct_chats_scanned : 0,
        messages_scanned: Number.isSafeInteger(raw.messages_scanned) ? raw.messages_scanned : 0,
        top_greetings: strings(raw.top_greetings),
        top_followups: strings(raw.top_followups),
        top_closings: strings(raw.top_closings),
      });
    } catch (error) {
      console.error('Unable to load protected WhatsApp playbook:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'WhatsApp sales playbook is temporarily unavailable.' });
    }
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
    const normalized = raw.toLowerCase();
    const isBusinessError =
      normalized.includes('unbalanced') ||
      normalized.includes('double-entry journal') ||
      normalized.includes('journal line') ||
      normalized.includes('not found') ||
      normalized.includes('already reversed') ||
      normalized.includes('cannot be reversed') ||
      normalized.includes('already fully paid') ||
      normalized.includes('already settled') ||
      normalized.includes('idempotency') ||
      normalized.includes('mandatory') ||
      normalized.includes('selected-history guard') ||
      normalized.includes('capture is paused') ||
      normalized.includes('security policy block') ||
      normalized.includes('providermessageid') ||
      normalized.startsWith('bank_') || normalized.startsWith('journal_') ||
      normalized === 'previous_bank_match_total_invalid';

    if (isBusinessError) {
      const status = normalized.includes('not found')
        ? 404
        : normalized.includes('already') || normalized.includes('cannot be reversed') || normalized.includes('exceeds') || normalized.includes('mismatch') || normalized.includes('reversed')
        ? 409
        : 400;
      return { status, message: raw };
    }
    console.error('Cloud SQL finance operation failed:', error);
    return { status: 500, message: fallback };
  };

  // Public infrastructure probe deliberately exposes no project, region,
  // transport, SSL policy, pool counters, latency, or database error details.
  app.get('/api/finance/health', async (_req, res) => {
    try {
      const health = await verifyCloudSqlConnection();
      res.status(health.ok ? 200 : 503).json({ ok: health.ok });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api/finance', requireAuth, requireAnyRole('admin', 'finance'));
  app.use('/api/finance', blockPartnerLegacyWorkspace);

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
      const actor = verifiedActor(req);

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
      const actor = verifiedActor(req);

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
      } = req.body ?? {};

      if (
        !enquiryId ||
        !guestName ||
        !propertyId ||
        !propertyName ||
        !supplierName ||
        !checkIn ||
        !Number.isFinite(Number(nights)) ||
        !Number.isFinite(Number(guestInvoiceUsd)) ||
        !Number.isFinite(Number(supplierPayableUsd)) ||
        !Number.isFinite(Number(commissionUsd))
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Complete booking details and financial amounts are required.',
        });
      }

      const actor = verifiedActor(req);

      const result = await createBookingFinanceTx({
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
      });
      const state = await getFinanceState();
      res.status(201).json({ ok: true, ...result, state });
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
        const actor = verifiedActor(req);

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
        const actor = verifiedActor(req);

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
      const actor = verifiedActor(req);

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
      const actor = verifiedActor(req);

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
      const actor = verifiedActor(req);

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
      const { domain, action, detail } = req.body ?? {};
      if (!domain || !action || !detail) {
        return res.status(400).json({
          ok: false,
          error: 'domain, action, and detail are required.',
        });
      }
      const actor = verifiedActor(req);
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

      const event = await insertAuditEventRow({
        actor: String(actor),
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
  // All routes below expose customer data, pairing state, or WhatsApp controls.
  app.use(
    '/api/whatsapp',
    (_req, res, next) => {
      // Apply no-store before auth so even 401/403 responses are not cached.
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      next();
    },
    requireAuth,
    requireAnyRole('admin', 'sales', 'reservations'),
  );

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
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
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
      const actor = verifiedActor(req);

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
      const actor = verifiedActor(req);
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
      const actor = verifiedActor(req);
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

  app.post('/api/whatsapp/msra-enquiries/ingest', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (req.tenant?.type !== 'partner' || req.tenant.platformOverride || !['partner_admin', 'sales', 'reservations'].includes(req.tenant.role)) return res.status(403).json({ ok: false, error: 'Sales or reservations workspace access is required for lead intake.' });
    try {
      const serverReceivedAt = new Date();
      const { rawMessage, resortCodeOverride } = req.body ?? {};
      if (!rawMessage || typeof rawMessage !== 'string' || !rawMessage.trim()) {
        return res.status(400).json({
          ok: false,
          error: 'Paste an MSRA Enquiries WhatsApp group message to parse and ingest.',
        });
      }
      if (rawMessage.length > 100_000) return res.status(413).json({ ok: false, error: 'MSRA intake text exceeds the 100 KB limit.' });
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

      if (parsedList.length > 100) return res.status(413).json({ ok: false, error: 'A single intake batch may contain at most 100 lead rows.' });

      const identitySecret = process.env.CONTACT_HASH_SECRET || '';
      if (identitySecret.length < 32) {
        return res.status(503).json({ ok: false, error: 'Secure contact identity hashing is not configured. Lead intake is paused; no weak-hash fallback is permitted.' });
      }
      let contactEncryption: ReturnType<typeof parseLeadContactKeyring>;
      try {
        contactEncryption = parseLeadContactKeyring(
          process.env.LEAD_CONTACT_ENCRYPTION_KEYRING || '',
          process.env.LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID || '',
        );
      } catch {
        return res.status(503).json({ ok: false, error: 'Encrypted lead-contact storage is not configured. Lead intake is paused; raw contact details are never stored.' });
      }
      const batchId = crypto.randomUUID();
      const outcome = await db.transaction(async (tx) => {
        const results = [];
        for (const item of parsedList) {
          // Partner intake writes only to this tenant's lead table. Do not call
          // the legacy shared WhatsApp intelligence repository or return its
          // global state to a partner-domain caller.
          const identity = createTenantLeadIdentityHashes(item, identitySecret);
          const hasPhone = Boolean(normalizePhoneForMatch(item.rawPhone));
          const hasEmail = Boolean(normalizeEmailForMatch(item.rawEmail));
          const hasContact = hasPhone || hasEmail;
          const phoneCountryMatch = !item.rawPhone.trim() || isPhoneCountryConsistent(item.rawPhone, item.country);
          const hasKnownCountry = item.country.trim().length > 0 && item.country.trim().toLowerCase() !== 'unknown';
          const hasCompleteDates = !item.missingFields.includes('Exact check-in & check-out dates');
          const qualified = hasContact && phoneCountryMatch && hasKnownCountry && hasCompleteDates &&
            item.resortName !== 'Maldives Resort' && item.villaType !== 'Villa Category Pending';
          const validationMissingFields = [...item.missingFields];
          if (item.rawPhone.trim() && !phoneCountryMatch) validationMissingFields.unshift('Verify phone country code matches stated country');
          const leadId = crypto.randomUUID();
          const encryptedContact = encryptLeadContact(
            { phone: item.rawPhone, email: item.rawEmail }, contactEncryption.keyring,
            contactEncryption.activeKeyId, `${req.tenant!.id}:${leadId}`,
          );
          const inserted = await tx.insert(tenantLeads).values({
            id: leadId, tenantId: req.tenant!.id, source: 'whatsapp_msra',
            dedupeKey: identity.dedupeKey, contactHash: identity.contactHash, ...encryptedContact,
            maskedPhone: item.maskedPhone || null, maskedEmail: item.maskedEmail || null,
            country: item.country || null, resortCode: item.resortCode, resortName: item.resortName,
            villaType: item.villaType, checkIn: item.checkIn, checkOut: item.checkOut,
            missingFieldsJson: JSON.stringify(validationMissingFields), qualified, receivedAt: serverReceivedAt,
          }).onConflictDoNothing({
            target: [tenantLeads.tenantId, tenantLeads.dedupeKey],
          }).returning({ id: tenantLeads.id });
          results.push({
            id: inserted[0]?.id || null, deduplicated: inserted.length === 0,
            resortCode: item.resortCode, resortName: item.resortName,
            maskedPhone: item.maskedPhone, maskedEmail: item.maskedEmail,
            checkIn: item.checkIn, checkOut: item.checkOut, nights: item.nights,
            occupancyLabel: item.occupancyLabel, villaType: item.villaType, country: item.country,
            receivedAt: serverReceivedAt.toISOString(),
          });
        }
        const ingestedCount = results.filter((result) => !result.deduplicated).length;
        const deduplicatedCount = results.length - ingestedCount;
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: req.tenant!.id,
          actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'partner.msra_lead_batch_ingested', targetType: 'tenant_lead_batch', targetId: batchId,
          detailsJson: JSON.stringify({ source: 'manual_msra_group_paste', leadCount: results.length, ingestedCount, deduplicatedCount, serverReceivedAt }),
        });
        return { results, ingestedCount, deduplicatedCount };
      });

      res.status(201).json({
        ok: true,
        ...outcome,
        human_approved_to_send: false,
        raw_contact_persisted: false,
        contact_storage: 'AES-256-GCM encrypted; authorized partner sales roles only',
        serverReceivedAt: serverReceivedAt.toISOString(),
        serverReceivedTimeZone: 'Indian/Maldives',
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

      const actor = verifiedActor(req);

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
      const actor = verifiedActor(req);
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
      const actor = verifiedActor(req);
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
      const actor = verifiedActor(req);
      const outcome = await updateCustomerPrivacyTx({ customerId, action, actor });
      const intel = await getWhatsAppIntelState();
      res.json({ ok: true, outcome, intel });
    } catch (error: any) {
      const safe = sanitizeFinanceError(error, 'Failed to apply customer privacy control.');
      res.status(safe.status).json({ ok: false, error: safe.message });
    }
  });

  // Live WhatsApp Web Multi-Device QR Pairing & Read-Only All-Chats Sync (Zero Auto-Send, Zero QR DB Storage)
  app.get('/api/whatsapp/web/status', requireAnyRole('admin', 'sales', 'reservations'), (_req, res) => {
    res.json(whatsappWebManager.getStatus());
  });

  app.post('/api/whatsapp/web/connect', requireAnyRole('admin', 'reservations'), async (req: AuthRequest, res) => {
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

  app.post('/api/whatsapp/web/disconnect', requireAnyRole('admin', 'reservations'), async (req: AuthRequest, res) => {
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

  app.post('/api/whatsapp/web/refresh-groups', requireAnyRole('admin', 'reservations'), async (_req, res) => {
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

  app.get('/api/whatsapp/web/chats', requireAnyRole('admin', 'sales', 'reservations'), (req, res) => {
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

  app.get('/api/whatsapp/web/chats/:chatKey/messages', requireAnyRole('admin', 'sales', 'reservations'), (req, res) => {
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

  app.post('/api/whatsapp/web/chats/:chatKey/import', requireAnyRole('admin', 'sales', 'reservations'), async (req: AuthRequest, res) => {
    try {
      const chatKey = String(req.params.chatKey || '').trim();
      if (!/^wa_[a-f0-9]{16}$/.test(chatKey)) {
        return res.status(400).json({ ok: false, error: 'Invalid chatKey format.' });
      }
      const chat = whatsappWebManager.getChatByKey(chatKey);
      if (!chat) {
        return res.status(404).json({ ok: false, error: 'Synced chat not found in active session.' });
      }
      const actor = verifiedActor(req);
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
    app.get('/assets/aistudio/lead_interception_report_0546ca1d.json', (_req, res) => {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.status(404).json({ error: 'Not found' });
    });
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  await seedStagingTenantFixtures();
  await runProductionRecoveryExportOnStart();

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
