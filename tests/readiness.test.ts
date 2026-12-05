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


const RECOVERY_HASH = '2d7dc7924fa5b692d3bba58d1167e9b0d28acdac867d4fdff0a719a54c75475d';
const RECOVERY_EVIDENCE: ReadinessEnvironment = {
  K_SERVICE: 'atoll-desk',
  ATOLL_RECOVERY_VERIFIED_AT: '2026-12-02T09:01:06.760Z',
  ATOLL_RECOVERY_RESTORE_VERIFIED_AT: '2026-12-02T09:09:11.685Z',
  ATOLL_RECOVERY_VERIFIED_SHA256: RECOVERY_HASH,
  ATOLL_RECOVERY_RESTORE_VERIFIED_SHA256: RECOVERY_HASH,
  ATOLL_RECOVERY_VERIFIED_GENERATION: '1796202067030763',
  ATOLL_RECOVERY_MANIFEST_GENERATION: '1796202067231086',
  ATOLL_RECOVERY_ARCHIVE_ENTRIES: '97',
  ATOLL_RECOVERY_RESTORED_TABLE_COUNT: '18',
  ATOLL_RECOVERY_VERIFICATION_METHOD: 'cloud-run-job-postgres18-restore',
  ATOLL_RECOVERY_MAX_AGE_HOURS: '24',
  ATOLL_RECOVERY_ENVIRONMENT: 'production',
  ATOLL_RECOVERY_OBJECT_BUCKET: 'private-atoll-recovery',
  ATOLL_RECOVERY_OBJECT_NAME: 'atoll-desk/production/2026-12-02/database.dump',
  ATOLL_RECOVERY_OBJECT_SIZE_BYTES: '4096',
  ATOLL_RECOVERY_ENGINE_MAJOR_VERSION: '18',
  ATOLL_RECOVERY_SCHEMA_FINGERPRINT: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ATOLL_RECOVERY_RESTORE_SCHEMA_FINGERPRINT: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ATOLL_RECOVERY_RESTORE_RESULT: 'succeeded',
  ATOLL_RECOVERY_RESTORE_ISOLATED: 'true',
  ATOLL_RECOVERY_RESTORE_TARGET_ENVIRONMENT: 'isolated',
  ATOLL_RECOVERY_RESTORE_ENGINE_MAJOR_VERSION: '18',
};
const IDENTITY_EVIDENCE: ReadinessEnvironment = {
  ATOLL_STAGING_FIREBASE_PROJECT_ID: 'dddd-ace72',
  ATOLL_PRODUCTION_FIREBASE_PROJECT_ID: 'maldives-live-6424',
  ATOLL_STAGING_SYNTHETIC_AUTH_DISABLED_IN_PROD: 'true',
  ATOLL_STAGING_SYNTHETIC_USERS_ABSENT_FROM_PROD: 'true',
  ATOLL_STAGING_IDENTITY_COUNT: '9',
  ATOLL_STAGING_IDENTITY_AUDIT_RESULT: 'passed',
  ATOLL_STAGING_IDENTITY_AUDIT_AT: '2026-12-02T09:18:29.000Z',
  ATOLL_STAGING_FIREBASE_IAM_ISOLATION_RESULT: 'passed',
  ATOLL_STAGING_FIREBASE_IAM_ISOLATION_AT: '2026-12-02T09:18:29.000Z',
  ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_RESULT: 'passed',
  ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_AT: '2026-12-02T09:18:29.000Z',
  ATOLL_STAGING_AUTH_ACCEPTANCE_RESULT: 'passed',
  ATOLL_STAGING_AUTH_ACCEPTANCE_AT: '2026-12-02T08:56:11.000Z',
  ATOLL_STAGING_AUTH_ACCEPTANCE_PASSED_COUNT: '11',
  ATOLL_STAGING_AUTH_ACCEPTANCE_SKIPPED_COUNT: '0',
  ATOLL_STAGING_AUTH_ACCEPTANCE_SKIPPED_REASON: 'none',
  ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_RESULT: 'passed',
  ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_AT: '2026-12-02T09:18:29.000Z',
  ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_RESULT: 'passed',
  ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_AT: '2026-12-02T09:18:29.000Z',
};
const EVIDENCE_NOW = Date.parse('2026-12-02T09:20:00.000Z');

