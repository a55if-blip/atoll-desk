import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/components/AdsChannelsModule.tsx', import.meta.url), 'utf8');
test('ads safety lock cannot be toggled locally and sample metrics are labelled', () => {
  assert.match(source, /const adsEnabled = false/);
  assert.doesNotMatch(source, /setAdsEnabled/);
  assert.match(source, /ads_enabled = false \(PAUSED Lock\)/);
  assert.match(source, /Strict advertising policy · provider changes locked/);
  assert.match(source, /Maximum budget: \$\{ADS_DAILY_BUDGET_CAP_USD\} USD per property per day/);
  assert.match(source, /Only automated bidding optimization/);
  assert.match(source, /provider panels fetch read-only reports/);
  assert.match(source, /Generate Draft Campaign/);
  assert.match(source, /provider report/);
  assert.match(source, /READ ONLY/);
  assert.match(source, /\/api\/platform\/ads\/google\/campaigns/);
  assert.match(source, /\/api\/platform\/ads\/yandex\/campaigns/);
});
