import { execFile } from 'node:child_process';
import { createHash, randomUUID, verify as verifySignature } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getCloudSqlRuntimeProfile, pool, withTransientDbRetry } from '../db/index.ts';
import { fingerprintRecoverySchema, validateRecoveryAttestation, validateRecoveryBucketPolicy, verifyRecoveryDumpIntegrity } from './recoveryIntegrity.ts';

const execFileAsync = promisify(execFile);

type GcsObject = {
  name?: string;
  generation?: string;
  size?: string;
  md5Hash?: string;
};

async function getRuntimeServiceAccountEmail(): Promise<string> {
  const response = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email',
    { headers: { 'Metadata-Flavor': 'Google' } },
  );
  if (!response.ok) throw new Error('Recovery runtime service identity could not be verified.');
  return (await response.text()).trim();
}

async function signRecoveryAttestation(
  attestationBytes: Buffer,
  accessToken: string,
  serviceAccountEmail: string,
): Promise<{ keyId: string; signature: string; signedAt: string }> {
  const signUrl = new URL(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccountEmail)}:signBlob`,
  );
  const signResponse = await fetch(signUrl, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload: attestationBytes.toString('base64') }),
  });
  if (!signResponse.ok) {
    console.error('[RECOVERY_SIGN_BLOB_FAILED] ' + JSON.stringify({ httpStatus: signResponse.status }));
    throw new Error('Recovery attestation signing failed.');
  }
  const signed = await signResponse.json() as { keyId?: string; signedBlob?: string };
  if (!signed.keyId || !signed.signedBlob) {
    console.error('[RECOVERY_SIGN_BLOB_INCOMPLETE]');
    throw new Error('Recovery attestation signing returned incomplete metadata.');
  }

  const certificateUrl = new URL(
    `https://www.googleapis.com/service_accounts/v1/metadata/x509/${encodeURIComponent(serviceAccountEmail)}`,
  );
  const certificateResponse = await fetch(certificateUrl);
  if (!certificateResponse.ok) {
    console.error('[RECOVERY_SIGN_CERTIFICATE_FAILED] ' + JSON.stringify({ httpStatus: certificateResponse.status }));
    throw new Error('Recovery attestation signing certificate could not be verified.');
  }
  const certificates = await certificateResponse.json() as Record<string, string>;
  const certificate = certificates[signed.keyId];
  if (!certificate || !verifySignature('RSA-SHA256', attestationBytes, certificate, Buffer.from(signed.signedBlob, 'base64'))) {
    console.error('[RECOVERY_SIGN_SIGNATURE_INVALID] ' + JSON.stringify({ certificateFound: Boolean(certificate), keyId: signed.keyId }));
    throw new Error('Recovery attestation signature did not verify against the Google service-account certificate.');
  }
  return { keyId: signed.keyId, signature: signed.signedBlob, signedAt: new Date().toISOString() };
}

async function getRuntimeAccessToken(): Promise<string> {
  const response = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' } },
  );
  if (!response.ok) {
    throw new Error(`Recovery export could not obtain runtime identity (${response.status}).`);
  }
  const payload = (await response.json()) as { access_token?: string };
  if (!payload.access_token) {
    throw new Error('Recovery export runtime identity returned no access token.');
  }
  return payload.access_token;
}