test('production recovery readiness requires a fresh checksum-matched PostgreSQL 18 restore', () => {
  const checks = buildReadinessChecks({
    tables: new Set(),
    env: RECOVERY_EVIDENCE,
    databaseOk: true,
    nowMs: EVIDENCE_NOW,
  });
  const recovery = checks.find((item) => item.id === 'production-recovery');
  assert.equal(recovery?.status, 'passed');
  assert.match(recovery?.detail || '', /restored into an isolated PostgreSQL 18 database/);
  assert.match(recovery?.detail || '', /Developer edition/);
  assert.equal(JSON.stringify(recovery).includes(RECOVERY_HASH), false);
});

test('production recovery readiness requires explicit environment and engine identity fields', () => {
  const missingEnvironment = { ...RECOVERY_EVIDENCE };
  delete missingEnvironment.ATOLL_RECOVERY_ENVIRONMENT;
  const missing = buildReadinessChecks({ tables: new Set(), env: missingEnvironment, databaseOk: true, nowMs: EVIDENCE_NOW });
  assert.equal(missing.find((item) => item.id === 'production-recovery')?.status, 'not_configured');

  const wrongEnvironment = buildReadinessChecks({
    tables: new Set(),
    env: { ...RECOVERY_EVIDENCE, ATOLL_RECOVERY_ENVIRONMENT: 'staging' },
    databaseOk: true,
    nowMs: EVIDENCE_NOW,
  });
  assert.equal(wrongEnvironment.find((item) => item.id === 'production-recovery')?.status, 'blocked');
});

test('production recovery readiness blocks mismatched hashes and stale restore evidence', () => {
  const mismatched = buildReadinessChecks({
    tables: new Set(),
    env: { ...RECOVERY_EVIDENCE, ATOLL_RECOVERY_RESTORE_VERIFIED_SHA256: '0'.repeat(64) },
    databaseOk: true,
    nowMs: EVIDENCE_NOW,
  });
  assert.equal(mismatched.find((item) => item.id === 'production-recovery')?.status, 'blocked');

  const stale = buildReadinessChecks({
    tables: new Set(),
    env: RECOVERY_EVIDENCE,
    databaseOk: true,
    nowMs: Date.parse('2026-12-04T09:20:00.000Z'),
  });
  assert.equal(stale.find((item) => item.id === 'production-recovery')?.status, 'blocked');
});

test('production Firebase identity isolation requires the production project and no staging verifier', () => {
  const env: ReadinessEnvironment = {
    ...IDENTITY_EVIDENCE,
    K_SERVICE: 'atoll-desk',
    FIREBASE_PROJECT_ID: 'maldives-live-6424',
    FIREBASE_AUDIENCE: 'maldives-live-6424',
  };
  const checks = buildReadinessChecks({ tables: new Set(), env, databaseOk: true, nowMs: EVIDENCE_NOW });
  assert.equal(checks.find((item) => item.id === 'firebase-identity-isolation')?.status, 'passed');

  const unsafe = buildReadinessChecks({
    tables: new Set(),
    env: { ...env, STAGING_TEST_AUTH_ENABLED: 'true', STAGING_TEST_AUTH_SECRET: 'synthetic-test-only-secret' },
    databaseOk: true,
    nowMs: EVIDENCE_NOW,
  });
  assert.equal(unsafe.find((item) => item.id === 'firebase-identity-isolation')?.status, 'blocked');
});

test('staging Firebase identity isolation requires the dedicated project and staging-only verifier', () => {
  const env: ReadinessEnvironment = {
    ...IDENTITY_EVIDENCE,
    K_SERVICE: 'atoll-desk-staging',
    FIREBASE_PROJECT_ID: 'dddd-ace72',
    FIREBASE_AUDIENCE: 'dddd-ace72',
    STAGING_TEST_AUTH_ENABLED: 'true',
    STAGING_TEST_AUTH_AUDIENCE: 'atoll-desk-staging',
    STAGING_TEST_AUTH_SECRET: 'synthetic-test-only-secret',
  };
  const checks = buildReadinessChecks({ tables: new Set(), env, databaseOk: true, nowMs: EVIDENCE_NOW });
  assert.equal(checks.find((item) => item.id === 'firebase-identity-isolation')?.status, 'passed');

  const productionProjectOnStaging = buildReadinessChecks({
    tables: new Set(),
    env: { ...env, FIREBASE_PROJECT_ID: 'maldives-live-6424', FIREBASE_AUDIENCE: 'maldives-live-6424' },
    databaseOk: true,
    nowMs: EVIDENCE_NOW,
  });
  assert.equal(productionProjectOnStaging.find((item) => item.id === 'firebase-identity-isolation')?.status, 'blocked');
});

