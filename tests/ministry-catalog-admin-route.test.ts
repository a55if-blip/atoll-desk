import test from 'node:test';
import assert from 'node:assert/strict';
import express, { type RequestHandler } from 'express';
import type { AddressInfo } from 'node:net';
import type { syncMinistryCatalog } from '../src/server/ministryCatalogSync.ts';
import { registerMinistryCatalogAdminRoute } from '../src/server/ministryCatalogAdminRoute.ts';

type Sync = typeof syncMinistryCatalog;
type Tenant = {
  id: string;
  slug: string;
  displayName: string;
  type: 'platform' | 'partner';
  role: 'platform_superuser' | 'partner_admin';
  platformOverride: boolean;
};

const platformTenant: Tenant = {
  id: 'tenant-atolldesk-platform',
  slug: 'atolldesk',
  displayName: 'Atoll Desk',
  type: 'platform',
  role: 'platform_superuser',
  platformOverride: true,
};

const partnerTenant: Tenant = {
  id: 'tenant-reservationsandsales',
  slug: 'reservationsandsales',
  displayName: 'Reservations & Sales',
  type: 'partner',
  role: 'partner_admin',
  platformOverride: false,
};

const auth: RequestHandler = (req, res, next) => {
  if (req.headers.authorization !== 'Bearer test-token') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

function tenantAccess(tenant: Tenant, onCall?: () => void): RequestHandler {
  return (req, _res, next) => {
    onCall?.();
    Object.assign(req, { tenant });
    next();
  };
}

async function sendRequest(options: {
  tenant: Tenant;
  sync: Sync;
  authorization?: string | null;
  onTenantAccess?: () => void;
}): Promise<Response> {
  const app = express();
  registerMinistryCatalogAdminRoute(app, {
    requireAuth: auth,
    requireTenantAccess: tenantAccess(options.tenant, options.onTenantAccess),
    sync: options.sync,
  });

  const server = app.listen(0);
  try {
    const address = server.address() as AddressInfo;
    const headers: Record<string, string> = {};
    if (options.authorization !== null) {
      headers.authorization = options.authorization ?? 'Bearer test-token';
    }
    return await fetch('http://127.0.0.1:' + address.port + '/api/platform/catalog/ministry-sync', {
      method: 'POST',
      headers,
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

const stagedSummary = {
  fetched: 2,
  staged: 2,
  duplicateCount: 0,
  categoryCounts: { resort: 2 },
  skippedCategories: [],
  failedCategories: [],
  partial: false,
  sourceUrl: 'https://www.tourism.gov.mv/en/registered/facilities/filter-t1',
  sourceCsvUrls: ['https://www.tourism.gov.mv/en/registered/facilities/export.csv'],
  syncedAt: '2026-12-03T00:00:00.000Z',
};

test('platformOwnerCanStageMinistryCatalogForReview', async () => {
  let syncCalls = 0;
  const response = await sendRequest({
    tenant: platformTenant,
    sync: async () => {
      syncCalls += 1;
      return stagedSummary;
    },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    ...stagedSummary,
    reviewRequired: true,
    sellableRatesChanged: false,
  });
  assert.equal(syncCalls, 1);
});

test('partnerAdminCannotStageMinistryCatalog', async () => {
  let syncCalls = 0;
  const response = await sendRequest({
    tenant: partnerTenant,
    sync: async () => {
      syncCalls += 1;
      return stagedSummary;
    },
  });

  assert.equal(response.status, 403);
  assert.equal(syncCalls, 0);
});

test('unauthenticatedRequestCannotStageMinistryCatalog', async () => {
  let tenantAccessCalls = 0;
  let syncCalls = 0;
  const response = await sendRequest({
    tenant: platformTenant,
    authorization: null,
    onTenantAccess: () => {
      tenantAccessCalls += 1;
    },
    sync: async () => {
      syncCalls += 1;
      return stagedSummary;
    },
  });

  assert.equal(response.status, 401);
  assert.equal(tenantAccessCalls, 0);
  assert.equal(syncCalls, 0);
});

test('syncFailureDoesNotExposeInternalError', async () => {
  const response = await sendRequest({
    tenant: platformTenant,
    sync: async () => {
      throw new Error('internal-secret-value');
    },
  });

  assert.equal(response.status, 503);
  const body = await response.text();
  assert.match(body, /catalogue staging failed/i);
  assert.doesNotMatch(body, /internal-secret-value/);
});
