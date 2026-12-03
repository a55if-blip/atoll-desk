# Advertising provider reporting setup

Atoll Desk now has platform-owner-only, read-only reporting adapters for Google Ads and Yandex Direct. They fetch the previous 30 days of campaign metrics and do not create campaigns, change bids, enable spend or mutate provider accounts.

## Google Ads

Configure these environment variables in the server secret manager (never in chat or committed files):

- `GOOGLE_ADS_DEVELOPER_TOKEN`
- `GOOGLE_ADS_CLIENT_ID`
- `GOOGLE_ADS_CLIENT_SECRET`
- `GOOGLE_ADS_REFRESH_TOKEN`
- `GOOGLE_ADS_CUSTOMER_ID` (digits, hyphens accepted)
- `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (optional manager account)

The adapter refreshes an OAuth access token and calls Google Ads API v26 `googleAds:searchStream` with a read-only GAQL query for campaign impressions, clicks, cost, conversions and conversion value over the last 30 days. Cost is normalized from micros into the customer's account currency.

## Yandex Direct

Configure:

- `YANDEX_DIRECT_TOKEN`
- `YANDEX_DIRECT_CLIENT_LOGIN`

The adapter calls Yandex Direct API v5 Reports using `CAMPAIGN_PERFORMANCE_REPORT` for the last 30 days. It returns cost in the account currency but the report response does not identify that currency in this adapter; do not compare Yandex cost directly with Google cost until the account currency is independently confirmed and normalized. A queued report is surfaced as pending and can be retried by refreshing the page.

## UI and safety

- Platform-owner-only API routes: `GET /api/platform/ads/google/campaigns` and `GET /api/platform/ads/yandex/campaigns`.
- Partner users cannot call these routes; both require platform-owner authorization.
- Ads page displays live read-only reports only when credentials are configured. Existing campaign cards and funnel KPIs remain clearly labelled sample previews.
- `ads_enabled` remains hard-locked false. No campaign mutation endpoints are implemented.
- The current adapters do not yet correlate click IDs, UTM/subdomain attribution, verified booking revenue or partner profit shares. Those require consented landing-page tracking and trusted booking attribution before ROI can be reported.
- No provider credentials were available in this build environment, so live account connectivity has not been verified.

## Official API references
- Google Ads API v26 customer fields and selectable currency: https://developers.google.com/google-ads/api/fields/v26/customer
- Yandex Direct API v5 report specification: https://yandex.com/dev/direct/doc/en/spec
- Yandex Direct report output format: https://yandex.com/dev/direct/doc/en/report-format
- Yandex Direct report HTTP headers and retry interval: https://yandex.com/dev/direct/doc/en/headers

## Mandatory account automation and budget policy

Atoll Desk policy defaults are defined in src/server/adsPolicy.ts:

- Maximum intended budget: **USD 15 per property per day**. This is a ceiling, not a target; there is no instruction to exhaust the budget.
- Preferred bidding objective: **Maximize Conversions**.
- The only permitted automated provider behavior is bid optimization within that approved strategy.
- Google Ads auto-apply recommendations and all other automated or manual provider changes are approval-only: budgets, campaign creation/status, keywords, targeting, ads, assets, and strategy changes.
- Yandex automation and optimization changes are also approval-only except for the explicitly approved bidding behavior once configured.
- No provider mutation endpoints are implemented. Current Google/Yandex adapters are read-only.

**Important budget limitation:** USD 15 per property per day is the Atoll Desk policy ceiling. A normal Google Ads average-daily-budget setting is not necessarily a strict per-calendar-day maximum and can overdeliver on an individual day. The current read-only integration does not enforce a hard stop or automatically pause spend. Do not represent the ceiling as technically enforced until a separately approved control integration has been implemented, tested against provider overdelivery behavior, and verified in the live account. No account settings or campaigns have been changed by this documentation or policy code.
