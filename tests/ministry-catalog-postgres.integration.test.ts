import test from 'node:test';
import assert from 'node:assert/strict';
import express, { type RequestHandler } from 'express';
import type { AddressInfo } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { pool } from '../src/db/index.ts';
import { ACTIVE_TAX_RULE_VERSION, getTodayIsoDate } from '../src/engine/atollEngine.ts';
import { registerMinistryCatalogAdminRoute } from '../src/server/ministryCatalogAdminRoute.ts';
import { isCurrentEvidenceBackedSupplierRate } from '../src/server/partnerEntitlementPolicy.ts';

const databaseConfigured = process.env.ATOLL_RUN_POSTGRES_INTEGRATION_TEST === 'true';

test('PostgreSQL promotion and supplier-rate workflow persists evidence, rates and stay availability atomically', { skip: !databaseConfigured }, async () => {
  const sourceId = createHash('sha256').update(randomUUID()).digest('hex');
  const checkedAt = new Date().toISOString();
  const today = getTodayIsoDate();
  const futureDate = (days: number) => {
    const date = new Date(today + 'T00:00:00.000Z');
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const validTo = futureDate(365);
  const propertyName = 'Atoll Desk Integration Resort ' + sourceId.slice(0, 8);
  let propertyId = '';
  let rateId = '';

  const app = express();
  app.use(express.json());
  const auth: RequestHandler = (req, res, next) => {
    if (req.headers.authorization !== 'Bearer integration-token') return res.status(401).json({ error: 'Unauthorized' });
    Object.assign(req, { user: { email: 'abc@atolldesk.xyz', email_verified: true } });
    next();
  };
  const tenantAccess: RequestHandler = (req, _res, next) => {
    Object.assign(req, { tenant: {
      id: 'tenant-atolldesk-platform', slug: 'atolldesk', displayName: 'Atoll Desk',
      type: 'platform', role: 'platform_superuser', platformOverride: true,
    } });
    next();
  };
  registerMinistryCatalogAdminRoute(app, {
    requireAuth: auth,
    requireTenantAccess: tenantAccess,
    query: (sql, values) => pool.query(sql, values as any[]),
  });
  const server = app.listen(0);
  const address = server.address() as AddressInfo;
  const send = async (path: string, body: unknown) => fetch('http://127.0.0.1:' + address.port + path, {
    method: 'POST',
    headers: { authorization: 'Bearer integration-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  try {
    await pool.query(
      `INSERT INTO ministry_catalog_staging
        (source_id, property_name, location, beds, rooms, operating_status, operator,
         source_url, source_name, last_seen_at, review_status, raw_record, facility_type)
       VALUES ($1, $2, 'North Malé Atoll', 10, 10, 'Operating', 'Integration Operator',
         'https://tourism.gov.mv/integration-record', 'Ministry integration fixture', now(), 'approved', '{}'::jsonb, 'resort')`,
      [sourceId, propertyName],
    );

    const evidenceFields = ['name', 'atoll', 'kind', 'starRating', 'transferType', 'transferReturnAdultUsd', 'transferReturnChildUsd', 'greenTaxPerPaxNightUsd', 'defaultCommissionPct', 'imageUrl', 'imageAlt', 'supplierName', 'rooms'];
    const promotionPayload = {
      property: {
        name: propertyName, atoll: 'North Malé Atoll', kind: 'resort', starRating: 5,
        transferType: 'Speedboat', transferReturnAdultUsd: 250, transferReturnChildUsd: 125,
        greenTaxPerPaxNightUsd: 12, defaultCommissionPct: 10,
        imageUrl: 'https://resort.example/integration.jpg', imageAlt: 'Integration resort beachfront',
        supplierName: 'Integration Supplier',
        rooms: [{ id: 'beach-villa', name: 'Beach Villa', maxAdults: 2, maxChildren: 1, sqm: 100, mealPlanRatesUsd: { BB: 0, HB: 50, FB: 100, AI: 150 } }],
      },
      evidenceByField: Object.fromEntries(evidenceFields.map((field) => [field, {
        url: 'https://resort.example/evidence/' + field, sourceName: 'Integration official source', checkedAt, note: 'Integration evidence reviewed',
      }])),
      supplierAgreement: {
        reference: 'INTEGRATION-SUPPLIER-AGREEMENT', supplierName: 'Integration Supplier',
        validFrom: today, validTo, sourceUrl: 'https://resort.example/agreement.pdf',
        sourceName: 'Signed integration supplier agreement', checkedAt,
      },
    };

    const promotionResponse = await send('/api/platform/catalog/ministry-review/' + sourceId + '/promote', promotionPayload);
    const promotionText = await promotionResponse.text();
    assert.equal(promotionResponse.status, 201, promotionText);
    const promotion = JSON.parse(promotionText) as { item: { commercial_property_id: string }; promotionPerformed: boolean };
    assert.equal(promotion.promotionPerformed, true);
    propertyId = promotion.item.commercial_property_id;

    const checkIn = futureDate(2);
    const ratePayload = {
      currency: 'USD',
      supplierAgreementReference: 'INTEGRATION-SUPPLIER-AGREEMENT', roomCategoryId: 'beach-villa',
      seasonLabel: 'Integration Season', validFrom: today, validTo: futureDate(60), rateUsd: 850,
      taxRuleVersion: ACTIVE_TAX_RULE_VERSION, offerNote: 'Integration supplier net rate',
      rateEvidence: { url: 'https://resort.example/agent/rates', sourceName: 'Supplier rate portal', checkedAt, note: 'Current rate verified in integration test' },
      terms: {
        mealPlan: 'FB', occupancy: { adults: 2, children: 1 },
        taxes: { serviceChargePct: 0.1, tgstPct: 0.17, greenTaxPerPaxNightUsd: 12, included: false },
        transfer: { type: 'Speedboat', adultUsd: 250, childUsd: 125, included: false },
        cancellationPolicy: 'Fully chargeable within 14 days', paymentTerms: 'Prepayment 14 days before arrival',
        stopSale: false, supplyChannel: 'local_agency',
      },
      availability: {
        state: 'Available', checkIn, nights: 3, minStayNights: 1,
        sourceUrl: 'https://resort.example/agent/availability', sourceName: 'Supplier availability portal',
        checkedAt, note: 'All requested nights confirmed available',
      },
    };
    const rateResponse = await send('/api/platform/catalog/commercial-properties/' + propertyId + '/rates', ratePayload);
    const rateText = await rateResponse.text();
    assert.equal(rateResponse.status, 201, rateText);
    const rate = JSON.parse(rateText) as { rateId: string; status: string; availabilityRowsWritten: number };
    assert.equal(rate.status, 'VERIFIED');
    assert.equal(rate.availabilityRowsWritten, 3);
    rateId = rate.rateId;

    const [rateRows, availabilityRows] = await Promise.all([
      pool.query('SELECT status, source_tier AS \"sourceTier\", valid_from AS \"validFrom\", valid_to AS \"validTo\", collected_at AS \"collectedAt\", tax_rule_version AS \"taxRuleVersion\", supplier_agreement_reference AS \"supplierAgreementReference\", evidence_json AS \"evidenceJson\", terms_json AS \"termsJson\", verified_at AS \"verifiedAt\", verified_by_email AS \"verifiedByEmail\" FROM rate_records WHERE id = $1', [rateId]),
      pool.query("SELECT count(*)::int AS count FROM availability_records WHERE property_id = $1 AND room_category_id = 'beach-villa' AND date >= $2 AND date < $3 AND state = 'Available'", [propertyId, checkIn, futureDate(5)]),
    ]);
    assert.equal(rateRows.rows.length, 1);
    assert.equal(availabilityRows.rows[0].count, 3);
    assert.equal(isCurrentEvidenceBackedSupplierRate(rateRows.rows[0]), true, JSON.stringify(rateRows.rows[0]));
    const reviewResponse = await fetch('http://127.0.0.1:' + address.port + '/api/platform/catalog/ministry-review?status=promoted&limit=100', {
      headers: { authorization: 'Bearer integration-token' },
    });
    assert.equal(reviewResponse.status, 200);
    const review = await reviewResponse.json() as { items: Array<Record<string, unknown>> };
    const reviewedProperty = review.items.find((item) => item.source_id === sourceId);
    assert.ok(reviewedProperty);
    assert.equal(Number(reviewedProperty.verified_rate_count), 1);

    const conflictCheckIn = futureDate(10);
    const conflictDate = futureDate(11);
    await pool.query(
      `INSERT INTO availability_records
        (id, property_id, room_category_id, date, state, source, verified_at, restriction_note, min_stay_nights)
       VALUES ($1, $2, 'beach-villa', $3, 'Unavailable', 'supplier_contract', '2099-01-01T00:00:00Z', 'Newer supplier evidence blocks stale availability', 1)`,
      [randomUUID(), propertyId, conflictDate],
    );
    const conflictedRatePayload = {
      ...ratePayload,
      seasonLabel: 'Conflict integration season',
      availability: { ...ratePayload.availability, checkIn: conflictCheckIn, nights: 3 },
    };
    const conflictedRateResponse = await send('/api/platform/catalog/commercial-properties/' + propertyId + '/rates', conflictedRatePayload);
    assert.equal(conflictedRateResponse.status, 409);
    const partialAvailability = await pool.query(
      `SELECT count(*)::int AS count FROM availability_records
        WHERE property_id = $1 AND room_category_id = 'beach-villa'
          AND date >= $2 AND date < $3 AND state = 'Available'`,
      [propertyId, conflictCheckIn, futureDate(13)],
    );
    assert.equal(partialAvailability.rows[0].count, 0, 'conflicted rate must not leave a partial set of available nights');
    const conflictedRates = await pool.query(
      `SELECT count(*)::int AS count FROM rate_records
        WHERE property_id = $1 AND season_label = 'Conflict integration season'`,
      [propertyId],
    );
    assert.equal(conflictedRates.rows[0].count, 0, 'conflicted rate must not be persisted');
  } finally {
    try {
      if (propertyId) {
        await pool.query('DELETE FROM tenant_audit_log WHERE target_id = ANY($1::text[])', [[propertyId, rateId].filter(Boolean)]);
        await pool.query('DELETE FROM rate_records WHERE property_id = $1', [propertyId]);
        await pool.query('DELETE FROM availability_records WHERE property_id = $1', [propertyId]);
        await pool.query('DELETE FROM commercial_properties WHERE id = $1', [propertyId]);
      }
      await pool.query('DELETE FROM ministry_catalog_staging WHERE source_id = $1', [sourceId]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});
