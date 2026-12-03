import test from 'node:test';
import assert from 'node:assert/strict';
import { ADS_DAILY_BUDGET_CAP_USD, ADS_ALLOWED_BIDDING_STRATEGY, classifyAdsAutomationChange, evaluatePropertyDailySpend } from '../src/server/adsPolicy.ts';

test('advertising policy caps each property at USD 15 per day without requiring budget exhaustion', () => {
  assert.equal(ADS_DAILY_BUDGET_CAP_USD, 15);
  assert.equal(evaluatePropertyDailySpend(4).remainingUsd, 11);
  assert.equal(evaluatePropertyDailySpend(9).remainingUsd, 6);
  assert.equal(evaluatePropertyDailySpend(15).capReached, true);
  assert.equal(evaluatePropertyDailySpend(16).overCapUsd, 1);
});

test('automated bid optimization is the only provider automation permitted', () => {
  assert.equal(ADS_ALLOWED_BIDDING_STRATEGY, 'MAXIMIZE_CONVERSIONS');
  assert.equal(classifyAdsAutomationChange('bid_optimization'), 'allowed');
  for (const change of ['budget', 'keyword', 'targeting', 'ad_copy', 'asset', 'campaign_status', 'auto_apply_recommendation', 'campaign_creation'] as const) {
    assert.equal(classifyAdsAutomationChange(change), 'approval_required', `${change} must require approval`);
  }
});

test('daily spend evaluator never recommends spending unused budget', () => {
  assert.deepEqual(evaluatePropertyDailySpend(0), { spendUsd: 0, remainingUsd: 15, capReached: false, overCapUsd: 0 });
  assert.equal(evaluatePropertyDailySpend(7.25).remainingUsd, 7.75);
});
