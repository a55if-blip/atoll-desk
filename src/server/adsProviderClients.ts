const GOOGLE_ADS_API_VERSION = 'v26';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ADS_API_BASE = 'https://googleads.googleapis.com';
const YANDEX_REPORTS_URL = 'https://api.direct.yandex.com/json/v5/reports';

export interface CampaignMetricRow {
  campaignId: string;
  campaignName: string;
  status?: string;
  impressions: number;
  clicks: number;
  cost: number;
  currencyCode: string | null;
  conversions: number | null;
  conversionValue: number | null;
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`ADS_PROVIDER_NOT_CONFIGURED:${name}`);
  return value;
}

function numberValue(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseGoogleAdsSearchStream(payload: unknown): CampaignMetricRow[] {
  const batches = Array.isArray(payload) ? payload : [];
  const rows = batches.flatMap((batch: any) => Array.isArray(batch?.results) ? batch.results : []);
  return rows.map((row: any) => ({
    campaignId: String(row?.campaign?.id ?? ''),
    campaignName: String(row?.campaign?.name ?? ''),
    status: String(row?.campaign?.status ?? ''),
    impressions: numberValue(row?.metrics?.impressions),
    clicks: numberValue(row?.metrics?.clicks),
    cost: numberValue(row?.metrics?.costMicros) / 1_000_000,
    currencyCode: row?.customer?.currencyCode ? String(row.customer.currencyCode) : null,
    conversions: row?.metrics?.conversions == null ? null : numberValue(row.metrics.conversions),
    conversionValue: row?.metrics?.conversionsValue == null ? null : numberValue(row.metrics.conversionsValue),
  })).filter((row) => row.campaignId);
}

export function parseYandexDirectTsv(report: string): CampaignMetricRow[] {
  const lines = report.replace(/^\uFEFF/, '').trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split('\t').map((value) => value.trim());
  const index = (name: string) => headers.indexOf(name);
  const campaignIdIndex = index('CampaignId');
  const campaignNameIndex = index('CampaignName');
  const impressionsIndex = index('Impressions');
  const clicksIndex = index('Clicks');
  const costIndex = index('Cost');
  const conversionsIndex = index('Conversions');
  const revenueIndex = index('Revenue');
  if ([campaignIdIndex, campaignNameIndex, impressionsIndex, clicksIndex, costIndex].some((i) => i < 0)) {
    throw new Error('YANDEX_REPORT_FORMAT_UNEXPECTED');
  }
  return lines.slice(1).map((line) => {
    const values = line.split('\t');
    const conversionCell = conversionsIndex < 0 ? undefined : values[conversionsIndex];
    const conversions = conversionCell === undefined || conversionCell.trim() === '' ? null : numberValue(conversionCell);
    return {
      campaignId: String(values[campaignIdIndex] || ''),
      campaignName: String(values[campaignNameIndex] || ''),
      impressions: numberValue(values[impressionsIndex]),
      clicks: numberValue(values[clicksIndex]),
      cost: numberValue(values[costIndex]),
      currencyCode: null,
      conversions,
      conversionValue: revenueIndex < 0 || values[revenueIndex] === undefined || values[revenueIndex].trim() === '' ? null : numberValue(values[revenueIndex]),
    };
  }).filter((row) => row.campaignId);
}

async function googleAdsAccessToken(): Promise<string> {
  const body = new URLSearchParams({
    client_id: requiredEnv('GOOGLE_ADS_CLIENT_ID'),
    client_secret: requiredEnv('GOOGLE_ADS_CLIENT_SECRET'),
    refresh_token: requiredEnv('GOOGLE_ADS_REFRESH_TOKEN'),
    grant_type: 'refresh_token',
  });
  const response = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error('GOOGLE_ADS_OAUTH_FAILED:' + response.status);
  const result = await response.json() as { access_token?: string };
  if (!result.access_token) throw new Error('GOOGLE_ADS_OAUTH_TOKEN_MISSING');
  return result.access_token;
}

/** Read-only Google Ads campaign reporting. No mutate/write endpoints exist here. */
export async function fetchGoogleAdsCampaignMetrics(): Promise<{
  provider: 'google_ads'; customerId: string; fetchedAt: string; campaigns: CampaignMetricRow[];
}> {
  const developerToken = requiredEnv('GOOGLE_ADS_DEVELOPER_TOKEN');
  const customerId = requiredEnv('GOOGLE_ADS_CUSTOMER_ID').replace(/-/g, '');
  const accessToken = await googleAdsAccessToken();
  const query = [
    'SELECT campaign.id, campaign.name, campaign.status, customer.currency_code,',
    'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value',
    'FROM campaign',
    'WHERE segments.date DURING LAST_30_DAYS AND campaign.status != REMOVED',
  ].join(' ');
  const headers: Record<string, string> = {
    Authorization: 'Bearer ' + accessToken,
    'developer-token': developerToken,
    'Content-Type': 'application/json',
  };
  const loginCustomerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, '').trim();
  if (loginCustomerId) headers['login-customer-id'] = loginCustomerId;
  const response = await fetch(
    GOOGLE_ADS_API_BASE + '/' + GOOGLE_ADS_API_VERSION + '/customers/' + encodeURIComponent(customerId) + '/googleAds:searchStream',
    { method: 'POST', headers, body: JSON.stringify({ query }), signal: AbortSignal.timeout(15_000) },
  );
  if (!response.ok) throw new Error('GOOGLE_ADS_REPORT_FAILED:' + response.status);
  const payload = await response.json();
  return { provider: 'google_ads', customerId, fetchedAt: new Date().toISOString(), campaigns: parseGoogleAdsSearchStream(payload) };
}

/** Read-only Yandex Direct report. A queued report is surfaced as pending, never guessed. */
export async function fetchYandexDirectCampaignMetrics(): Promise<{
  provider: 'yandex_direct'; fetchedAt: string; currencyCode: null; campaigns: CampaignMetricRow[];
}> {
  const token = requiredEnv('YANDEX_DIRECT_TOKEN');
  const clientLogin = requiredEnv('YANDEX_DIRECT_CLIENT_LOGIN');
  const reportRequest = {
    params: {
      SelectionCriteria: {},
      Page: { Limit: 1000 },
      FieldNames: ['CampaignId', 'CampaignName', 'Impressions', 'Clicks', 'Cost', 'Conversions', 'Revenue'],
      ReportName: 'AtollDesk campaign performance ' + new Date().toISOString(),
      ReportType: 'CAMPAIGN_PERFORMANCE_REPORT',
      DateRangeType: 'LAST_30_DAYS',
      Format: 'TSV',
      IncludeVAT: 'NO',
    },
  };
  const response = await fetch(YANDEX_REPORTS_URL, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Client-Login': clientLogin,
      'Accept-Language': 'en',
      processingMode: 'auto',
      returnMoneyInMicros: 'false',
      skipReportHeader: 'true',
      skipReportSummary: 'true',
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(reportRequest),
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 201 || response.status === 202) {
    const retryAfter = response.headers.get('RetryIn') || response.headers.get('Retry-After') || 'unknown';
    throw new Error('YANDEX_REPORT_PENDING:' + retryAfter);
  }
  if (!response.ok) throw new Error('YANDEX_DIRECT_REPORT_FAILED:' + response.status);
  const report = await response.text();
  return {
    provider: 'yandex_direct', fetchedAt: new Date().toISOString(), currencyCode: null,
    campaigns: parseYandexDirectTsv(report),
  };
}
