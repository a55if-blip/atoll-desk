import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSubdomainReleaseEligibility } from '../src/server/tenantPolicy.ts';

const criteria = { minLeadCount: 100, minQualifiedLeadCount: 60, minBookingCount: 10, minConversionPct: 10, minResponseSlaPct: 90 };

test('additional subdomain eligibility requires all verified performance thresholds', () => {
  const result = evaluateSubdomainReleaseEligibility(
    { leadCount: 120, qualifiedLeadCount: 80, bookingCount: 15, responseSlaPct: 95 }, criteria,
  );
  assert.equal(result.eligible, true);
  assert.equal(result.conversionPct, 12.5);
});

test('a partner below any configured performance threshold is not eligible', () => {
  assert.equal(evaluateSubdomainReleaseEligibility(
    { leadCount: 120, qualifiedLeadCount: 80, bookingCount: 9, responseSlaPct: 95 }, criteria,
  ).eligible, false);
  assert.equal(evaluateSubdomainReleaseEligibility(
    { leadCount: 120, qualifiedLeadCount: 50, bookingCount: 15, responseSlaPct: 95 }, criteria,
  ).eligible, false);
  assert.equal(evaluateSubdomainReleaseEligibility(
    { leadCount: 120, qualifiedLeadCount: 80, bookingCount: 15, responseSlaPct: 89.9 }, criteria,
  ).eligible, false);
});

test('no policy, no verified snapshot or incomplete metrics fail closed', () => {
  assert.equal(evaluateSubdomainReleaseEligibility(null, criteria).reason, 'verified_performance_unavailable');
  assert.equal(evaluateSubdomainReleaseEligibility({ leadCount: 120, qualifiedLeadCount: 80, bookingCount: 15, responseSlaPct: 95 }, null).reason, 'growth_policy_not_configured');
  assert.equal(evaluateSubdomainReleaseEligibility({ leadCount: 120, qualifiedLeadCount: 80, bookingCount: null, responseSlaPct: 95 }, criteria).reason, 'performance_snapshot_incomplete');
});

test('zero leads cannot earn an extra subdomain through a fabricated conversion rate', () => {
  const result = evaluateSubdomainReleaseEligibility({ leadCount: 0, qualifiedLeadCount: 0, bookingCount: 0, responseSlaPct: 100 }, criteria);
  assert.equal(result.eligible, false);
  assert.equal(result.conversionPct, 0);
});
