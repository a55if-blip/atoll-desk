import { validateRecoveryAttestation } from './recoveryIntegrity.ts';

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

const SHA256_HEX = /^[a-f0-9]{64}$/i;
const POSITIVE_INTEGER = /^[1-9]\d*$/;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

function isFreshTimestamp(value: string | undefined, nowMs: number, maxAgeMs: number): boolean {
  const timestamp = Date.parse(value || '');
  return Number.isFinite(timestamp)
    && timestamp <= nowMs + MAX_CLOCK_SKEW_MS
    && nowMs - timestamp <= maxAgeMs;
}

function evaluateProductionRecovery(env: ReadinessEnvironment, nowMs: number): Pick<ReadinessCheck, 'status' | 'detail' | 'action'> {
  if (env.K_SERVICE !== 'atoll-desk') {
    return {
      status: 'not_configured',
      detail: 'Production recovery evidence is evaluated on the production service only.',
      action: 'Verify the production recovery point and restore rehearsal on the production service.',
    };
  }

  const required = [
    'ATOLL_RECOVERY_VERIFIED_AT',
    'ATOLL_RECOVERY_RESTORE_VERIFIED_AT',
    'ATOLL_RECOVERY_VERIFIED_SHA256',
    'ATOLL_RECOVERY_RESTORE_VERIFIED_SHA256',
    'ATOLL_RECOVERY_VERIFIED_GENERATION',
    'ATOLL_RECOVERY_MANIFEST_GENERATION',
    'ATOLL_RECOVERY_ARCHIVE_ENTRIES',
    'ATOLL_RECOVERY_RESTORED_TABLE_COUNT',
    'ATOLL_RECOVERY_VERIFICATION_METHOD',
    'ATOLL_RECOVERY_OBJECT_BUCKET',
    'ATOLL_RECOVERY_OBJECT_NAME',
    'ATOLL_RECOVERY_OBJECT_SIZE_BYTES',
    'ATOLL_RECOVERY_ENVIRONMENT',
    'ATOLL_RECOVERY_ENGINE_MAJOR_VERSION',
    'ATOLL_RECOVERY_RESTORE_ENGINE_MAJOR_VERSION',
    'ATOLL_RECOVERY_RESTORE_TARGET_ENVIRONMENT',
    'ATOLL_RECOVERY_SCHEMA_FINGERPRINT',
    'ATOLL_RECOVERY_RESTORE_SCHEMA_FINGERPRINT',
    'ATOLL_RECOVERY_RESTORE_RESULT',
    'ATOLL_RECOVERY_RESTORE_ISOLATED',
  ];
  if (!hasAll(env, required)) {
    return {
      status: 'not_configured',
      detail: 'A current backup and isolated restore attestation has not been configured.',
      action: 'Create a private PostgreSQL logical backup, verify its checksum and object generations, and restore it into an isolated PostgreSQL 18 database.',
    };
  }

  const maxAgeHours = Number(env.ATOLL_RECOVERY_MAX_AGE_HOURS || '24');
  const attestation = {
    version: 1,
    environment: env.ATOLL_RECOVERY_ENVIRONMENT,
    capturedAt: env.ATOLL_RECOVERY_VERIFIED_AT,
    source: {
      bucket: env.ATOLL_RECOVERY_OBJECT_BUCKET,
      objectName: env.ATOLL_RECOVERY_OBJECT_NAME,
      generation: env.ATOLL_RECOVERY_VERIFIED_GENERATION,
      sizeBytes: Number(env.ATOLL_RECOVERY_OBJECT_SIZE_BYTES),
      sha256: env.ATOLL_RECOVERY_VERIFIED_SHA256,
    },
    schema: {
      engine: 'PostgreSQL',
      majorVersion: Number(env.ATOLL_RECOVERY_ENGINE_MAJOR_VERSION),
      fingerprint: env.ATOLL_RECOVERY_SCHEMA_FINGERPRINT,
    },
    restore: {
      status: env.ATOLL_RECOVERY_RESTORE_RESULT,
      verifiedAt: env.ATOLL_RECOVERY_RESTORE_VERIFIED_AT,
      isolated: env.ATOLL_RECOVERY_RESTORE_ISOLATED === 'true',
      targetEnvironment: env.ATOLL_RECOVERY_RESTORE_TARGET_ENVIRONMENT,
      engine: 'PostgreSQL',
      majorVersion: Number(env.ATOLL_RECOVERY_RESTORE_ENGINE_MAJOR_VERSION),
      schemaFingerprint: env.ATOLL_RECOVERY_RESTORE_SCHEMA_FINGERPRINT,
      publicTableCount: Number(env.ATOLL_RECOVERY_RESTORED_TABLE_COUNT),
    },
  };
  const validation = validateRecoveryAttestation(attestation, {
    nowMs,
    maxAgeMs: maxAgeHours * 60 * 60 * 1000,
  });
  const backupHash = (env.ATOLL_RECOVERY_VERIFIED_SHA256 || '').toLowerCase();
  const restoreHash = (env.ATOLL_RECOVERY_RESTORE_VERIFIED_SHA256 || '').toLowerCase();
  const archiveEntries = Number(env.ATOLL_RECOVERY_ARCHIVE_ENTRIES);
  const generationsValid = POSITIVE_INTEGER.test(env.ATOLL_RECOVERY_VERIFIED_GENERATION || '')
    && POSITIVE_INTEGER.test(env.ATOLL_RECOVERY_MANIFEST_GENERATION || '');
  const methodValid = ['authorized-mac-postgres18-restore', 'cloud-build-postgres18-restore', 'cloud-run-job-postgres18-restore']
    .includes(env.ATOLL_RECOVERY_VERIFICATION_METHOD || '');
  const verified = Number.isFinite(maxAgeHours)
    && maxAgeHours > 0
    && maxAgeHours <= 168
    && validation.valid
    && SHA256_HEX.test(backupHash)
    && backupHash === restoreHash
    && generationsValid
    && Number.isInteger(archiveEntries) && archiveEntries > 0
    && methodValid;

  return verified
    ? {
        status: 'passed',
        detail: 'A private PostgreSQL logical archive is generation-pinned, SHA-256 verified and successfully restored into an isolated PostgreSQL 18 database. The restore contained ' + Number(env.ATOLL_RECOVERY_RESTORED_TABLE_COUNT) + ' public tables. Managed Cloud SQL point-in-time recovery is not available on the current Developer edition.',
        action: 'Repeat the logical backup and isolated restore verification within ' + maxAgeHours + ' hours. Managed point-in-time recovery requires a supported Cloud SQL edition.',
      }
    : {
        status: 'blocked',
        detail: 'The production recovery attestation is stale, incomplete, mismatched or invalid.',
        action: 'Refresh the private logical backup, verify both object generations and matching SHA-256 values, then repeat the isolated PostgreSQL 18 restore.',
      };
}

