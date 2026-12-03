import { randomUUID } from 'node:crypto';
import type { Application, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireAuth } from '../middleware/auth.ts';
import { requireTenantAccess } from '../middleware/tenantAccess.ts';
import { pool } from '../db/index.ts';
import { syncMinistryCatalog } from './ministryCatalogSync.ts';
import { ACTIVE_TAX_RULE_VERSION, RATE_TTL_DAYS, assessOct2026GstAmendment, getTodayIsoDate } from '../engine/atollEngine.ts';

type QueryResult = { rows: Record<string, unknown>[] };
type Query = (text: string, values?: unknown[]) => Promise<QueryResult>;

export interface MinistryCatalogAdminRouteDependencies {
  requireAuth?: RequestHandler;
  requireTenantAccess?: RequestHandler;
  sync?: typeof syncMinistryCatalog;
  query?: Query;
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const PROMOTION_EVIDENCE_FIELDS = [
  'name', 'atoll', 'kind', 'starRating', 'transferType', 'transferReturnAdultUsd',
  'transferReturnChildUsd', 'greenTaxPerPaxNightUsd', 'defaultCommissionPct',
  'imageUrl', 'imageAlt', 'supplierName', 'rooms',
] as const;

type PromotionEvidence = { url: string; sourceName: string; checkedAt: string; note: string };

function validHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

function recentEvidence(value: unknown): value is PromotionEvidence {
  if (!value || typeof value !== 'object') return false;
  const evidence = value as Record<string, unknown>;
  const checkedAt = typeof evidence.checkedAt === 'string' ? Date.parse(evidence.checkedAt) : NaN;
  const ageMs = Date.now() - checkedAt;
  return validHttpsUrl(evidence.url) && typeof evidence.sourceName === 'string' && evidence.sourceName.trim().length >= 3 &&
    Number.isFinite(checkedAt) && ageMs >= -5 * 60_000 && ageMs <= 30 * 24 * 60 * 60_000 &&
    typeof evidence.note === 'string' && evidence.note.trim().length >= 5;
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validRateEvidence(value: unknown): value is PromotionEvidence {
  if (!recentEvidence(value)) return false;
  const checkedAt = Date.parse(value.checkedAt);
  const ageMs = Date.now() - checkedAt;
  return ageMs >= -5 * 60_000 && ageMs <= RATE_TTL_DAYS * 24 * 60 * 60_000;
}

function validFreshEvidence(value: unknown): value is PromotionEvidence {
  if (!recentEvidence(value)) return false;
  const checkedAt = Date.parse(value.checkedAt);
  const ageMs = Date.now() - checkedAt;
  return ageMs >= -5 * 60_000 && ageMs <= 24 * 60 * 60_000;
}

function validateRatePayload(body: unknown): Record<string, any> | null {
  if (!body || typeof body !== 'object') return null;
  const payload = body as Record<string, any>;
  const terms = payload.terms;
  const availability = payload.availability;
  if (payload.currency !== 'USD' || typeof payload.supplierAgreementReference !== 'string' || payload.supplierAgreementReference.trim().length < 3 ||
      typeof payload.roomCategoryId !== 'string' || !payload.roomCategoryId.trim() ||
      typeof payload.seasonLabel !== 'string' || !payload.seasonLabel.trim() ||
      !isIsoDate(payload.validFrom) || !isIsoDate(payload.validTo) ||
      payload.validFrom > payload.validTo || typeof payload.rateUsd !== 'number' || !Number.isFinite(payload.rateUsd) || payload.rateUsd <= 0 ||
      payload.taxRuleVersion !== ACTIVE_TAX_RULE_VERSION ||
      typeof payload.offerNote !== 'string' || !validRateEvidence(payload.rateEvidence) ||
      !terms || typeof terms !== 'object' || !availability || typeof availability !== 'object') return null;
  if (!['BB', 'HB', 'FB', 'AI'].includes(String(terms.mealPlan)) ||
      !terms.occupancy || !Number.isInteger(terms.occupancy.adults) || terms.occupancy.adults < 1 ||
      !Number.isInteger(terms.occupancy.children) || terms.occupancy.children < 0 ||
      !terms.taxes || terms.taxes.serviceChargePct !== 0.1 || terms.taxes.tgstPct !== 0.17 ||
      typeof terms.taxes.greenTaxPerPaxNightUsd !== 'number' || !Number.isFinite(terms.taxes.greenTaxPerPaxNightUsd) || terms.taxes.greenTaxPerPaxNightUsd < 0 ||
      terms.taxes.included !== false || !terms.transfer || typeof terms.transfer.type !== 'string' ||
      typeof terms.transfer.adultUsd !== 'number' || !Number.isFinite(terms.transfer.adultUsd) || terms.transfer.adultUsd < 0 ||
      typeof terms.transfer.childUsd !== 'number' || !Number.isFinite(terms.transfer.childUsd) || terms.transfer.childUsd < 0 ||
      terms.transfer.included !== false || typeof terms.cancellationPolicy !== 'string' || terms.cancellationPolicy.trim().length < 5 ||
      typeof terms.paymentTerms !== 'string' || terms.paymentTerms.trim().length < 5 || terms.stopSale !== false ||
      !['local_agency', 'offshore_platform', 'foreign_agent'].includes(String(terms.supplyChannel))) return null;
  const checkIn = availability.checkIn;
  const nights = availability.nights;
  const minStayNights = availability.minStayNights;
  if (availability.state !== 'Available' || !isIsoDate(checkIn) ||
      !Number.isInteger(nights) || nights < 1 || nights > 30 || !Number.isInteger(minStayNights) || minStayNights < 1 || minStayNights > nights ||
      !validFreshEvidence({ url: availability.sourceUrl, sourceName: availability.sourceName, checkedAt: availability.checkedAt, note: availability.note }) ||
      checkIn < payload.validFrom || addDaysIso(checkIn, nights - 1) > payload.validTo || checkIn < getTodayIsoDate()) return null;
  const taxAssessment = assessOct2026GstAmendment({ checkIn, supplyChannel: terms.supplyChannel });
  if (taxAssessment.requiresAssessment && !validFreshEvidence(terms.taxResidencyEvidence)) return null;
  return payload;
}

function addDaysIso(date: string, days: number): string {
  const value = new Date(date + 'T00:00:00.000Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function validatePromotionPayload(body: unknown): {
  property: Record<string, unknown>;
  evidenceByField: Record<string, PromotionEvidence>;
  supplierAgreement: Record<string, string>;
} | null {
  if (!body || typeof body !== 'object') return null;
  const payload = body as Record<string, unknown>;
  if (!payload.property || typeof payload.property !== 'object' || !payload.evidenceByField || typeof payload.evidenceByField !== 'object' ||
      !payload.supplierAgreement || typeof payload.supplierAgreement !== 'object') return null;
  const property = payload.property as Record<string, unknown>;
  const evidenceByField = payload.evidenceByField as Record<string, unknown>;
  const supplierAgreement = payload.supplierAgreement as Record<string, unknown>;
  for (const field of PROMOTION_EVIDENCE_FIELDS) {
    if (!recentEvidence(evidenceByField[field])) return null;
  }
  const rooms = property.rooms;
  if (!['resort', 'hotel', 'guesthouse'].includes(String(property.kind)) ||
      !['Seaplane', 'Speedboat', 'Domestic + Speedboat'].includes(String(property.transferType)) ||
      !Array.isArray(rooms) || rooms.length === 0 || rooms.length > 100 || rooms.some((room) =>
    !room || typeof room !== 'object' || typeof (room as Record<string, unknown>).id !== 'string' ||
    !(room as Record<string, unknown>).id?.toString().trim() || typeof (room as Record<string, unknown>).name !== 'string' ||
    !(room as Record<string, unknown>).name?.toString().trim() ||
    !Number.isInteger((room as Record<string, unknown>).maxAdults) || Number((room as Record<string, unknown>).maxAdults) < 1 ||
    !Number.isInteger((room as Record<string, unknown>).maxChildren) || Number((room as Record<string, unknown>).maxChildren) < 0 ||
    typeof (room as Record<string, unknown>).sqm !== 'number' || !Number.isFinite((room as Record<string, unknown>).sqm) || Number((room as Record<string, unknown>).sqm) <= 0 ||
    !(room as Record<string, unknown>).mealPlanRatesUsd || typeof (room as Record<string, unknown>).mealPlanRatesUsd !== 'object' ||
    ['BB', 'HB', 'FB', 'AI'].some((plan) => typeof ((room as Record<string, unknown>).mealPlanRatesUsd as Record<string, unknown>)[plan] !== 'number' ||
      !Number.isFinite(((room as Record<string, unknown>).mealPlanRatesUsd as Record<string, number>)[plan]) || ((room as Record<string, unknown>).mealPlanRatesUsd as Record<string, number>)[plan] < 0)) ||
      new Set(rooms.map((room) => String((room as Record<string, unknown>).id).trim())).size !== rooms.length) return null;
  const numericFields = ['starRating', 'transferReturnAdultUsd', 'transferReturnChildUsd', 'greenTaxPerPaxNightUsd', 'defaultCommissionPct'];
  if (numericFields.some((field) => typeof property[field] !== 'number' || !Number.isFinite(property[field] as number))) return null;
  if ((property.starRating as number) < 0 || (property.starRating as number) > 7 ||
      (property.transferReturnAdultUsd as number) < 0 || (property.transferReturnChildUsd as number) < 0 ||
      (property.greenTaxPerPaxNightUsd as number) < 0 || (property.defaultCommissionPct as number) < 0 || (property.defaultCommissionPct as number) > 100) return null;
  for (const field of ['name', 'atoll', 'kind', 'transferType', 'imageAlt', 'supplierName']) {
    if (typeof property[field] !== 'string' || !(property[field] as string).trim()) return null;
  }
  if (!validHttpsUrl(property.imageUrl)) return null;
  const agreement = supplierAgreement as Record<string, unknown>;
  const validFrom = isIsoDate(agreement.validFrom) ? Date.parse(agreement.validFrom + 'T00:00:00Z') : NaN;
  const validTo = isIsoDate(agreement.validTo) ? Date.parse(agreement.validTo + 'T23:59:59Z') : NaN;
  const today = Date.now();
  if (typeof agreement.reference !== 'string' || agreement.reference.trim().length < 3 ||
      typeof agreement.supplierName !== 'string' || agreement.supplierName.trim() !== property.supplierName ||
      !validHttpsUrl(agreement.sourceUrl) || typeof agreement.sourceName !== 'string' || agreement.sourceName.trim().length < 3 ||
      !Number.isFinite(validFrom) || !Number.isFinite(validTo) || validFrom > today || validTo < today || validTo < validFrom ||
      !recentEvidence({ url: agreement.sourceUrl, sourceName: agreement.sourceName, checkedAt: agreement.checkedAt, note: agreement.reference })) return null;
  return { property, evidenceByField: evidenceByField as Record<string, PromotionEvidence>, supplierAgreement: agreement as Record<string, string> };
}

function isPlatformSuperuser(req: AuthRequest, res: Response): boolean {
  if (req.tenant?.type !== 'platform' || req.tenant.role !== 'platform_superuser') {
    res.status(403).json({ error: 'Platform owner access is required.' });
    return false;
  }
  return true;
}

/**
 * Platform-only review queue for the official Ministry registry. Decisions
 * update staging metadata and the audit log only; approval is not promotion
 * into commercial_properties and never creates rates or partner entitlements.
 */
export function registerMinistryCatalogAdminRoute(
  app: Application,
  dependencies: MinistryCatalogAdminRouteDependencies = {},
): void {
  const auth = dependencies.requireAuth ?? requireAuth;
  const tenantAccess = dependencies.requireTenantAccess ?? requireTenantAccess;
  const sync = dependencies.sync ?? syncMinistryCatalog;
  const query: Query = dependencies.query ?? ((text, values) => pool.query(text, values));

  app.get('/api/platform/catalog/ministry-review', auth, tenantAccess, async (req: AuthRequest, res: Response) => {
    if (!isPlatformSuperuser(req, res)) return;
    const requestedStatus = String(req.query.status || 'pending_review');
    if (!['pending_review', 'approved', 'rejected', 'promoted', 'all'].includes(requestedStatus)) {
      return res.status(400).json({ error: 'Invalid review status.' });
    }
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || DEFAULT_PAGE_SIZE), 10) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const offset = Math.max(Number.parseInt(String(req.query.offset || '0'), 10) || 0, 0);
    try {
      const result = await query(
        `SELECT source_id, property_name, facility_type, location, address, district,
                website, registration_number, beds, rooms, berths, operating_status,
                operator, contact_phone, contact_email, resort_phone, resort_email,
                owner_name, management_company, state, source_url, source_csv_url,
                staging.source_id, staging.property_name, staging.facility_type, staging.location, staging.address, staging.district,
                staging.website, staging.registration_number, staging.beds, staging.rooms, staging.berths, staging.operating_status,
                staging.operator, staging.contact_phone, staging.contact_email, staging.resort_phone, staging.resort_email,
                staging.owner_name, staging.management_company, staging.state, staging.source_url, staging.source_csv_url,
                staging.source_name, staging.first_seen_at, staging.last_seen_at, staging.review_status,
                staging.commercial_property_id, staging.promoted_at, staging.promoted_by_email,
                staging.promotion_evidence_json, property.rooms_json AS commercial_rooms_json,
                property.supplier_name AS commercial_supplier_name, property.transfer_type AS commercial_transfer_type,
                property.transfer_return_adult_usd AS commercial_transfer_adult_usd,
                property.transfer_return_child_usd AS commercial_transfer_child_usd,
                property.green_tax_per_pax_night_usd AS commercial_green_tax_usd,
                (SELECT count(*) FROM rate_records AS rates
                  WHERE rates.property_id = property.id AND rates.status = 'VERIFIED'
                    AND rates.source_tier = 'supplier_contract' AND rates.supplier_agreement_reference IS NOT NULL
                    AND rates.evidence_json IS NOT NULL AND rates.verified_at IS NOT NULL
                    AND rates.verified_by_email IS NOT NULL AND rates.verified_at >= now() - interval '${RATE_TTL_DAYS} days'
                    AND rates.tax_rule_version = '${ACTIVE_TAX_RULE_VERSION}'
                    AND rates.valid_to >= current_date::text
                    AND rates.collected_at >= (current_date - interval '14 days')::date::text) AS verified_rate_count
           FROM ministry_catalog_staging AS staging
           LEFT JOIN commercial_properties AS property ON property.id = staging.commercial_property_id
          WHERE ($1 = 'all' OR staging.review_status = $1)
          ORDER BY staging.last_seen_at DESC, staging.property_name ASC
          LIMIT $2 OFFSET $3`,
        [requestedStatus, limit + 1, offset],
      );
      const hasMore = result.rows.length > limit;
      const items = hasMore ? result.rows.slice(0, limit) : result.rows;
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.json({
        items,
        limit,
        offset,
        hasMore,
        nextOffset: hasMore ? offset + limit : null,
        reviewOnly: true,
        commercialPropertiesChanged: false,
      });
    } catch (error) {
      console.error('Ministry catalogue review queue failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Ministry catalogue review queue is temporarily unavailable.' });
    }
  });

