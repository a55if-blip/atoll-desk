import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchGoogleAdsCampaignMetrics, fetchYandexDirectCampaignMetrics, parseGoogleAdsSearchStream, parseYandexDirectTsv } from '../src/server/adsProviderClients.ts';
import { readFileSync } from 'node:fs';

test('Google Ads SearchStream parser normalizes campaign metrics and micros cost', () => {
  const rows = parseGoogleAdsSearchStream([{
    results: [{
      campaign: { id: '123', name: 'Maldives resort search', status: 'ENABLED' },
      customer: { currencyCode: 'USD' },
      metrics: { impressions: '1200', clicks: '84', costMicros: '32500000', conversions: 4, conversionsValue: 920 },
    }],
  }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].campaignId, '123');
  assert.equal(rows[0].impressions, 1200);
  assert.equal(rows[0].clicks, 84);
  assert.equal(rows[0].cost, 32.5);
  assert.equal(rows[0].currencyCode, 'USD');
  assert.equal(rows[0].conversions, 4);
  assert.equal(rows[0].conversionValue, 920);
});

test('Yandex Direct TSV parser handles account-currency cost and absent conversion data', () => {
  const rows = parseYandexDirectTsv([
    'CampaignId\tCampaignName\tImpressions\tClicks\tCost\tConversions\tRevenue',
    '77\tMaldives resort campaigns\t4500\t123\t220.75\t6\t980.5',
    '78\tBrand awareness\t2000\t55\t90.25\t\t',
  ].join('\n'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].campaignId, '77');
  assert.equal(rows[0].cost, 220.75);
  assert.equal(rows[0].conversions, 6);
  assert.equal(rows[0].currencyCode, null);
  assert.equal(rows[0].conversionValue, 980.5);
  assert.equal(rows[1].conversions, null);
  assert.equal(rows[1].conversionValue, null);
});

test('Yandex Direct parser rejects unexpected report schema instead of guessing columns', () => {
  assert.throws(() => parseYandexDirectTsv('Unexpected\tHeader\n1\t2'), /YANDEX_REPORT_FORMAT_UNEXPECTED/);
});

test('ads provider adapters expose only read-only reporting operations', () => {
  const source = readFileSync(new URL('../src/server/adsProviderClients.ts', import.meta.url), 'utf8');
  assert.match(source, /googleAds:searchStream/);
  assert.match(source, /CAMPAIGN_PERFORMANCE_REPORT/);
  assert.doesNotMatch(source, /googleAds:mutate|campaigns:mutate|\/campaigns\/create/i);
});


test('provider clients fail closed without credentials and do not attempt network requests', async () => {
  const keys = ['GOOGLE_ADS_DEVELOPER_TOKEN', 'GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET', 'GOOGLE_ADS_REFRESH_TOKEN', 'GOOGLE_ADS_CUSTOMER_ID', 'YANDEX_DIRECT_TOKEN', 'YANDEX_DIRECT_CLIENT_LOGIN'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  try {
    await assert.rejects(fetchGoogleAdsCampaignMetrics(), /ADS_PROVIDER_NOT_CONFIGURED:GOOGLE_ADS_DEVELOPER_TOKEN/);
    await assert.rejects(fetchYandexDirectCampaignMetrics(), /ADS_PROVIDER_NOT_CONFIGURED:YANDEX_DIRECT_TOKEN/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
