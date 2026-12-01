import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReadinessChecks, type ReadinessEnvironment } from '../src/server/readiness.ts';

const allTenantTables = [
  'tenants', 'tenant_domains', 'tenant_memberships', 'tenant_property_entitlements',
  'tenant_leads', 'tenant_booking_attributions', 'tenant_subdomains',
  'tenant_performance_snapshots', 'tenant_growth_policies', 'tenant_provider_events',
];
const baseEnv: ReadinessEnvironment = {
  CONTACT_HASH_SECRET: 'secret-hash-7f91',
  LEAD_CONTACT_ENCRYPTION_KEYRING: 'secret-keyring-9b27',
  LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID: 'secret-key-id-3a18',
  TIMELINESAI_WEBHOOK_SECRET: 'secret-webhook-51d2',
  TIMELINESAI_MSRA_CHAT_ID: 'secret-chat-id-0a12',
  TIMELINESAI_MSRA_WHATSAPP_ACCOUNT_ID: 'secret-account-id-4c21',
  TIMELINESAI_MSRA_TENANT_ID: 'secret-tenant-id-6e32',
  WHATSAPP_SESSION_PGP_PUBLIC_KEY: 'secret-public-key-1a82',
  WHATSAPP_SESSION_PGP_PRIVATE_KEYS: 'secret-private-keyring-1d92',
  WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE: 'secret-passphrase-9c11',
  GOOGLE_ADS_DEVELOPER_TOKEN: 'secret-developer-token-5f21',
  GOOGLE_ADS_CLIENT_ID: 'secret-client-id-4a21',
  GOOGLE_ADS_CLIENT_SECRET: 'secret-client-secret-3b18',
  GOOGLE_ADS_REFRESH_TOKEN: 'secret-refresh-token-2f91',
  GOOGLE_ADS_CUSTOMER_ID: 'secret-customer-id-1a2b',
  YANDEX_DIRECT_TOKEN: 'secret-yandex-token-2b3c',
  YANDEX_DIRECT_CLIENT_LOGIN: 'secret-agency-login-7c8d',
};

test('tenant schema remains blocked when required tables are missing', () => {
  const checks = buildReadinessChecks({ tables: new Set(['users', 'commercial_properties']), env: {}, databaseOk: true });
  const tenant = checks.find((item) => item.id === 'tenant-schema');
  assert.equal(tenant?.status, 'blocked');
  assert.match(tenant?.detail || '', /tenant_domains/);
});

test('configured credentials are reported as needing verification, never as provider-connected', () => {
  const checks = buildReadinessChecks({ tables: new Set(allTenantTables), env: baseEnv, databaseOk: true });
  assert.equal(checks.find((item) => item.id === 'timelinesai')?.status, 'needs_owner');
  assert.equal(checks.find((item) => item.id === 'google-ads')?.status, 'needs_owner');
  assert.equal(checks.find((item) => item.id === 'yandex')?.status, 'needs_owner');
  assert.equal(checks.find((item) => item.id === 'whatsapp-session')?.status, 'needs_owner');
});

test('missing encryption and provider credentials are not configured', () => {
  const checks = buildReadinessChecks({ tables: new Set(allTenantTables), env: {}, databaseOk: true });
  assert.equal(checks.find((item) => item.id === 'contact-encryption')?.status, 'not_configured');
  assert.equal(checks.find((item) => item.id === 'timelinesai')?.status, 'not_configured');
  assert.equal(checks.find((item) => item.id === 'google-ads')?.status, 'not_configured');
  assert.equal(checks.find((item) => item.id === 'yandex')?.status, 'not_configured');
});

test('Gmail and hard advertising spend enforcement remain blocked until implementation exists', () => {
  const checks = buildReadinessChecks({ tables: new Set(allTenantTables), env: baseEnv, databaseOk: true });
  assert.equal(checks.find((item) => item.id === 'gmail-openpgp')?.status, 'blocked');
  assert.equal(checks.find((item) => item.id === 'ads-hard-cap')?.status, 'blocked');
});

test('database outage marks database and dependent schema checks blocked', () => {
  const checks = buildReadinessChecks({ tables: new Set(), env: baseEnv, databaseOk: false });
  assert.equal(checks.find((item) => item.id === 'database')?.status, 'blocked');
  assert.equal(checks.find((item) => item.id === 'core-schema')?.status, 'blocked');
  assert.equal(checks.find((item) => item.id === 'tenant-schema')?.status, 'blocked');
});

test('readiness output never includes configured secret values', () => {
  const checks = buildReadinessChecks({ tables: new Set(allTenantTables), env: baseEnv, databaseOk: true });
  const output = JSON.stringify(checks);
  for (const value of Object.values(baseEnv).filter((item): item is string => Boolean(item))) assert.equal(output.includes(value), false);
});
