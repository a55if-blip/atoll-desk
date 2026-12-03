import test from 'node:test';
import assert from 'node:assert/strict';
import { isPartnerPerformanceSnapshotCurrent, type PartnerPerformanceMetrics } from '../src/server/partnerPerformance.ts';

const periodStart = new Date('2026-11-01T00:00:00Z');
const periodEnd = new Date('2026-12-01T00:00:00Z');
const metrics: PartnerPerformanceMetrics = {
  leadCount: 10, qualifiedLeadCount: 8, bookingCount: 2, responseSlaPct: 90,
  bookingProfitMarginUsd: 1000, partnerShareUsd: 500, platformShareUsd: 500,
  periodStart, periodEnd,
};
const snapshot = {
  dataStatus: 'verified', periodStart, periodEnd, leadCount: 10, qualifiedLeadCount: 8,
  bookingCount: 2, responseSlaPct: 90, bookingProfitMarginUsd: 1000,
  partnerShareUsd: 500, platformShareUsd: 500,
};

test('owner-reviewed partner performance snapshot is current only when every live metric matches', () => {
  assert.equal(isPartnerPerformanceSnapshotCurrent(snapshot, metrics), true);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, dataStatus: 'partial' }, metrics), false);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, leadCount: 11 }, metrics), false);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, responseSlaPct: 80 }, metrics), false);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, bookingProfitMarginUsd: 900 }, metrics), false);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, partnerShareUsd: 400 }, metrics), false);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, platformShareUsd: 600 }, metrics), false);
  assert.equal(isPartnerPerformanceSnapshotCurrent({ ...snapshot, periodEnd: new Date('2026-11-30T00:00:00Z') }, metrics), false);
});