function evaluateFirebaseIdentityIsolation(env: ReadinessEnvironment, nowMs: number): Pick<ReadinessCheck, 'status' | 'detail' | 'action'> {
  const serviceName = env.K_SERVICE;
  if (serviceName !== 'atoll-desk' && serviceName !== 'atoll-desk-staging') {
    return {
      status: 'not_configured',
      detail: 'Firebase identity isolation is evaluated on the production and staging Cloud Run services.',
      action: 'Verify the production and staging Firebase projects and audiences independently.',
    };
  }

  const requiredAudit = [
    'ATOLL_STAGING_FIREBASE_PROJECT_ID',
    'ATOLL_PRODUCTION_FIREBASE_PROJECT_ID',
    'ATOLL_STAGING_SYNTHETIC_AUTH_DISABLED_IN_PROD',
    'ATOLL_STAGING_SYNTHETIC_USERS_ABSENT_FROM_PROD',
    'ATOLL_STAGING_IDENTITY_COUNT',
    'ATOLL_STAGING_IDENTITY_AUDIT_RESULT',
    'ATOLL_STAGING_IDENTITY_AUDIT_AT',
    'ATOLL_STAGING_FIREBASE_IAM_ISOLATION_RESULT',
    'ATOLL_STAGING_FIREBASE_IAM_ISOLATION_AT',
    'ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_RESULT',
    'ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_AT',
    'ATOLL_STAGING_AUTH_ACCEPTANCE_RESULT',
    'ATOLL_STAGING_AUTH_ACCEPTANCE_AT',
    'ATOLL_STAGING_AUTH_ACCEPTANCE_PASSED_COUNT',
    'ATOLL_STAGING_AUTH_ACCEPTANCE_SKIPPED_COUNT',
    'ATOLL_STAGING_AUTH_ACCEPTANCE_SKIPPED_REASON',
    'ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_RESULT',
    'ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_AT',
    'ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_RESULT',
    'ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_AT',
  ];
  if (!hasAll(env, requiredAudit)) {
    return {
      status: 'not_configured',
      detail: 'The cross-project identity audit and staging authorization acceptance evidence are incomplete.',
      action: 'Verify that the staging-only HMAC verifier is absent from production, then rerun the staging authorization acceptance suite.',
    };
  }

  const auditFresh = isFreshTimestamp(env.ATOLL_STAGING_IDENTITY_AUDIT_AT, nowMs, 24 * 60 * 60 * 1000);
  const acceptanceFresh = isFreshTimestamp(env.ATOLL_STAGING_AUTH_ACCEPTANCE_AT, nowMs, 24 * 60 * 60 * 1000);
  const iamAuditFresh =
    isFreshTimestamp(env.ATOLL_STAGING_FIREBASE_IAM_ISOLATION_AT, nowMs, 24 * 60 * 60 * 1000) &&
    isFreshTimestamp(env.ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_AT, nowMs, 24 * 60 * 60 * 1000);
  const commonAuditPassed =
    env.ATOLL_STAGING_FIREBASE_PROJECT_ID === 'dddd-ace72' &&
    env.ATOLL_PRODUCTION_FIREBASE_PROJECT_ID === 'maldives-live-6424' &&
    env.ATOLL_STAGING_SYNTHETIC_AUTH_DISABLED_IN_PROD === 'true' &&
    env.ATOLL_STAGING_SYNTHETIC_USERS_ABSENT_FROM_PROD === 'true' &&
    env.ATOLL_STAGING_IDENTITY_COUNT === '9' &&
    env.ATOLL_STAGING_IDENTITY_AUDIT_RESULT === 'passed' &&
    env.ATOLL_STAGING_FIREBASE_IAM_ISOLATION_RESULT === 'passed' &&
    env.ATOLL_STAGING_SQL_SECRET_IAM_ISOLATION_RESULT === 'passed' &&
    env.ATOLL_STAGING_AUTH_ACCEPTANCE_RESULT === 'passed' &&
    env.ATOLL_STAGING_AUTH_ACCEPTANCE_PASSED_COUNT === '11' &&
    env.ATOLL_STAGING_AUTH_ACCEPTANCE_SKIPPED_COUNT === '0' &&
    env.ATOLL_STAGING_AUTH_ACCEPTANCE_SKIPPED_REASON === 'none' &&
    env.ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_RESULT === 'passed' &&
    env.ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_RESULT === 'passed' &&
    auditFresh &&
    acceptanceFresh &&
    iamAuditFresh &&
    isFreshTimestamp(env.ATOLL_STAGING_REAL_FIREBASE_TOKEN_ACCEPTANCE_AT, nowMs, 24 * 60 * 60 * 1000) &&
    isFreshTimestamp(env.ATOLL_STAGING_REAL_FIREBASE_TOKEN_PROD_REJECTION_AT, nowMs, 24 * 60 * 60 * 1000);

  const firebaseProject = env.FIREBASE_PROJECT_ID?.trim();
  const firebaseAudience = env.FIREBASE_AUDIENCE?.trim();
  const stagingTestEnabled = env.STAGING_TEST_AUTH_ENABLED === 'true';
  const stagingTestSecretPresent = Boolean(env.STAGING_TEST_AUTH_SECRET?.trim());
  const stagingTestAudience = env.STAGING_TEST_AUTH_AUDIENCE?.trim();

  const productionSafe = serviceName === 'atoll-desk'
    && firebaseProject === 'maldives-live-6424'
    && firebaseAudience === 'maldives-live-6424'
    && !stagingTestEnabled
    && !stagingTestSecretPresent;
  const stagingSafe = serviceName === 'atoll-desk-staging'
    && firebaseProject === 'dddd-ace72'
    && firebaseAudience === 'dddd-ace72'
    && stagingTestEnabled
    && stagingTestSecretPresent
    && stagingTestAudience === 'atoll-desk-staging';

  if (commonAuditPassed && (productionSafe || stagingSafe)) {
    return {
      status: 'passed',
      detail: productionSafe
        ? 'Production Firebase Auth is pinned to maldives-live-6424. Nine synthetic staging identities are absent from production, Firebase Auth and SQL-secret IAM grants are scoped to their respective runtime service accounts, the staging-only verifier is disabled in production, and real staging Firebase tokens are accepted only by staging and rejected by production. All 11 role/tenant authorization checks passed, including the controlled synthetic finance-write fixture.'
        : 'Staging Firebase Auth is pinned to dddd-ace72. Nine synthetic staging identities are absent from production, Firebase Auth and SQL-secret IAM grants are scoped to their respective runtime service accounts, the staging-only verifier is enabled only on this staging service, and real Firebase token verification is isolated from production. All 11 role/tenant authorization checks passed, including the controlled synthetic finance-write fixture.',
      action: 'Keep the Firebase project IDs and audiences distinct; verify real staging Firebase tokens are rejected by production, and rerun the identity audit and staging authorization suite for each release.',
    };
  }

  return {
    status: 'blocked',
    detail: 'Firebase project/audience configuration, staging-only token verifier boundaries, or recent identity acceptance evidence does not satisfy the isolation policy.',
    action: 'Keep production on maldives-live-6424 with staging test authentication disabled; keep staging on dddd-ace72, verify real Firebase token acceptance/rejection, and rerun the 11-check authorization suite.',
  };
}

/** Pure, secret-safe readiness evaluation. Never returns environment values. */
export function buildReadinessChecks(input: {
  tables: Set<string>;
  env: ReadinessEnvironment;
  databaseOk: boolean;
  nowMs?: number;
}): ReadinessCheck[] {
  const nowMs = input.nowMs ?? Date.now();
  const productionRecovery = evaluateProductionRecovery(input.env, nowMs);
  const identityIsolation = evaluateFirebaseIdentityIsolation(input.env, nowMs);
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
      id: 'production-recovery',
      category: 'security',
      title: 'Verified production recovery point and restore',
      ...productionRecovery,
    },
    {
      id: 'firebase-identity-isolation',
      category: 'security',
      title: 'Firebase identity isolation',
      ...identityIsolation,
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
