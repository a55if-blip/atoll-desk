export type ReadinessStatus = 'passed' | 'blocked' | 'needs_owner' | 'not_configured' | 'warning';
export type ReadinessCategory = 'platform' | 'security' | 'integrations' | 'commercial' | 'advertising';

export interface ReadinessCheck {
  id: string;
  category: ReadinessCategory;
  title: string;
  status: ReadinessStatus;
  detail: string;
  action: string;
}

export type ReadinessEnvironment = Record<string, string | undefined>;

const CORE_TABLES = [
  'users',
  'commercial_properties',
  'rate_records',
  'availability_records',
  'commercial_enquiries',
  'audit_events',
  'journal_entries',
  'journal_lines',
  'booking_finance_links',
  'treasury_accounts',
  'bank_feed_lines',
  'whatsapp_session_store',
] as const;

const TENANT_TABLES = [
  'tenants',
  'tenant_domains',
  'tenant_memberships',
  'tenant_property_entitlements',
  'tenant_leads',
  'tenant_booking_attributions',
  'tenant_subdomains',
  'tenant_performance_snapshots',
  'tenant_growth_policies',
  'tenant_provider_events',
] as const;

function hasAll(env: ReadinessEnvironment, names: string[]): boolean {
  return names.every((name) => Boolean(env[name]?.trim()));
}

function missingTables(tables: Set<string>, required: readonly string[]): string[] {
  return required.filter((name) => !tables.has(name));
}

function configuredStatus(configured: boolean, detail: string, action: string): ReadinessStatus {
  return configured ? 'needs_owner' : 'not_configured';
}

