import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')) as {
  entries: Array<{ idx: number; tag: string }>;
};
const migration = readFileSync(new URL('../drizzle/0016_ministry_catalog_commercial_promotion.sql', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/server/ministryCatalogAdminRoute.ts', import.meta.url), 'utf8');

test('commercial promotion migration is the next registered migration', () => {
  const entry = journal.entries.find((item) => item.tag === '0016_ministry_catalog_commercial_promotion');
  assert.deepEqual(entry, { idx: 16, version: '7', when: 1796160000000, tag: '0016_ministry_catalog_commercial_promotion', breakpoints: true });
  assert.match(migration, /commercial_property_id text REFERENCES commercial_properties\(id\)/);
  assert.match(migration, /promotion_evidence_json text/);
  assert.match(migration, /ministry_catalog_commercial_property_uniq/);
});

test('commercial promotion requires platform owner and links source, property and audit atomically', () => {
  assert.match(route, /app\.post\('\/api\/platform\/catalog\/ministry-review\/:sourceId\/promote', auth, tenantAccess/);
  assert.match(route, /review_status = 'approved'/);
  assert.match(route, /INSERT INTO commercial_properties/);
  assert.match(route, /UPDATE ministry_catalog_staging/);
  assert.match(route, /INSERT INTO tenant_audit_log/);
  assert.match(route, /NOT EXISTS \(SELECT 1 FROM commercial_properties/);
  const promotionSection = route.slice(route.indexOf("/ministry-review/:sourceId/promote"), route.indexOf("/commercial-properties/:propertyId/rates"));
  assert.doesNotMatch(promotionSection, /INSERT INTO rate_records/);
  assert.doesNotMatch(promotionSection, /INSERT INTO tenant_property_entitlements/);
});


test('supplier rate evidence migration adds immutable provenance and terms fields', () => {
  const rateMigration = readFileSync(new URL('../drizzle/0017_supplier_rate_evidence.sql', import.meta.url), 'utf8');
  const rateEntry = journal.entries.find((item) => item.tag === '0017_supplier_rate_evidence');
  assert.deepEqual(rateEntry, { idx: 17, version: '7', when: 1796160300000, tag: '0017_supplier_rate_evidence', breakpoints: true });
  assert.match(rateMigration, /supplier_agreement_reference text/);
  assert.match(rateMigration, /evidence_json text/);
  assert.match(rateMigration, /terms_json text/);
  assert.match(rateMigration, /verified_by_email text/);
});


test('partner entitlements require current evidence-backed supplier rates', () => {
  const policy = readFileSync(new URL('../src/server/partnerEntitlementPolicy.ts', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../src/server/tenantDashboardRoutes.ts', import.meta.url), 'utf8');
  assert.match(policy, /RATE_TTL_DAYS/);
  assert.match(policy, /ACTIVE_TAX_RULE_VERSION/);
  assert.match(policy, /availabilityEvidence\.state === 'Available'/);
  assert.match(dashboard, /isCurrentEvidenceBackedSupplierRate/);
  assert.match(dashboard, /CURRENT_EVIDENCE_BACKED_RATE_REQUIRED/);
});