async function uploadObject(
  bucket: string,
  objectName: string,
  content: Buffer,
  contentType: string,
  accessToken: string,
): Promise<GcsObject> {
  const url = new URL(
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`,
  );
  url.searchParams.set('uploadType', 'media');
  url.searchParams.set('name', objectName);
  url.searchParams.set('ifGenerationMatch', '0');

  const body = new Uint8Array(content.byteLength);
  body.set(content);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': contentType,
    },
    body,
  });
  if (!response.ok) {
    throw new Error(`Recovery export object upload failed (${response.status}).`);
  }
  return await response.json() as GcsObject;
}

async function downloadObject(
  bucket: string,
  objectName: string,
  accessToken: string,
  generation?: string,
): Promise<Buffer> {
  const url = new URL(
    `https://storage.googleapis.com/download/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}`,
  );
  url.searchParams.set('alt', 'media');
  if (generation) url.searchParams.set('ifGenerationMatch', generation);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`Recovery export object read-back failed (${response.status}).`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function verifyPrivateRecoveryBucket(bucket: string, accessToken: string): Promise<void> {
  const headers = { Authorization: 'Bearer ' + accessToken };
  const bucketUrl = new URL('https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket));
  bucketUrl.searchParams.set('fields', 'name,iamConfiguration,lifecycle,retentionPolicy,softDeletePolicy');
  const bucketResponse = await fetch(bucketUrl, { headers });
  if (!bucketResponse.ok) {
    throw new Error('Recovery bucket security metadata could not be verified (' + bucketResponse.status + ').');
  }
  const metadata = await bucketResponse.json() as {
    iamConfiguration?: { publicAccessPrevention?: string; uniformBucketLevelAccess?: { enabled?: boolean } };
    lifecycle?: { rule?: Array<{ action?: { type?: string }; condition?: { age?: number; matchesPrefix?: string[] } }> };
    retentionPolicy?: { retentionPeriod?: string };
    softDeletePolicy?: { retentionDurationSeconds?: string };
  };

  const iamUrl = new URL('https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket) + '/iam');
  iamUrl.searchParams.set('optionsRequestedPolicyVersion', '3');
  const iamResponse = await fetch(iamUrl, { method: 'GET', headers });
  if (!iamResponse.ok) {
    throw new Error('Recovery bucket IAM policy could not be verified (' + iamResponse.status + ').');
  }
  const policy = await iamResponse.json() as { bindings?: Array<{ role?: string; members?: string[]; condition?: { expression?: string; title?: string } }> };

  const profile = getCloudSqlRuntimeProfile();
  const projectIamUrl = new URL('https://cloudresourcemanager.googleapis.com/v1/projects/' + encodeURIComponent(profile.projectId) + ':getIamPolicy');
  const projectIamResponse = await fetch(projectIamUrl, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }),
  });
  if (!projectIamResponse.ok) {
    throw new Error('Recovery project IAM policy could not be verified (' + projectIamResponse.status + ').');
  }
  const projectPolicy = await projectIamResponse.json() as { bindings?: Array<{ role?: string; members?: string[]; condition?: { expression?: string; title?: string } }> };
  const auditRoleId = 'atollRecoveryBucketAuditor';
  const auditRoleName = 'projects/' + profile.projectId + '/roles/' + auditRoleId;
  // Role definition is provisioned and independently verified during IAM setup.
  // The runtime identity intentionally has no iam.roles.get permission; here we
  // verify only that the exact read-only role is bound in the project policy.


  const runtimeServiceAccount = await getRuntimeServiceAccountEmail();
  const maxRetentionDays = Number(process.env.ATOLL_RECOVERY_MAX_RETENTION_DAYS || '30');
  const lifecycleRules = (metadata.lifecycle?.rule || []).map((rule) => ({
    actionType: rule.action?.type,
    ageDays: rule.condition?.age,
    prefixes: rule.condition?.matchesPrefix,
  }));
  const validation = validateRecoveryBucketPolicy({
    runtimeServiceAccount,
    publicAccessPrevention: metadata.iamConfiguration?.publicAccessPrevention,
    uniformBucketLevelAccessEnabled: metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled,
    maxRetentionDays,
    softDeleteRetentionDays: Number(metadata.softDeletePolicy?.retentionDurationSeconds || '0') / (24 * 60 * 60),
    retentionPolicyDays: Number(metadata.retentionPolicy?.retentionPeriod || '0') / (24 * 60 * 60),
    lifecycleRules,
    iamBindings: policy.bindings || [],
    projectIamBindings: projectPolicy.bindings || [],
    requiredProjectAuditRole: auditRoleName,
    requiredProjectTransferRole: 'projects/' + profile.projectId + '/roles/atollRecoveryBucketObjectTransfer',
    requiredProjectTransferCondition: 'resource.type == "storage.googleapis.com/Object" && resource.name.startsWith("projects/_/buckets/' + bucket + '/objects/atoll-desk/production/")',
  });
  if (!validation.valid) {
    console.error('[RECOVERY_BUCKET_POLICY_REJECTED] ' + JSON.stringify({
      reason: validation.reason || 'unknown',
      publicAccessPrevention: metadata.iamConfiguration?.publicAccessPrevention || 'missing',
      uniformBucketLevelAccessEnabled: metadata.iamConfiguration?.uniformBucketLevelAccess?.enabled === true,
      lifecycleRuleCount: lifecycleRules.length,
      bucketHasPublicGrant: (policy.bindings || []).some((binding) => (binding.members || []).some((member) => member === 'allUsers' || member === 'allAuthenticatedUsers')),
      runnerBucketRoleCount: (policy.bindings || []).filter((binding) => (binding.members || []).includes('serviceAccount:' + runtimeServiceAccount)).length,
      runnerProjectRoles: (projectPolicy.bindings || []).filter((binding) => (binding.members || []).includes('serviceAccount:' + runtimeServiceAccount)).map((binding) => ({ role: binding.role, conditionTitle: binding.condition?.title || null })),
    }));
    throw new Error('Recovery bucket does not satisfy private access, least-privilege IAM and bounded-retention policy.');
  }
}

