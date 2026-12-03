import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getCloudSqlRuntimeProfile, pool, withTransientDbRetry } from '../db/index.ts';
import { verifyRecoveryDumpIntegrity } from './recoveryIntegrity.ts';

const execFileAsync = promisify(execFile);

type GcsObject = {
  name?: string;
  generation?: string;
  size?: string;
  md5Hash?: string;
};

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
  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(
      `Recovery export object upload failed (${response.status}): ${responseText.slice(0, 500)}`,
    );
  }
  return JSON.parse(responseText) as GcsObject;
}

async function downloadObject(
  bucket: string,
  objectName: string,
  accessToken: string,
): Promise<Buffer> {
  const url = new URL(
    `https://storage.googleapis.com/download/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectName)}`,
  );
  url.searchParams.set('alt', 'media');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const responseText = await response.text();
    throw new Error(
      `Recovery export object read-back failed (${response.status}): ${responseText.slice(0, 500)}`,
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * One-shot production recovery export. It is deliberately inert unless the
 * exact production Cloud Run service and an explicit revision-level flag match.
 * The resulting custom-format pg_dump is stored in the private recovery bucket.
 */
export async function runProductionRecoveryExportOnStart(): Promise<void> {
  if (
    process.env.K_SERVICE !== 'atoll-desk' ||
    process.env.ATOLL_RECOVERY_EXPORT_ON_START !== 'true'
  ) {
    return;
  }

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

  const profile = getCloudSqlRuntimeProfile();
  const metadata = await withTransientDbRetry(async () => {
    const result = await pool.query<{
      database_name: string;
      server_version: string;
      database_size_bytes: string;
      public_table_count: string;
    }>(
      `SELECT
         current_database() AS database_name,
         version() AS server_version,
         pg_database_size(current_database())::text AS database_size_bytes,
         (SELECT count(*)::text
            FROM information_schema.tables
           WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS public_table_count`,
    );
    return result.rows[0];
  }, { label: 'production_recovery_export_metadata', maxAttempts: 4 });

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
      database: metadata.database_name,
      bucket,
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

    const sha256 = createHash('sha256').update(dump).digest('hex');
    const createdAt = new Date().toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const objectName = `atoll-desk/production/${stamp}/database.dump`;
    const manifestName = `${objectName}.manifest.json`;
    const accessToken = await getRuntimeAccessToken();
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
        bucket,
        objectName,
        manifestName,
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
  } finally {
    await unlink(dumpPath).catch(() => undefined);
  }
}