test('Firebase identity readiness requires isolated Auth and SQL Secret Manager IAM grants', () => {
  const env: ReadinessEnvironment = {
    ...IDENTITY_EVIDENCE,
    K_SERVICE: 'atoll-desk',
    FIREBASE_PROJECT_ID: 'maldives-live-6424',
    FIREBASE_AUDIENCE: 'maldives-live-6424',
  };
  const crossProjectAuthGrant = buildReadinessChecks({
    tables: new Set(),
    env: { ...env, ATOLL_STAGING_FIREBASE_IAM_ISOLATION_RESULT: 'failed' },
    databaseOk: true,
    nowMs: EVIDENCE_NOW,
  });
  assert.equal(crossProjectAuthGrant.find((item) => item.id === 'firebase-identity-isolation')?.status, 'blocked');

  const missingSecretIsolation = { ...env };
  delete missingSecretIsolation.ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_RESULT;
  const missing = buildReadinessChecks({ tables: new Set(), env: missingSecretIsolation, databaseOk: true, nowMs: EVIDENCE_NOW });
  assert.equal(missing.find((item) => item.id === 'firebase-identity-isolation')?.status, 'not_configured');
});

test('new recovery and identity readiness checks never expose hashes or staging test secrets', () => {
  const env: ReadinessEnvironment = {
    ...RECOVERY_EVIDENCE,
    ...IDENTITY_EVIDENCE,
    K_SERVICE: 'atoll-desk',
    FIREBASE_PROJECT_ID: 'maldives-live-6424',
    FIREBASE_AUDIENCE: 'maldives-live-6424',
    STAGING_TEST_AUTH_SECRET: 'synthetic-test-only-secret',
  };
  const output = JSON.stringify(buildReadinessChecks({ tables: new Set(), env, databaseOk: true, nowMs: EVIDENCE_NOW }));
  assert.equal(output.includes(RECOVERY_HASH), false);
  assert.equal(output.includes('synthetic-test-only-secret'), false);
});

test('identity isolation readiness stays unconfigured without fresh real Firebase cross-project token evidence', () => {
  const env: ReadinessEnvironment = {
    ...IDENTITY_EVIDENCE,
    K_SERVICE: 'atoll-desk',
    FIREBASE_PROJECT_ID: 'maldives-live-6424',
    FIREBASE_AUDIENCE: 'maldives-live-6424',
  };
  delete env.ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_RESULT;
  delete env.ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_RESULT;
  const checks = buildReadinessChecks({ tables: new Set(), env, databaseOk: true, nowMs: EVIDENCE_NOW });
  assert.equal(checks.find((item) => item.id === 'firebase-identity-isolation')?.status, 'not_configured');
});


test('production recovery and identity readiness pass with the final real Firebase cross-project attestation', () => {
  const env: ReadinessEnvironment = {
    ...RECOVERY_EVIDENCE,
    ...IDENTITY_EVIDENCE,
    K_SERVICE: 'atoll-desk',
    FIREBASE_PROJECT_ID: 'maldives-live-6424',
    FIREBASE_AUDIENCE: 'maldives-live-6424',
    ATOLL_STAGING_FIREBASE_IAM_ISOLATION_RESULT: 'passed',
    ATOLL_STAGING_FIREBASE_IAM_ISOLATION_AT: '2026-12-02T10:39:27Z',
    ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_RESULT: 'passed',
    ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_AT: '2026-12-02T10:39:27Z',
    ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_RESULT: 'passed',
    ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_AT: '2026-12-02T11:15:58Z',
    ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_RESULT: 'passed',
    ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_AT: '2026-12-02T11:15:58Z',
  };
  const checks = buildReadinessChecks({
    tables: new Set(),
    env,
    databaseOk: true,
    nowMs: Date.parse('2026-12-02T11:16:30Z'),
  });
  assert.equal(checks.find((item) => item.id === 'production-recovery')?.status, 'passed');
  assert.equal(checks.find((item) => item.id === 'firebase-identity-isolation')?.status, 'passed');
  const output = JSON.stringify(checks);
  assert.equal(output.includes(RECOVERY_HASH), false);
  assert.equal(output.includes('synthetic-test-only-secret'), false);
});