async function readRecoverySchemaSnapshot(): Promise<unknown> {
  const result = await pool.query<{ schema_snapshot: unknown }>(`
    SELECT jsonb_build_object(
      'columns', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(
          table_schema, table_name, column_name, ordinal_position, data_type,
          udt_name, is_nullable, column_default, is_identity, identity_generation,
          is_generated, generation_expression
        ) ORDER BY table_schema, table_name, ordinal_position)
        FROM information_schema.columns
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'constraints', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(
          n.nspname, c.relname, con.conname, con.contype,
          pg_get_constraintdef(con.oid, true), con.convalidated,
          con.condeferrable, con.condeferred
        ) ORDER BY n.nspname, c.relname, con.conname)
        FROM pg_constraint con
        JOIN pg_class c ON c.oid = con.conrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'indexes', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(schemaname, tablename, indexname, indexdef)
          ORDER BY schemaname, tablename, indexname)
        FROM pg_indexes
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'sequences', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(
          sequence_schema, sequence_name, data_type, start_value,
          minimum_value, maximum_value, increment, cycle_option
        ) ORDER BY sequence_schema, sequence_name)
        FROM information_schema.sequences
        WHERE sequence_schema NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'views', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(schemaname, viewname, definition)
          ORDER BY schemaname, viewname)
        FROM pg_views
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'materializedViews', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(schemaname, matviewname, definition)
          ORDER BY schemaname, matviewname)
        FROM pg_matviews
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'triggers', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(n.nspname, c.relname, t.tgname, pg_get_triggerdef(t.oid, true))
          ORDER BY n.nspname, c.relname, t.tgname)
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE t.tgisinternal = false
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      ), '[]'::jsonb),
      'functions', COALESCE((
        SELECT jsonb_agg(jsonb_build_array(
          n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), pg_get_functiondef(p.oid)
        ) ORDER BY n.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND p.prokind IN ('f', 'p')
      ), '[]'::jsonb)
    ) AS schema_snapshot
  `);
  return result.rows[0]?.schema_snapshot ?? {};
}

async function readRecoverySchemaFingerprint(): Promise<string> {
  return fingerprintRecoverySchema(await readRecoverySchemaSnapshot());
}

/**
 * One-shot production recovery export. It is deliberately inert unless the
 * exact production service or dedicated recovery job and an explicit execution flag match.
 * The resulting custom-format pg_dump is stored in the private recovery bucket.
 */
export function shouldRunProductionRecoveryExport(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ATOLL_RECOVERY_EXPORT_ON_START === 'true' && (
    env.K_SERVICE === 'atoll-desk' || env.CLOUD_RUN_JOB === 'atoll-desk-recovery-export'
  );
}