/** Pure, secret-safe readiness evaluation. Never returns environment values. */
export function buildReadinessChecks(input: {
  tables: Set<string>;
  env: ReadinessEnvironment;
  databaseOk: boolean;
}): ReadinessCheck[] {
  const coreMissing = missingTables(input.tables, CORE_TABLES);
  const tenantMissing = missingTables(input.tables, TENANT_TABLES);
  const contactKeys = hasAll(input.env, [
    'CONTACT_HASH_SECRET',
    'LEAD_CONTACT_ENCRYPTION_KEYRING',
    'LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID',
  ]);
  const timelines = hasAll(input.env, [
    'TIMELINESAI_WEBHOOK_SECRET',
    'TIMELINESAI_MSRA_CHAT_ID',
    'TIMELINESAI_MSRA_WHATSAPP_ACCOUNT_ID',
    'TIMELINESAI_MSRA_TENANT_ID',
    'CONTACT_HASH_SECRET',
    'LEAD_CONTACT_ENCRYPTION_KEYRING',
    'LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID',
  ]);
  const whatsappSessionKeys = hasAll(input.env, [
    'WHATSAPP_SESSION_PGP_PUBLIC_KEY',
    'WHATSAPP_SESSION_PGP_PRIVATE_KEYS',
    'WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE',
  ]);
  const googleAds = hasAll(input.env, [
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
    'GOOGLE_ADS_REFRESH_TOKEN',
    'GOOGLE_ADS_CUSTOMER_ID',
  ]);
  const yandex = hasAll(input.env, ['YANDEX_DIRECT_TOKEN', 'YANDEX_DIRECT_CLIENT_LOGIN']);

  return [
    {
      id: 'database',
      category: 'platform',
      title: 'Production database connection',
      status: input.databaseOk ? 'passed' : 'blocked',
      detail: input.databaseOk ? 'The application connected to PostgreSQL for this check.' : 'The application could not verify a PostgreSQL connection.',
      action: input.databaseOk ? 'No action required.' : 'Restore the approved PostgreSQL connection and retry this check.',
    },
    {
      id: 'core-schema',
      category: 'platform',
      title: 'Core operational schema',
      status: input.databaseOk && coreMissing.length === 0 ? 'passed' : 'blocked',
      detail: input.databaseOk
        ? coreMissing.length ? 'Missing tables: ' + coreMissing.join(', ') : 'Core operational tables are present.'
        : 'Cannot inspect tables while the database is unavailable.',
      action: coreMissing.length ? 'Review migrations and a verified backup/restore plan before applying schema changes.' : 'No action required.',
    },
    {
      id: 'tenant-schema',
      category: 'security',
      title: 'Partner tenancy schema',
      status: input.databaseOk && tenantMissing.length === 0 ? 'passed' : 'blocked',
      detail: input.databaseOk
        ? tenantMissing.length ? 'Missing tables: ' + tenantMissing.join(', ') : 'Tenant, membership, domain and lead tables are present.'
        : 'Cannot inspect tenant tables while the database is unavailable.',
      action: tenantMissing.length ? 'Complete and verify the tenant migrations after a recoverable database backup is available. Partner access remains disabled.' : 'Run tenant isolation and membership acceptance tests before activating partner hosts.',
    },
    {
      id: 'contact-encryption',
      category: 'security',
      title: 'Lead contact encryption keys',
      status: configuredStatus(contactKeys, '', ''),
      detail: contactKeys ? 'Key configuration is present; decryption, key rotation and restore still require verification.' : 'One or more required contact hash/encryption key settings are absent.',
      action: contactKeys ? 'Run the production-safe keyring verification and restore rehearsal.' : 'Provision CONTACT_HASH_SECRET and the lead contact encryption keyring through Secret Manager.',
    },
    {
      id: 'whatsapp-session',
      category: 'security',
      title: 'Encrypted WhatsApp session store',
      status: configuredStatus(whatsappSessionKeys, '', ''),
      detail: whatsappSessionKeys ? 'OpenPGP session key settings are present; production decrypt/rotation/restore is not yet proven.' : 'OpenPGP session key configuration is incomplete.',
      action: whatsappSessionKeys ? 'Run a production-safe encrypted session restore rehearsal.' : 'Provision the OpenPGP public key, private keyring and passphrase through the approved secret store.',
    },
    {
      id: 'timelinesai',
      category: 'integrations',
      title: 'TimelinesAI inbound lead connection',
      status: configuredStatus(timelines, '', ''),
      detail: timelines ? 'Webhook configuration is present; provider subscription and a real inbound delivery have not been verified.' : 'Webhook secret, MSRA chat/account/tenant mapping or contact encryption configuration is missing.',
      action: 'Register the provider webhook, verify account/chat mapping and complete a test inbound event with duplicate and timestamp checks.',
    },
    {
      id: 'gmail-openpgp',
      category: 'integrations',
      title: 'Gmail and OpenPGP email workflow',
      status: 'blocked',
      detail: 'The encryption helper exists, but Gmail OAuth, mailbox ingestion, thread correlation, recipient-key registry and PGP/MIME delivery are not integrated into the runtime.',
      action: 'Implement Gmail OAuth and mailbox/thread pipeline, provision trusted keys, then test encrypted delivery and reject plaintext fallback.',
    },
    {
      id: 'google-ads',
      category: 'advertising',
      title: 'Google Ads reporting connection',
      status: configuredStatus(googleAds, '', ''),
      detail: googleAds ? 'Credential settings are present; OAuth and customer reporting have not been verified in this readiness check.' : 'Google Ads reporting credentials are incomplete.',
      action: 'Connect the approved customer account and verify read-only reporting, currency and attribution before using performance figures.',
    },
    {
      id: 'yandex',
      category: 'advertising',
      title: 'Yandex Direct reporting connection',
      status: configuredStatus(yandex, '', ''),
      detail: yandex ? 'Credential settings are present; a successful report and account currency have not been verified.' : 'Yandex Direct token or client login is missing.',
      action: 'Connect the approved agency account and verify a read-only report and currency.',
    },
    {
      id: 'ads-hard-cap',
      category: 'advertising',
      title: 'USD 15 per-property daily hard spend stop',
      status: 'blocked',
      detail: 'The $15 ceiling and approval policy exist in application code, but a technical per-property daily stop is not enforced. Google can overdeliver against average daily budgets.',
      action: 'Implement and verify a fail-closed spend monitor/stop mechanism before enabling campaigns. Keep all non-bid changes approval-only.',
    },
    {
      id: 'domain-routing',
      category: 'platform',
      title: 'Platform and partner domain routing',
      status: 'needs_owner',
      detail: 'Production API is available on Cloud Run. Firebase Hosting API rewrites and partner DNS/TLS ownership verification are not complete.',
      action: 'Configure and test Hosting-to-Cloud-Run routing, then complete TXT ownership and TLS checks for each approved domain.',
    },
    {
      id: 'resort-portfolio',
      category: 'commercial',
      title: 'Approved resort portfolio and live sellable rates',
      status: 'needs_owner',
      detail: 'The public Ministry catalogue is not proof of a resort contract, live rate, stop-sale or room availability. No initial partner resort portfolio has been approved.',
      action: 'Select the initial resort portfolio and verify contracts, taxes, transfers, rate validity, stop-sales and availability before enabling quotes.',
    },
  ];
}
