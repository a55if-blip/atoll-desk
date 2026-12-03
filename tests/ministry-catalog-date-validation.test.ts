import assert from 'node:assert/strict';
import test from 'node:test';
import { isActiveIsoDateRange } from '../src/server/ministryCatalogAdminRoute.ts';

test('supplier agreement is active on the Maldives business date at UTC day rollover', () => {
  assert.equal(isActiveIsoDateRange('2026-12-04', '2027-12-04', '2026-12-04'), true);
});

test('supplier agreement is inactive outside its inclusive Maldives business-date range', () => {
  assert.equal(isActiveIsoDateRange('2026-12-05', '2027-12-04', '2026-12-04'), false);
  assert.equal(isActiveIsoDateRange('2026-12-03', '2026-12-03', '2026-12-04'), false);
});

test('supplier agreement rejects malformed or reversed date ranges', () => {
  assert.equal(isActiveIsoDateRange('2026-02-30', '2027-12-04', '2026-12-04'), false);
  assert.equal(isActiveIsoDateRange('2027-01-01', '2026-12-04', '2026-12-04'), false);
});