export async function runProductionRecoveryExportOnStart(): Promise<void> {
  if (!shouldRunProductionRecoveryExport()) return;

  const bucket = String(process.env.ATOLL_RECOVERY_EXPORT_BUCKET || '')
    .replace(/^gs:\/\//, '')
    .trim();
  const host = String(process.env.SQL_HOST || process.env.PGHOST || '').trim();
  const user = String(process.env.SQL_USER || process.env.PGUSER || '').trim();
  const database = String(process.env.SQL_DB_NAME || process.env.PGDATABASE || '').trim();
  const password = process.env.SQL_PASSWORD || process.env.PGPASSWORD || '';
  const port = String(process.env.SQL_PORT || '5432');

  if (!bucket || !host || !user || !database || !password) {
    throw new Error('Recovery export configuration is incomplete; no database data was exported.');
  }

  const accessToken = await getRuntimeAccessToken();
  await verifyPrivateRecoveryBucket(bucket, accessToken);

  const profile = getCloudSqlRuntimeProfile();
  const metadata = await withTransientDbRetry(async () => {
    const result = await pool.query<{
      database_name: string;
      server_version: string;
      server_version_num: string;
      database_size_bytes: string;
      public_table_count: string;
    }>(
      `SELECT
         current_database() AS database_name,
         version() AS server_version,
         current_setting('server_version_num') AS server_version_num,
         pg_database_size(current_database())::text AS database_size_bytes,
         (SELECT count(*)::text
            FROM information_schema.tables
           WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS public_table_count`,
    );
    return result.rows[0];
  }, { label: 'production_recovery_export_metadata', maxAttempts: 4 });
  const sourceMajorVersion = Math.floor(Number(metadata.server_version_num) / 10_000);
  if (sourceMajorVersion !== 18) {
    throw new Error('Recovery export source engine is not PostgreSQL 18.');
  }
  const sourceSchemaFingerprint = await withTransientDbRetry(
    readRecoverySchemaFingerprint,
    { label: 'production_recovery_export_schema_fingerprint', maxAttempts: 4 },
  );

  const dumpPath = path.join(tmpdir(), `atoll-desk-recovery-${randomUUID()}.dump`);
  const socketOrProxy = host.startsWith('/') || host === '127.0.0.1' || host === 'localhost';
  const pgEnv = {
    ...process.env,
    PGPASSWORD: password,
    PGCONNECT_TIMEOUT: '60',
    PGSSLMODE: socketOrProxy ? 'disable' : (process.env.PGSSLMODE || 'require'),
  };

  console.log(
    `[RECOVERY_EXPORT_STARTED] ${JSON.stringify({
      projectId: profile.projectId,
      region: profile.region,
      instance: profile.instanceName,
      revision: process.env.K_REVISION || null,
    })}`,
  );

  try {
    await execFileAsync(
      'pg_dump',
      [
        '--format=custom',
        '--compress=9',
        '--no-owner',
        '--no-acl',
        '--no-password',
        '--host',
        host,
        '--port',
        port,
        '--username',
        user,
        '--dbname',
        database,
        '--file',
        dumpPath,
      ],
      { env: pgEnv, timeout: 240_000, maxBuffer: 4 * 1024 * 1024 },
    );

    const dump = await readFile(dumpPath);
    if (dump.length < 100) {
      throw new Error('pg_dump produced an unexpectedly small archive.');
    }

    const restoreList = await execFileAsync('pg_restore', ['--list', dumpPath], {
      env: pgEnv,
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const archiveEntries = String(restoreList.stdout)
      .split('\n')
      .filter((line) => line.trim() && !line.trimStart().startsWith(';')).length;
    if (archiveEntries < 1) {
      throw new Error('pg_restore could not enumerate the recovery archive.');
    }

    const finalSchemaFingerprint = await withTransientDbRetry(
      readRecoverySchemaFingerprint,
      { label: 'production_recovery_export_schema_recheck', maxAttempts: 4 },
    );
    if (finalSchemaFingerprint !== sourceSchemaFingerprint) {
      throw new Error('Production schema changed during recovery capture; export was not published.');
    }

    const sha256 = createHash('sha256').update(dump).digest('hex');
    const createdAt = new Date().toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const objectName = `atoll-desk/production/${stamp}/database.dump`;
    const manifestName = `${objectName}.manifest.json`;
    const uploadedDump = await uploadObject(
      bucket,
      objectName,
      dump,
      'application/octet-stream',
      accessToken,
    );
    if (!uploadedDump.generation) {
      throw new Error('Recovery dump upload returned no object generation.');
    }
    if (uploadedDump.size && Number(uploadedDump.size) !== dump.length) {
      throw new Error('Recovery dump upload size does not match the source archive.');
    }
    const dumpReadBack = await downloadObject(bucket, objectName, accessToken);
    const dumpVerification = verifyRecoveryDumpIntegrity(dump, dumpReadBack);

    const manifest = {
      format: 'postgresql-pg_dump-custom',
      createdAt,
      projectId: profile.projectId,
      region: profile.region,
      instance: profile.instanceName,
      instanceConnectionName: profile.instanceConnectionName,
      transport: profile.transport,
      database: metadata.database_name,
      serverVersion: metadata.server_version,
      databaseSizeBytes: Number(metadata.database_size_bytes),
      publicTableCount: Number(metadata.public_table_count),
      archiveEntries,
      schema: {
        engine: 'PostgreSQL',
        majorVersion: 18,
        fingerprint: sourceSchemaFingerprint,
      },
      sourceRevision: process.env.K_REVISION || null,
      dump: {
        bucket,
        objectName,
        bytes: dump.length,
        sha256,
        generation: uploadedDump.generation || null,
        md5Hash: uploadedDump.md5Hash || null,
      },
    };
    const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
    const uploadedManifest = await uploadObject(
      bucket,
      manifestName,
      manifestBytes,
      'application/json',
      accessToken,
    );
    if (!uploadedManifest.generation) {
      throw new Error('Recovery manifest upload returned no object generation.');
    }
    const manifestReadBack = await downloadObject(bucket, manifestName, accessToken);
    const manifestVerification = verifyRecoveryDumpIntegrity(manifestBytes, manifestReadBack);

    console.log(
      `[RECOVERY_EXPORT_SUCCESS] ${JSON.stringify({
        objectVerified: true,
        manifestVerified: true,
        dumpObjectName: objectName,
        manifestObjectName: manifestName,
        bytes: dump.length,
        sha256,
        dumpGeneration: uploadedDump.generation,
        dumpVerification,
        manifestGeneration: uploadedManifest.generation,
        manifestVerification,
        archiveEntries,
        databaseSizeBytes: manifest.databaseSizeBytes,
        publicTableCount: manifest.publicTableCount,
        revision: manifest.sourceRevision,
      })}`,
    );
  } catch (error) {
    const failureCode = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || 'provider-error').slice(0, 40)
      : 'recovery-export-error';
    console.error('[RECOVERY_EXPORT_FAILED] ' + JSON.stringify({ failureCode }));
    throw new Error('Production recovery export failed; sensitive provider output was suppressed.');
  } finally {
    await unlink(dumpPath).catch(() => undefined);
  }
}


export async function runProductionRecoveryRestoreVerification(): Promise<void> {
  if (
    process.env.CLOUD_RUN_JOB !== 'atoll-desk-recovery-restore-verify' ||
    process.env.ATOLL_RECOVERY_RESTORE_VERIFY !== 'true'
  ) return;

  const bucket = String(process.env.ATOLL_RECOVERY_EXPORT_BUCKET || '').replace(/^gs:\/\//, '').trim();
  const manifestName = String(process.env.ATOLL_RECOVERY_MANIFEST_OBJECT || '').trim();
  if (!bucket || !manifestName.startsWith('atoll-desk/production/') || !manifestName.endsWith('.manifest.json')) {
    throw new Error('Recovery restore verification configuration is incomplete.');
  }

  const accessToken = await getRuntimeAccessToken();
  await verifyPrivateRecoveryBucket(bucket, accessToken);
  const manifestBytes = await downloadObject(bucket, manifestName, accessToken);
  let manifest: {
    createdAt?: string;
    publicTableCount?: number;
    schema?: { engine?: string; majorVersion?: number; fingerprint?: string };
    dump?: { bucket?: string; objectName?: string; bytes?: number; sha256?: string; generation?: string };
  };
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8')) as typeof manifest;
  } catch {
    throw new Error('Recovery manifest is not valid JSON.');
  }

  const dump = manifest.dump;
  if (
    dump?.bucket !== bucket ||
    !dump.objectName?.startsWith('atoll-desk/production/') ||
    !dump.generation ||
    !Number.isSafeInteger(dump.bytes) ||
    Number(dump.bytes) <= 0 ||
    !/^[a-f0-9]{64}$/i.test(dump.sha256 || '') ||
    manifest.schema?.engine !== 'PostgreSQL' ||
    manifest.schema.majorVersion !== 18 ||
    !/^[a-f0-9]{64}$/i.test(manifest.schema.fingerprint || '') ||
    !Number.isInteger(manifest.publicTableCount) ||
    Number(manifest.publicTableCount) <= 0
  ) {
    throw new Error('Recovery manifest lacks complete PostgreSQL 18 source evidence.');
  }

  const dumpBytes = await downloadObject(bucket, dump.objectName, accessToken, dump.generation);
  const dumpSha256 = createHash('sha256').update(dumpBytes).digest('hex');
  if (dumpBytes.length !== dump.bytes || dumpSha256 !== dump.sha256) {
    throw new Error('Recovery dump failed manifest size or SHA-256 verification.');
  }

  const dumpPath = path.join(tmpdir(), `atoll-desk-recovery-restore-${randomUUID()}.dump`);
  try {
    await writeFile(dumpPath, dumpBytes, { mode: 0o600, flag: 'wx' });
    const pgEnv = {
      ...process.env,
      PGPASSWORD: process.env.SQL_PASSWORD || process.env.PGPASSWORD || '',
      PGCONNECT_TIMEOUT: '30',
      PGSSLMODE: 'disable',
    };
    const trustedEphemeralTarget =
      process.env.CLOUD_RUN_JOB === 'atoll-desk-recovery-restore-verify' &&
      ['127.0.0.1', 'localhost'].includes(String(process.env.SQL_HOST || '').trim());
    if (!pgEnv.PGPASSWORD && !trustedEphemeralTarget) {
      throw new Error('Isolated PostgreSQL restore authentication is not configured.');
    }

    await execFileAsync('pg_restore', [
      '--no-owner', '--no-acl', '--exit-on-error', '--single-transaction',
      '--host', '127.0.0.1', '--port', String(process.env.SQL_PORT || '5432'),
      '--username', String(process.env.SQL_USER || 'postgres'),
      '--dbname', String(process.env.SQL_DB_NAME || 'atoll_recovery_verify'),
      dumpPath,
    ], { env: pgEnv, timeout: 600_000, maxBuffer: 16 * 1024 * 1024 });

    const restored = await withTransientDbRetry(async () => {
      const result = await pool.query<{ server_version_num: string; public_table_count: string }>(`
        SELECT current_setting('server_version_num') AS server_version_num,
          (SELECT count(*)::text FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS public_table_count
      `);
      return result.rows[0];
    }, { label: 'isolated_recovery_restore_metadata', maxAttempts: 5 });
    const restoredMajorVersion = Math.floor(Number(restored.server_version_num) / 10_000);
    if (restoredMajorVersion !== 18) {
      throw new Error('Isolated restore target is not PostgreSQL 18.');
    }

    const restoredSchemaFingerprint = await withTransientDbRetry(
      readRecoverySchemaFingerprint,
      { label: 'isolated_recovery_restore_schema_fingerprint', maxAttempts: 5 },
    );
    if (
      restoredSchemaFingerprint !== manifest.schema.fingerprint ||
      Number(restored.public_table_count) !== Number(manifest.publicTableCount)
    ) {
      throw new Error('Isolated restore schema fingerprint or public-table count does not match the source manifest.');
    }

    const verifiedAt = new Date().toISOString();
    const attestation = {
      version: 1,
      environment: 'production',
      capturedAt: manifest.createdAt,
      source: {
        bucket,
        objectName: dump.objectName,
        generation: dump.generation,
        sizeBytes: dump.bytes,
        sha256: dump.sha256,
      },
      schema: {
        engine: 'PostgreSQL',
        majorVersion: 18,
        fingerprint: manifest.schema.fingerprint,
      },
      restore: {
        status: 'succeeded',
        verifiedAt,
        isolated: true,
        targetEnvironment: 'isolated',
        engine: 'PostgreSQL',
        majorVersion: 18,
        schemaFingerprint: restoredSchemaFingerprint,
        publicTableCount: Number(restored.public_table_count),
      },
    };
    const attestationValidation = validateRecoveryAttestation(attestation);
    if (!attestationValidation.valid) {
      throw new Error('Generated recovery attestation failed its own contract validation.');
    }
    const stamp = verifiedAt.replace(/[:.]/g, '-');
    const attestationName = dump.objectName.replace(/\/database\.dump$/, `/recovery-attestation-${stamp}.json`);
    const reportName = dump.objectName.replace(/\/database\.dump$/, `/restore-report-${stamp}.md`);
    const attestationBytes = Buffer.from(`${JSON.stringify(attestation, null, 2)}\n`);
    const signerServiceAccount = await getRuntimeServiceAccountEmail();
    const signature = await signRecoveryAttestation(attestationBytes, accessToken, signerServiceAccount);
    const signatureName = `${attestationName}.sig.json`;
    const signatureBytes = Buffer.from(`${JSON.stringify({
      version: 1,
      algorithm: 'RSASSA-PKCS1-v1_5-SHA256',
      signerServiceAccount,
      keyId: signature.keyId,
      signedAt: signature.signedAt,
      payloadSha256: createHash('sha256').update(attestationBytes).digest('hex'),
      signature: signature.signature,
    }, null, 2)}\n`);
    const uploadedAttestation = await uploadObject(
      bucket, attestationName, attestationBytes, 'application/json', accessToken,
    );
    const uploadedSignature = await uploadObject(
      bucket, signatureName, signatureBytes, 'application/json', accessToken,
    );
    if (!uploadedSignature.generation) throw new Error('Recovery signature upload returned no object generation.');
    if (!uploadedAttestation.generation) {
      throw new Error('Recovery attestation upload returned no object generation.');
    }
    const attestationReadBack = await downloadObject(bucket, attestationName, accessToken, uploadedAttestation.generation);
    const attestationVerification = verifyRecoveryDumpIntegrity(attestationBytes, attestationReadBack);
    const signatureReadBack = await downloadObject(bucket, signatureName, accessToken, uploadedSignature.generation);
    const signatureVerification = verifyRecoveryDumpIntegrity(signatureBytes, signatureReadBack);
    const report = [
      '# Atoll Desk production recovery restore report',
      '',
      `- Result: PASS`,
      `- Export captured: ${manifest.createdAt}`,
      `- Source engine: PostgreSQL 18`,
      `- Isolated restore engine: PostgreSQL ${restoredMajorVersion}`,
      `- Source dump size: ${dump.bytes} bytes`,
      `- Source dump SHA-256: ${dump.sha256}`,
      `- Source dump generation: ${dump.generation}`,
      `- Public tables restored: ${Number(restored.public_table_count)}`,
      `- Schema fingerprint matched: yes`,
      `- Restore verified: ${verifiedAt}`,
      `- Attestation read-back verified: yes`,
      `- Detached service-identity signature: verified`,
      `- Signing identity: ${signerServiceAccount}`,
      `- Signing key ID: ${signature.keyId}`,
      `- Signature object read-back verified: yes`,
      `- Restore target: ephemeral PostgreSQL sidecar in a single-task Cloud Run Job; no production write path`,
      '',
    ].join('\n');
    const reportBytes = Buffer.from(report);
    const uploadedReport = await uploadObject(
      bucket, reportName, reportBytes, 'text/markdown; charset=utf-8', accessToken,
    );
    if (!uploadedReport.generation) {
      throw new Error('Recovery restore report upload returned no object generation.');
    }
    const reportReadBack = await downloadObject(bucket, reportName, accessToken, uploadedReport.generation);
    const reportVerification = verifyRecoveryDumpIntegrity(reportBytes, reportReadBack);
    console.log('[RECOVERY_RESTORE_SUCCESS] ' + JSON.stringify({
      restored: true,
      attestationVerified: true,
      attestationBytes: attestationVerification.bytes,
      attestationGeneration: uploadedAttestation.generation,
      reportVerified: true,
      reportBytes: reportVerification.bytes,
      reportGeneration: uploadedReport.generation,
      signatureVerified: true,
      signatureGeneration: uploadedSignature.generation,
      signatureReadBackBytes: signatureVerification.bytes,
      signingKeyId: signature.keyId,
      attestationObjectName: attestationName,
      signatureObjectName: signatureName,
      reportObjectName: reportName,
      publicTableCount: Number(restored.public_table_count),
      postgresMajorVersion: restoredMajorVersion,
    }));
  } catch (error) {
    const failureCode = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || 'provider-error').slice(0, 40)
      : 'recovery-restore-error';
    console.error('[RECOVERY_RESTORE_FAILED] ' + JSON.stringify({ failureCode }));
    throw new Error('Isolated production recovery restore verification failed; sensitive provider output was suppressed.');
  } finally {
    await unlink(dumpPath).catch(() => undefined);
  }
}