  app.patch('/api/platform/catalog/ministry-review/:sourceId', auth, tenantAccess, async (req: AuthRequest, res: Response) => {
    if (!isPlatformSuperuser(req, res)) return;
    const sourceId = String(req.params.sourceId || '');
    const decision = req.body?.decision;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
    if (!/^[a-f0-9]{64}$/.test(sourceId)) return res.status(400).json({ error: 'Invalid Ministry source identifier.' });
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }
    const actorEmail = String(req.user?.email || '').trim().toLowerCase();
    if (!actorEmail) return res.status(403).json({ error: 'A verified platform identity is required.' });
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    try {
      // One statement keeps the review-state change and its audit record atomic.
      const result = await query(
        `WITH changed AS (
           UPDATE ministry_catalog_staging
              SET review_status = $2
            WHERE source_id = $1 AND review_status IN ('pending_review', 'approved', 'rejected')
            RETURNING source_id, property_name, facility_type, review_status
         ), audit AS (
           INSERT INTO tenant_audit_log
             (id, tenant_id, actor_email, action, target_type, target_id, details_json)
           SELECT $3, 'tenant-atolldesk-platform', $4, $5,
                  'ministry_catalog_staging', source_id, $6
             FROM changed
           RETURNING id
         )
         SELECT changed.source_id, changed.property_name, changed.facility_type,
                changed.review_status
           FROM changed CROSS JOIN audit`,
        [
          sourceId,
          nextStatus,
          randomUUID(),
          actorEmail,
          decision === 'approve' ? 'ministry_catalog.approved_for_commercial_review' : 'ministry_catalog.rejected',
          JSON.stringify({ note, promotionPerformed: false, source: 'platform_catalog_review' }),
        ],
      );
      if (!result.rows.length) return res.status(404).json({ error: 'Ministry catalogue record was not found.' });
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.json({
        ok: true,
        item: result.rows[0],
        promotionPerformed: false,
        ratesChanged: false,
        partnerEntitlementsChanged: false,
      });
    } catch (error) {
      console.error('Ministry catalogue review decision failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Ministry catalogue review decision could not be saved.' });
    }
  });

  app.post('/api/platform/catalog/ministry-review/:sourceId/promote', auth, tenantAccess, async (req: AuthRequest, res: Response) => {
    if (!isPlatformSuperuser(req, res)) return;
    const sourceId = String(req.params.sourceId || '');
    if (!/^[a-f0-9]{64}$/.test(sourceId)) return res.status(400).json({ error: 'Invalid Ministry source identifier.' });
    const promotion = validatePromotionPayload(req.body);
    if (!promotion) {
      return res.status(400).json({ error: 'Complete every field with recent HTTPS evidence and an active supplier agreement before promotion.' });
    }
    const actorEmail = String(req.user?.email || '').trim().toLowerCase();
    if (!actorEmail) return res.status(403).json({ error: 'A verified platform identity is required.' });
    const property = promotion.property;
    const propertyId = randomUUID();
    const auditId = randomUUID();
    const evidenceJson = JSON.stringify({
      evidenceByField: promotion.evidenceByField,
      supplierAgreement: promotion.supplierAgreement,
      attestedBy: actorEmail,
      attestedAt: new Date().toISOString(),
      promotionBasis: 'platform_owner_reviewed_source_evidence',
    });
    const auditDetails = JSON.stringify({
      ministrySourceId: sourceId,
      supplierAgreementReference: promotion.supplierAgreement.reference,
      supplierAgreementValidFrom: promotion.supplierAgreement.validFrom,
      supplierAgreementValidTo: promotion.supplierAgreement.validTo,
      ratesCreated: false,
      partnerEntitlementsCreated: false,
    });
    try {
      // A single statement atomically creates the commercial catalogue row,
      // links the Ministry source and records the platform audit event.
      const result = await query(
        `WITH candidate AS (
           SELECT source_id FROM ministry_catalog_staging
            WHERE source_id = $1 AND review_status = 'approved'
              AND commercial_property_id IS NULL
              AND lower(btrim(property_name)) = lower(btrim($3))
              AND NOT EXISTS (SELECT 1 FROM commercial_properties AS existing WHERE lower(btrim(existing.name)) = lower(btrim($3)))
            FOR UPDATE
         ), created AS (
           INSERT INTO commercial_properties
             (id, name, atoll, kind, star_rating, transfer_type,
              transfer_return_adult_usd, transfer_return_child_usd,
              green_tax_per_pax_night_usd, default_commission_pct,
              image_url, image_alt, supplier_name, rooms_json)
           SELECT $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
             FROM candidate
           RETURNING id, name
         ), linked AS (
           UPDATE ministry_catalog_staging AS staging
              SET review_status = 'promoted', commercial_property_id = created.id,
                  promoted_at = now(), promoted_by_email = $16,
                  promotion_evidence_json = $17
             FROM created
            WHERE staging.source_id = $1
           RETURNING staging.source_id, staging.property_name,
                     staging.review_status, staging.commercial_property_id
         ), audit AS (
           INSERT INTO tenant_audit_log
             (id, tenant_id, actor_email, action, target_type, target_id, details_json)
           SELECT $19, 'tenant-atolldesk-platform', $16,
                  'ministry_catalog.promoted_to_commercial_property',
                  'commercial_property', commercial_property_id, $18
             FROM linked
           RETURNING id
         )
         SELECT linked.source_id, linked.property_name, linked.review_status,
                linked.commercial_property_id
           FROM linked CROSS JOIN audit`,
        [
          sourceId,
          propertyId,
          String(property.name).trim(),
          String(property.atoll).trim(),
          String(property.kind).trim(),
          property.starRating,
          String(property.transferType).trim(),
          property.transferReturnAdultUsd,
          property.transferReturnChildUsd,
          property.greenTaxPerPaxNightUsd,
          property.defaultCommissionPct,
          property.imageUrl,
          String(property.imageAlt).trim(),
          String(property.supplierName).trim(),
          JSON.stringify(property.rooms),
          actorEmail,
          evidenceJson,
          auditDetails,
          auditId,
        ],
      );
      if (!result.rows.length) {
        return res.status(409).json({ error: 'Only an approved, unpromoted Ministry record with a matching commercial name can be promoted.' });
      }
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(201).json({
        ok: true,
        item: result.rows[0],
        promotionPerformed: true,
        ratesChanged: false,
        partnerEntitlementsChanged: false,
      });
    } catch (error) {
      console.error('Ministry commercial promotion failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Commercial property promotion could not be completed.' });
    }
  });

  app.post('/api/platform/catalog/commercial-properties/:propertyId/rates', auth, tenantAccess, async (req: AuthRequest, res: Response) => {
    if (!isPlatformSuperuser(req, res)) return;
    const propertyId = String(req.params.propertyId || '');
    if (!propertyId || propertyId.length > 120) return res.status(400).json({ error: 'Invalid commercial property identifier.' });
    const rate = validateRatePayload(req.body);
    if (!rate) return res.status(400).json({ error: 'A USD-denominated current supplier rate, complete terms and date-scoped availability evidence are required.' });
    const actorEmail = String(req.user?.email || '').trim().toLowerCase();
    if (!actorEmail) return res.status(403).json({ error: 'A verified platform identity is required.' });
    try {
      const propertyResult = await query(
        `SELECT property.id, property.supplier_name, property.transfer_type,
                property.transfer_return_adult_usd, property.transfer_return_child_usd,
                property.green_tax_per_pax_night_usd, property.rooms_json,
                staging.promotion_evidence_json
           FROM commercial_properties AS property
           JOIN ministry_catalog_staging AS staging
             ON staging.commercial_property_id = property.id
          WHERE property.id = $1 AND staging.review_status = 'promoted'
          LIMIT 1`,
        [propertyId],
      );
      const propertyRow = propertyResult.rows[0];
      if (!propertyRow) return res.status(404).json({ error: 'An evidence-promoted commercial property was not found.' });
      let rooms: Array<Record<string, any>> = [];
      let promotionEvidence: Record<string, any> = {};
      try {
        rooms = JSON.parse(String(propertyRow.rooms_json));
        promotionEvidence = JSON.parse(String(propertyRow.promotion_evidence_json));
      } catch {
        return res.status(409).json({ error: 'Commercial property evidence is incomplete; rates remain blocked.' });
      }
      const room = rooms.find((candidate) => candidate.id === rate.roomCategoryId);
      const agreement = promotionEvidence.supplierAgreement as Record<string, any> | undefined;
      const today = Date.now();
      const agreementFrom = isIsoDate(agreement?.validFrom) ? Date.parse(agreement.validFrom + 'T00:00:00Z') : NaN;
      const agreementTo = isIsoDate(agreement?.validTo) ? Date.parse(agreement.validTo + 'T23:59:59Z') : NaN;
      if (!room || !agreement || agreement.reference !== rate.supplierAgreementReference ||
          agreement.supplierName !== propertyRow.supplier_name || !Number.isFinite(agreementFrom) || !Number.isFinite(agreementTo) ||
          !recentEvidence({ url: agreement.sourceUrl, sourceName: agreement.sourceName, checkedAt: agreement.checkedAt, note: agreement.reference }) ||
          agreementFrom > today || agreementTo < today || rate.validFrom < agreement.validFrom || rate.validTo > agreement.validTo) {
        return res.status(409).json({ error: 'The room category or active supplier agreement does not support this rate.' });
      }
      if (rate.terms.occupancy.adults > Number(room.maxAdults) || rate.terms.occupancy.children > Number(room.maxChildren) ||
          rate.terms.transfer.type !== propertyRow.transfer_type ||
          Math.abs(rate.terms.transfer.adultUsd - Number(propertyRow.transfer_return_adult_usd)) > 0.01 ||
          Math.abs(rate.terms.transfer.childUsd - Number(propertyRow.transfer_return_child_usd)) > 0.01 ||
          Math.abs(rate.terms.taxes.greenTaxPerPaxNightUsd - Number(propertyRow.green_tax_per_pax_night_usd)) > 0.01) {
        return res.status(400).json({ error: 'Occupancy, tax or transfer terms do not match the evidence-promoted property.' });
      }
      const rateId = randomUUID();
      const auditId = randomUUID();
      const rateCheckedAt = new Date(rate.rateEvidence.checkedAt).toISOString();
      const availabilityCheckedAt = new Date(rate.availability.checkedAt).toISOString();
      const dates = Array.from({ length: rate.availability.nights as number }, (_, index) => ({
        id: randomUUID(), date: addDaysIso(rate.availability.checkIn, index),
      }));
      const evidenceJson = JSON.stringify({
        supplierAgreementReference: rate.supplierAgreementReference,
        supplierAgreement: agreement,
        rateEvidence: rate.rateEvidence,
        availabilityEvidence: rate.availability,
        verifiedBy: actorEmail,
      });
      const termsJson = JSON.stringify({ ...rate.terms, currency: rate.currency });
      const offerNote = rate.offerNote.trim();
      const auditDetails = JSON.stringify({
        supplierAgreementReference: rate.supplierAgreementReference,
        roomCategoryId: rate.roomCategoryId,
        validFrom: rate.validFrom,
        validTo: rate.validTo,
        currency: rate.currency,
        rateUsd: rate.rateUsd,
        mealPlan: rate.terms.mealPlan,
        availabilityCheckIn: rate.availability.checkIn,
        availabilityNights: rate.availability.nights,
      });
      const result = await query(
        `WITH dates AS (
           SELECT value->>'id' AS id, value->>'date' AS date
             FROM jsonb_array_elements($19::jsonb) AS value
         ), newer_conflicts AS (
           SELECT EXISTS (
             SELECT 1 FROM availability_records AS existing
             JOIN dates ON dates.date = existing.date
              WHERE existing.property_id = $1 AND existing.room_category_id = $3
                AND existing.verified_at > $16
           ) AS found
         ), availability_written AS (
           INSERT INTO availability_records
             (id, property_id, room_category_id, date, state, source, verified_at, restriction_note, min_stay_nights)
           SELECT dates.id, $1, $3, dates.date, 'Available', 'supplier_contract', $16, NULL, $17
             FROM dates CROSS JOIN newer_conflicts
            WHERE newer_conflicts.found = false
           ON CONFLICT (property_id, room_category_id, date) DO UPDATE
             SET state = 'Available', source = 'supplier_contract', verified_at = EXCLUDED.verified_at,
                 restriction_note = NULL, min_stay_nights = EXCLUDED.min_stay_nights
           WHERE availability_records.verified_at <= EXCLUDED.verified_at
           RETURNING date
         ), gate AS (
           SELECT count(*) = $18::int AS okay FROM availability_written
         ), created_rate AS (
           INSERT INTO rate_records
             (id, property_id, room_category_id, season_label, valid_from, valid_to, rate_usd,
              source_tier, source_url, collected_at, tax_rule_version, offer_note, status, block_reason,
              supplier_agreement_reference, evidence_json, terms_json, verified_at, verified_by_email)
           SELECT $2, $1, $3, $4, $5, $6, $7, 'supplier_contract', $8, $9, $10, $11,
                  'VERIFIED', NULL, $12, $13, $14, now(), $15
             FROM gate WHERE gate.okay
           RETURNING id
         ), audit AS (
           INSERT INTO tenant_audit_log
             (id, tenant_id, actor_email, action, target_type, target_id, details_json)
           SELECT $20, 'tenant-atolldesk-platform', $15, 'supplier_rate.verified',
                  'rate_record', created_rate.id, $21
             FROM created_rate
           RETURNING id
         )
         SELECT created_rate.id, (SELECT count(*) FROM availability_written) AS availability_rows_written
           FROM created_rate CROSS JOIN audit`,
        [
          propertyId, rateId, rate.roomCategoryId, rate.seasonLabel.trim(), rate.validFrom, rate.validTo,
          rate.rateUsd, rate.rateEvidence.url, rateCheckedAt.slice(0, 10), rate.taxRuleVersion.trim(), offerNote,
          rate.supplierAgreementReference, evidenceJson, termsJson, actorEmail, availabilityCheckedAt,
          rate.availability.minStayNights, rate.availability.nights, JSON.stringify(dates), auditId, auditDetails,
        ],
      );
      if (!result.rows.length) return res.status(409).json({ error: 'A newer availability record exists for at least one night; refresh the supplier confirmation before saving this rate.' });
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(201).json({ ok: true, rateId: result.rows[0].id, status: 'VERIFIED', availabilityRowsWritten: Number(result.rows[0].availability_rows_written), partnerEntitlementsChanged: false });
    } catch (error) {
      console.error('Supplier rate verification failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Supplier rate verification could not be completed.' });
    }
  });

  app.post('/api/platform/catalog/ministry-sync', auth, tenantAccess, async (req: AuthRequest, res: Response) => {
    if (!isPlatformSuperuser(req, res)) return;
    try {
      const result = await sync();
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      return res.json({
        ok: true,
        ...result,
        reviewRequired: true,
        sellableRatesChanged: false,
      });
    } catch (error) {
      console.error(
        'Platform Ministry catalogue staging failed:',
        error instanceof Error ? error.name : 'unknown error',
      );
      return res.status(503).json({
        error: 'Ministry catalogue staging failed; no sellable properties or rates were changed.',
      });
    }
  });
}
