import { randomUUID } from 'node:crypto';
import type { Application, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireAuth } from '../middleware/auth.ts';
import { requireTenantAccess } from '../middleware/tenantAccess.ts';
import { pool } from '../db/index.ts';
import { syncMinistryCatalog } from './ministryCatalogSync.ts';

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
    if (!['pending_review', 'approved', 'rejected', 'all'].includes(requestedStatus)) {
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
                source_name, first_seen_at, last_seen_at, review_status
           FROM ministry_catalog_staging
          WHERE ($1 = 'all' OR review_status = $1)
          ORDER BY last_seen_at DESC, property_name ASC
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
