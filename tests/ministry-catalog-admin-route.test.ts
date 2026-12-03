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

async function sendReviewRequest(options: {
  method: 'GET' | 'PATCH' | 'POST';
  path: string;
  tenant?: Tenant;
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  body?: unknown;
  authorization?: string | null;
}): Promise<Response> {
  const app = express();
  app.use(express.json());
  const verifiedAuth: RequestHandler = (req, res, next) => {
    if (req.headers.authorization !== 'Bearer test-token') return res.status(401).json({ error: 'Unauthorized' });
    Object.assign(req, { user: { email: 'abc@atolldesk.xyz', email_verified: true } });
    next();
  };
  registerMinistryCatalogAdminRoute(app, {
    requireAuth: verifiedAuth,
    requireTenantAccess: tenantAccess(options.tenant ?? platformTenant),
    sync: async () => stagedSummary,
    query: options.query,
  });
  const server = app.listen(0);
  try {
    const address = server.address() as AddressInfo;
    return await fetch('http://127.0.0.1:' + address.port + options.path, {
      method: options.method,
      headers: {
        authorization: options.authorization ?? 'Bearer test-token',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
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

test('ministryReviewQueueReturnsAStableNextPageCursor', async () => {
  const response = await sendReviewRequest({
    method: 'GET',
    path: '/api/platform/catalog/ministry-review?status=pending_review&limit=2&offset=4',
    query: async () => ({ rows: [
      { source_id: 'd'.repeat(64), property_name: 'One', review_status: 'pending_review' },
      { source_id: 'e'.repeat(64), property_name: 'Two', review_status: 'pending_review' },
      { source_id: 'f'.repeat(64), property_name: 'Three', review_status: 'pending_review' },
    ] }),
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { items: unknown[]; limit: number; offset: number; hasMore: boolean; nextOffset: number | null };
  assert.equal(body.items.length, 2);
  assert.equal(body.limit, 2);
  assert.equal(body.offset, 4);
  assert.equal(body.hasMore, true);
  assert.equal(body.nextOffset, 6);
});

test('partnerAdminCannotReadMinistryReviewQueue', async () => {
  let queryCalls = 0;
  const response = await sendReviewRequest({
    method: 'GET',
    path: '/api/platform/catalog/ministry-review',
    tenant: partnerTenant,
    query: async () => { queryCalls += 1; return { rows: [] }; },
  });
  assert.equal(response.status, 403);
  assert.equal(queryCalls, 0);
});

test('platformReviewDecisionUpdatesStagingAndAuditAtomicallyWithoutPromotion', async () => {
  let statement = '';
  let values: unknown[] = [];
  const response = await sendReviewRequest({
    method: 'PATCH',
    path: '/api/platform/catalog/ministry-review/' + 'b'.repeat(64),
    body: { decision: 'approve', note: 'Official registration checked' },
    query: async (sql, params) => {
      statement = sql;
      values = params ?? [];
      return { rows: [{ source_id: 'b'.repeat(64), property_name: 'Example Resort', review_status: 'approved' }] };
    },
  });
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.promotionPerformed, false);
  assert.equal(body.ratesChanged, false);
  assert.equal(body.partnerEntitlementsChanged, false);
  assert.match(statement, /UPDATE ministry_catalog_staging/);
  assert.match(statement, /INSERT INTO tenant_audit_log/);
  assert.equal(values[1], 'approved');
  assert.equal(values[3], 'abc@atolldesk.xyz');
});

function validPromotionPayload(name: string) {
  const checkedAt = new Date().toISOString();
  const property = {
    name,
    atoll: 'North Malé Atoll',
    kind: 'resort',
    starRating: 5,
    transferType: 'Speedboat',
    transferReturnAdultUsd: 250,
    transferReturnChildUsd: 125,
    greenTaxPerPaxNightUsd: 12,
    defaultCommissionPct: 10,
    imageUrl: 'https://resort.example/images/main.jpg',
    imageAlt: 'Resort beachfront villas',
    supplierName: 'Example Resort Reservations',
    rooms: [{ id: 'beach-villa', name: 'Beach Villa', maxAdults: 2, maxChildren: 1, sqm: 100, mealPlanRatesUsd: { BB: 0, HB: 50, FB: 100, AI: 150 } }],
  };
  const evidenceByField = Object.fromEntries(
    Object.keys(property).map((field) => [field, {
      url: 'https://resort.example/' + field,
      sourceName: 'Official resort source',
      checkedAt,
      note: 'Reviewed against the official source',
    }]),
  );
  return {
    property,
    evidenceByField,
    supplierAgreement: {
      reference: 'SUPPLIER-CONTRACT-2026-01',
      supplierName: property.supplierName,
      validFrom: '2026-01-01',
      validTo: '2027-12-31',
      sourceUrl: 'https://resort.example/agent-contract.pdf',
      sourceName: 'Signed supplier agreement',
      checkedAt,
    },
  };
}

test('promotionRequiresFieldEvidenceAndAnActiveSupplierAgreement', async () => {
  let queryCalls = 0;
  const payload = validPromotionPayload('Example Resort');
  delete (payload.evidenceByField as Record<string, unknown>).transferReturnAdultUsd;
  const response = await sendReviewRequest({
    method: 'POST',
    path: '/api/platform/catalog/ministry-review/' + 'a'.repeat(64) + '/promote',
    body: payload,
    query: async () => { queryCalls += 1; return { rows: [] }; },
  });
  assert.equal(response.status, 400);
  assert.equal(queryCalls, 0);
});

test('platformPromotionCreatesOnlyTheCommercialPropertyAndAuditLink', async () => {
  let statement = '';
  let values: unknown[] = [];
  const payload = validPromotionPayload('Example Resort');
  const response = await sendReviewRequest({
    method: 'POST',
    path: '/api/platform/catalog/ministry-review/' + 'a'.repeat(64) + '/promote',
    body: payload,
    query: async (sql, params) => {
      statement = sql;
      values = params ?? [];
      return { rows: [{ source_id: 'a'.repeat(64), commercial_property_id: 'new-property-id', property_name: 'Example Resort' }] };
    },
  });
  assert.equal(response.status, 201);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.promotionPerformed, true);
  assert.equal(body.ratesChanged, false);
  assert.equal(body.partnerEntitlementsChanged, false);
  assert.match(statement, /INSERT INTO commercial_properties/);
  assert.match(statement, /UPDATE ministry_catalog_staging/);
  assert.match(statement, /INSERT INTO tenant_audit_log/);
  assert.doesNotMatch(statement, /INSERT INTO rate_records/);
  assert.doesNotMatch(statement, /INSERT INTO tenant_property_entitlements/);
  assert.equal(values[0], 'a'.repeat(64));
  assert.equal(values[2], 'Example Resort');
  assert.match(statement, /lower\(btrim\(property_name\)\) = lower\(btrim\(\$3\)\)/);
});

test('partnerAdminCannotPromoteMinistryRecords', async () => {
  let queryCalls = 0;
  const response = await sendReviewRequest({
    method: 'POST',
    path: '/api/platform/catalog/ministry-review/' + 'a'.repeat(64) + '/promote',
    tenant: partnerTenant,
    body: validPromotionPayload('Example Resort'),
    query: async () => { queryCalls += 1; return { rows: [] }; },
  });
  assert.equal(response.status, 403);
  assert.equal(queryCalls, 0);
});

function validRatePayload() {
  const checkedAt = new Date().toISOString();
  const checkIn = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString().slice(0, 10);
  return {
    currency: 'USD',
    supplierAgreementReference: 'SUPPLIER-CONTRACT-2026-01',
    roomCategoryId: 'beach-villa',
    seasonLabel: '2027 Standard Season',
    validFrom: checkIn,
    validTo: new Date(Date.now() + 60 * 24 * 60 * 60_000).toISOString().slice(0, 10),
    rateUsd: 850,
    taxRuleVersion: 'MV-TAX-2025-V1',
    offerNote: 'Supplier net rate; beverages excluded',
    rateEvidence: { url: 'https://resort.example/agent-portal/rates', sourceName: 'Supplier agent portal', checkedAt, note: 'Rate confirmation downloaded today' },
    terms: {
      mealPlan: 'FB',
      occupancy: { adults: 2, children: 1 },
      taxes: { serviceChargePct: 0.1, tgstPct: 0.17, greenTaxPerPaxNightUsd: 12, included: false },
      transfer: { type: 'Speedboat', adultUsd: 250, childUsd: 125, included: false },
      cancellationPolicy: 'Fully chargeable within 14 days of arrival',
      paymentTerms: 'Full prepayment 14 days before arrival',
      stopSale: false, supplyChannel: 'local_agency',
    },
    availability: {
      state: 'Available', checkIn, nights: 5, minStayNights: 3,
      sourceUrl: 'https://resort.example/agent-portal/availability',
      sourceName: 'Supplier live availability', checkedAt, note: 'Supplier confirmed all five nights available',
    },
  };
}

test('verifiedRateRequiresFreshSupplierAndDateScopedAvailabilityEvidence', async () => {
  let queryCalls = 0;
  const payload = validRatePayload();
  payload.availability.checkedAt = '2020-01-01T00:00:00.000Z';
  const response = await sendReviewRequest({
    method: 'POST',
    path: '/api/platform/catalog/commercial-properties/property-1/rates',
    body: payload,
    query: async () => { queryCalls += 1; return { rows: [] }; },
  });
  assert.equal(response.status, 400);
  assert.equal(queryCalls, 0);
});

test('platformCanCreateVerifiedRateWithAvailabilityAndAuditEvidence', async () => {
  let calls = 0;
  const statements: string[] = [];
  const payload = validRatePayload();
  const response = await sendReviewRequest({
    method: 'POST',
    path: '/api/platform/catalog/commercial-properties/property-1/rates',
    body: payload,
    query: async (sql) => {
      calls += 1;
      statements.push(sql);
      if (calls === 1) return { rows: [{
        id: 'property-1', supplier_name: 'Example Resort Reservations',
        transfer_type: 'Speedboat', transfer_return_adult_usd: 250,
        transfer_return_child_usd: 125, green_tax_per_pax_night_usd: 12,
        rooms_json: JSON.stringify([{ id: 'beach-villa', name: 'Beach Villa', maxAdults: 2, maxChildren: 1, sqm: 100, mealPlanRatesUsd: { BB: 0, HB: 50, FB: 100, AI: 150 } }]),
        promotion_evidence_json: JSON.stringify({ supplierAgreement: {
          reference: 'SUPPLIER-CONTRACT-2026-01', supplierName: 'Example Resort Reservations',
          validFrom: '2026-01-01', validTo: '2027-12-31', sourceUrl: 'https://resort.example/contract.pdf',
          sourceName: 'Signed supplier agreement', checkedAt: new Date().toISOString(),
        } }),
      }] };
      return { rows: [{ id: 'rate-record-1', availability_rows_written: 5 }] };
    },
  });
  assert.equal(response.status, 201);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.status, 'VERIFIED');
  assert.equal(body.availabilityRowsWritten, 5);
  assert.equal(calls, 2);
  assert.match(statements[0], /review_status = 'promoted'/);
  assert.match(statements[1], /INSERT INTO rate_records/);
  assert.match(statements[1], /INSERT INTO availability_records/);
  assert.match(statements[1], /INSERT INTO tenant_audit_log/);
});

test('partnerAdminCannotCreateSupplierRates', async () => {
  let queryCalls = 0;
  const response = await sendReviewRequest({
    method: 'POST',
    path: '/api/platform/catalog/commercial-properties/property-1/rates',
    tenant: partnerTenant,
    body: validRatePayload(),
    query: async () => { queryCalls += 1; return { rows: [] }; },
  });
  assert.equal(response.status, 403);
  assert.equal(queryCalls, 0);
});
