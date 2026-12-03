import type { Application, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireAuth } from '../middleware/auth.ts';
import { requireTenantAccess } from '../middleware/tenantAccess.ts';
import { syncMinistryCatalog } from './ministryCatalogSync.ts';

export interface MinistryCatalogAdminRouteDependencies {
  requireAuth?: RequestHandler;
  requireTenantAccess?: RequestHandler;
  sync?: typeof syncMinistryCatalog;
}

/**
 * Register the authenticated platform-owner action for staging the official
 * Ministry facility registry. The sync writes only ministry_catalog_staging;
 * a human must review provenance before any commercial property/rate is live.
 */
export function registerMinistryCatalogAdminRoute(
  app: Application,
  dependencies: MinistryCatalogAdminRouteDependencies = {},
): void {
  const auth = dependencies.requireAuth ?? requireAuth;
  const tenantAccess = dependencies.requireTenantAccess ?? requireTenantAccess;
  const sync = dependencies.sync ?? syncMinistryCatalog;

  app.post('/api/platform/catalog/ministry-sync', auth, tenantAccess, async (req: AuthRequest, res: Response) => {
    if (req.tenant?.type !== 'platform' || req.tenant.role !== 'platform_superuser') {
      return res.status(403).json({ error: 'Platform owner access is required.' });
    }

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
