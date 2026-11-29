import fs from 'fs';
import type { ConnectionOptions as TlsConnectionOptions } from 'tls';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg';
import * as schema from '../db/schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const DEFAULT_PROJECT_ID = 'integral-vim-515612-s9';
const DEFAULT_REGION = 'asia-southeast1';
const GCP_PROJECT_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const GCP_REGION_PATTERN = /^[a-z]+-[a-z]+\d+$/;
const GCP_INSTANCE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,97}$/;

function parseCloudSqlSocketTuple(): {
  projectId?: string;
  region?: string;
  instance?: string;
} {
  const candidates = [
    (process.env.INSTANCE_CONNECTION_NAME || '').trim(),
    (process.env.SQL_HOST || '').trim(),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const base = candidate.includes('/') ? candidate.split('/').pop() || '' : candidate;
    const parts = base.split(':');
    if (parts.length === 3 && GCP_PROJECT_PATTERN.test(parts[0]) && GCP_REGION_PATTERN.test(parts[1]) && GCP_INSTANCE_PATTERN.test(parts[2])) {
      return { projectId: parts[0], region: parts[1], instance: parts[2] };
    }
  }
  return {};
}

const socketTuple = parseCloudSqlSocketTuple();

const rawProjectId = (process.env.CLOUD_SQL_PROJECT_ID || process.env.GCP_PROJECT_ID || '').trim();
export const CLOUD_SQL_PROJECT_ID = GCP_PROJECT_PATTERN.test(rawProjectId)
  ? rawProjectId
  : socketTuple.projectId || DEFAULT_PROJECT_ID;

const rawRegion = (process.env.CLOUD_SQL_REGION || '').trim();
export const CLOUD_SQL_REGION = GCP_REGION_PATTERN.test(rawRegion)
  ? rawRegion
  : socketTuple.region || DEFAULT_REGION;

const rawInstance = (process.env.CLOUD_SQL_INSTANCE || '').trim();
export const CLOUD_SQL_INSTANCE = GCP_INSTANCE_PATTERN.test(rawInstance)
  ? rawInstance
  : socketTuple.instance || '';

export type RuntimeEnvironment = 'cloud_run' | 'production' | 'development';
export type ConnectionTransport = 'unix_socket' | 'loopback_proxy' | 'remote_tcp';
export type SslPolicyMode =
  | 'proxy-tls-unix-socket'
  | 'proxy-tls-loopback'
  | 'tls-verify-full'
  | 'tls-verify-ca'
  | 'tls-require-unverified'
  | 'disabled-local-dev';

export interface CloudSqlRuntimeProfile {
  projectId: string;
  region: string;
  instanceName: string;
  instanceConnectionName: string;
  environment: RuntimeEnvironment;
  transport: ConnectionTransport;
  sslEnforced: boolean;
  sslMode: SslPolicyMode;
  poolMax: number;
}

export interface DbRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  label?: string;
}

export interface CloudSqlHealthStatus {
  ok: boolean;
  storageBackend: 'postgresql' | 'in_memory';
  persistenceRequired: boolean;
  projectId: string;
  region: string;
  instanceName: string;
  environment: RuntimeEnvironment;
  transport: ConnectionTransport;
  sslEnforced: boolean;
  sslMode: SslPolicyMode;
  latencyMs: number;
  pool: {
    totalCount: number;
    idleCount: number;
    waitingCount: number;
  };
}

export const CLOUD_SQL_CONFIG = {
  projectId: CLOUD_SQL_PROJECT_ID,
  region: CLOUD_SQL_REGION,
  instanceName: CLOUD_SQL_INSTANCE,
  instanceConnectionName: CLOUD_SQL_INSTANCE
    ? `${CLOUD_SQL_PROJECT_ID}:${CLOUD_SQL_REGION}:${CLOUD_SQL_INSTANCE}`
    : `${CLOUD_SQL_PROJECT_ID}:${CLOUD_SQL_REGION}`,
} as const;

const TRANSIENT_PG_CODES = new Set([
  '57P01', // admin_shutdown (scale-to-zero recycle)
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (instance waking up)
  '53300', // too_many_connections
  '53400', // configuration_limit_exceeded
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
  '08007', // transaction_resolution_unknown
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
]);

const TRANSIENT_MESSAGE_FRAGMENTS = [
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'Client has encountered a connection error',
  'server closed the connection unexpectedly',
  'terminating connection due to administrator command',
  'the database system is starting up',
  'the database system is shutting down',
  'timeout expired',
  'socket hang up',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
];

function sanitizeLogMessage(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : String(raw || '');
  return text.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
}

function detectRuntimeEnvironment(): RuntimeEnvironment {
  if (process.env.K_SERVICE || process.env.CLOUD_RUN_JOB) {
    return 'cloud_run';
  }
  if (process.env.NODE_ENV === 'production') {
    return 'production';
  }
  return 'development';
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === 'localhost' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

function readPemOrFile(inlineValue?: string, filePath?: string): string | undefined {
  if (inlineValue && inlineValue.trim().length > 0) {
    return inlineValue.replace(/\\n/g, '\n').trim();
  }
  if (filePath && filePath.trim().length > 0) {
    return fs.readFileSync(filePath.trim(), 'utf8');
  }
  return undefined;
}

function resolveTargetHost(environment: RuntimeEnvironment): {
  connectionString?: string;
  host?: string;
  transport: ConnectionTransport;
  urlSslDisabled?: boolean;
} {
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    try {
      const parsed = new URL(databaseUrl);
      const hostname = parsed.hostname || '';
      const socketHost = parsed.searchParams.get('host') || '';
      const urlSslMode = (parsed.searchParams.get('sslmode') || '').trim().toLowerCase();
      const urlSslFlag = (parsed.searchParams.get('ssl') || '').trim().toLowerCase();
      const urlSslDisabled = urlSslMode === 'disable' || urlSslFlag === 'false' || urlSslFlag === '0';

      if (socketHost.startsWith('/')) {
        return { connectionString: databaseUrl, host: socketHost, transport: 'unix_socket' };
      }
      if (!hostname || isLoopbackHost(hostname)) {
        return {
          connectionString: databaseUrl,
          host: hostname || '127.0.0.1',
          transport: 'loopback_proxy',
          urlSslDisabled,
        };
      }
      if (urlSslDisabled && (environment === 'production' || environment === 'cloud_run')) {
        throw new Error(
          `Refusing DATABASE_URL with disabled SSL on remote Cloud SQL host in ${environment} (${CLOUD_SQL_PROJECT_ID}/${CLOUD_SQL_REGION}).`
        );
      }
      // Strip sslmode/ssl query overrides on remote TCP so buildPoolConfig's TLS options remain authoritative.
      if (parsed.searchParams.has('sslmode') || parsed.searchParams.has('ssl')) {
        parsed.searchParams.delete('sslmode');
        parsed.searchParams.delete('ssl');
      }
      return {
        connectionString: parsed.toString(),
        host: hostname,
        transport: 'remote_tcp',
        urlSslDisabled,
      };
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Refusing DATABASE_URL')) {
        throw err;
      }
      throw new Error('DATABASE_URL is malformed and could not be parsed safely.');
    }
  }

  const explicitHost = (process.env.SQL_HOST || '').trim();
  if (explicitHost) {
    if (explicitHost.startsWith('/')) {
      return { host: explicitHost, transport: 'unix_socket' };
    }
    if (isLoopbackHost(explicitHost)) {
      return { host: explicitHost, transport: 'loopback_proxy' };
    }
    return { host: explicitHost, transport: 'remote_tcp' };
  }

  // Fallback for Cloud Run when INSTANCE_CONNECTION_NAME / CLOUD_SQL_INSTANCE is provided without SQL_HOST
  const socketDir = (process.env.CLOUD_SQL_SOCKET_DIR || '/cloudsql').replace(/\/+$/, '');
  const instanceConn =
    (process.env.INSTANCE_CONNECTION_NAME || '').trim() ||
    (CLOUD_SQL_INSTANCE ? CLOUD_SQL_CONFIG.instanceConnectionName : '');

  if (environment === 'cloud_run' && instanceConn) {
    return { host: `${socketDir}/${instanceConn}`, transport: 'unix_socket' };
  }

  return { host: '127.0.0.1', transport: 'loopback_proxy' };
}

export function resolveSslConfig(
  transport: ConnectionTransport,
  environment: RuntimeEnvironment
): {
  ssl: false | TlsConnectionOptions;
  sslEnforced: boolean;
  sslMode: SslPolicyMode;
} {
  const rawMode = (process.env.SQL_SSL || process.env.PGSSLMODE || '').trim().toLowerCase();

  // Google Cloud SQL Auth Proxy over Unix domain sockets encrypts the upstream link via TLS 1.3;
  // PostgreSQL wire-level SSL negotiation is unsupported over Unix domain sockets.
  if (transport === 'unix_socket') {
    return {
      ssl: false,
      sslEnforced: true,
      sslMode: 'proxy-tls-unix-socket',
    };
  }

  const ca = readPemOrFile(
    process.env.SQL_SSL_CA || process.env.CLOUD_SQL_SERVER_CA,
    process.env.SQL_SSL_CA_PATH
  );
  const cert = readPemOrFile(
    process.env.SQL_SSL_CERT || process.env.CLOUD_SQL_CLIENT_CERT,
    process.env.SQL_SSL_CERT_PATH
  );
  const key = readPemOrFile(
    process.env.SQL_SSL_KEY || process.env.CLOUD_SQL_CLIENT_KEY,
    process.env.SQL_SSL_KEY_PATH
  );

  const explicitlyEnabled =
    rawMode === 'true' ||
    rawMode === '1' ||
    rawMode === 'require' ||
    rawMode === 'verify-ca' ||
    rawMode === 'verify-full';
  const explicitlyDisabled = rawMode === 'false' || rawMode === '0' || rawMode === 'disable';

  if (transport === 'loopback_proxy' && !explicitlyEnabled) {
    return {
      ssl: false,
      sslEnforced: !explicitlyDisabled,
      sslMode: explicitlyDisabled ? 'disabled-local-dev' : 'proxy-tls-loopback',
    };
  }

  // Remote TCP connections: enforce SSL/TLS strictly in production & Cloud Run,
  // and default to TLS in development unless explicitly opted out on a non-production link.
  if (transport === 'remote_tcp' && explicitlyDisabled) {
    if (environment === 'production' || environment === 'cloud_run') {
      throw new Error(
        `Refusing insecure plaintext Cloud SQL TCP connection in ${environment} (${CLOUD_SQL_PROJECT_ID}/${CLOUD_SQL_REGION}). Enable SSL or connect via Cloud SQL Unix socket.`
      );
    }
    return {
      ssl: false,
      sslEnforced: false,
      sslMode: 'disabled-local-dev',
    };
  }

  const strictVerificationRequested = rawMode === 'verify-full' || rawMode === 'verify-ca';
  const allowRelaxedVerification =
    !strictVerificationRequested &&
    !ca &&
    process.env.SQL_SSL_REJECT_UNAUTHORIZED === 'false';

  const rejectUnauthorized = !allowRelaxedVerification;

  const tlsOptions: TlsConnectionOptions = {
    rejectUnauthorized,
    minVersion: 'TLSv1.2',
  };

  if (ca) tlsOptions.ca = ca;
  if (cert) tlsOptions.cert = cert;
  if (key) tlsOptions.key = key;

  const sslMode: SslPolicyMode = !rejectUnauthorized
    ? 'tls-require-unverified'
    : ca || rawMode === 'verify-ca'
    ? 'tls-verify-ca'
    : 'tls-verify-full';

  return {
    ssl: tlsOptions,
    sslEnforced: true,
    sslMode,
  };
}

export function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as Record<string, any>;
  const candidates = [record, record.cause, record.originalError];

  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue;
    const code = String(item.code || '');
    if (TRANSIENT_PG_CODES.has(code)) return true;

    const msg = String(item.message || '');
    for (const fragment of TRANSIENT_MESSAGE_FRAGMENTS) {
      if (msg.includes(fragment)) return true;
    }
  }
  return false;
}

function buildPoolConfig(): { poolConfig: PoolConfig; profile: CloudSqlRuntimeProfile } {
  const environment = detectRuntimeEnvironment();
  const target = resolveTargetHost(environment);
  const sslResolution = resolveSslConfig(target.transport, environment);

  const defaultMax = environment === 'cloud_run' ? 10 : environment === 'production' ? 15 : 8;
  const poolMax = parseBoundedInt(process.env.SQL_POOL_MAX, defaultMax, 1, 50);
  const idleTimeoutMillis = parseBoundedInt(
    process.env.SQL_IDLE_TIMEOUT_MS,
    environment === 'production' ? 20000 : 10000,
    1000,
    120000
  );
  const connectionTimeoutMillis = parseBoundedInt(
    process.env.SQL_CONNECT_TIMEOUT_MS,
    30000,
    3000,
    60000
  );
  const queryTimeoutMillis = parseBoundedInt(process.env.SQL_QUERY_TIMEOUT_MS, 30000, 1000, 120000);

  const config: PoolConfig = {
    application_name: `atoll-desk-${CLOUD_SQL_PROJECT_ID}-${CLOUD_SQL_REGION}`.slice(0, 63),
    max: poolMax,
    min: 0, // Keep scale-to-zero Cloud SQL instances eligible to scale down when idle
    idleTimeoutMillis,
    connectionTimeoutMillis,
    query_timeout: queryTimeoutMillis,
    statement_timeout: queryTimeoutMillis,
    keepAlive: true,
    keepAliveInitialDelayMillis: 5000,
    allowExitOnIdle: true,
  };

  if (target.connectionString) {
    config.connectionString = target.connectionString;
  } else {
    config.host = target.host;
    config.user = process.env.SQL_USER;
    config.password = process.env.SQL_PASSWORD;
    config.database = process.env.SQL_DB_NAME;

    const portRaw = Number(process.env.SQL_PORT);
    if (
      target.transport !== 'unix_socket' &&
      Number.isInteger(portRaw) &&
      portRaw > 0 &&
      portRaw <= 65535
    ) {
      config.port = portRaw;
    }
  }

  if (sslResolution.ssl !== false) {
    config.ssl = sslResolution.ssl;
  }

  const profile: CloudSqlRuntimeProfile = {
    projectId: CLOUD_SQL_PROJECT_ID,
    region: CLOUD_SQL_REGION,
    instanceName: CLOUD_SQL_INSTANCE,
    instanceConnectionName: CLOUD_SQL_CONFIG.instanceConnectionName,
    environment,
    transport: target.transport,
    sslEnforced: sslResolution.sslEnforced,
    sslMode: sslResolution.sslMode,
    poolMax,
  };

  return { poolConfig: config, profile };
}

let cachedProfile: CloudSqlRuntimeProfile | null = null;

export function getCloudSqlRuntimeProfile(): CloudSqlRuntimeProfile {
  if (!cachedProfile) {
    cachedProfile = buildPoolConfig().profile;
  }
  return cachedProfile;
}

export function isPersistenceRequired(): boolean {
  if (process.env.ALLOW_IN_MEMORY_FALLBACK === 'true') {
    return false;
  }
  return (
    process.env.REQUIRE_POSTGRES === 'true' ||
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE)
  );
}

export function isDatabaseConfigured(): boolean {
  const hasUrl = Boolean((process.env.DATABASE_URL || '').trim());
  const hasExplicitHost = Boolean((process.env.SQL_HOST || '').trim());
  const hasInstance = Boolean(
    (process.env.INSTANCE_CONNECTION_NAME || '').trim() ||
    (process.env.CLOUD_SQL_INSTANCE || '').trim()
  );
  return hasUrl || hasExplicitHost || hasInstance;
}

export function createCloudSqlPool(): Pool {
  if (!global._postgresPool) {
    if (isPersistenceRequired() && !isDatabaseConfigured()) {
      throw new Error(
        'PostgreSQL persistence is required in production mode, but Cloud SQL connection settings are missing.'
      );
    }
    try {
      const { poolConfig, profile } = buildPoolConfig();
      cachedProfile = profile;
      global._postgresPool = new Pool(poolConfig);

      global._postgresPool.on('error', (err: Error) => {
        const safeMsg = sanitizeLogMessage(err?.message || 'connection reset');
        if (isTransientConnectionError(err)) {
          // Expected when scale-to-zero Cloud SQL recycles idle clients; pg.Pool evicts automatically.
          console.warn(
            `Cloud SQL (${CLOUD_SQL_PROJECT_ID}/${CLOUD_SQL_REGION}) pool recycled idle client (${safeMsg}).`
          );
          return;
        }
        console.error(
          `Cloud SQL (${CLOUD_SQL_PROJECT_ID}/${CLOUD_SQL_REGION}) unexpected pool error: ${safeMsg}`
        );
      });
    } catch (err) {
      if (isPersistenceRequired()) {
        throw new Error(
          `Failed to initialize required Cloud SQL pool: ${sanitizeLogMessage(err)}`
        );
      }
      console.warn('[AI Studio] Database pool not connected — using dev in-memory fallback:', sanitizeLogMessage(err));
      global._postgresPool = {
        totalCount: 0,
        idleCount: 0,
        waitingCount: 0,
        query: async () => ({ rows: [] }),
        connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }),
        end: async () => {},
        on: () => {},
      } as unknown as Pool;
    }
  }
  return global._postgresPool;
}

export async function withTransientDbRetry<T>(
  operation: () => Promise<T>,
  options: DbRetryOptions = {}
): Promise<T> {
  const maxAttempts = Math.min(Math.max(options.maxAttempts ?? 4, 1), 6);
  const baseDelayMs = Math.max(options.baseDelayMs ?? 400, 50);
  const maxDelayMs = Math.max(options.maxDelayMs ?? 5000, baseDelayMs);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isTransientConnectionError(error)) {
        throw error;
      }
      const exponentialMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitterMs = Math.floor(Math.random() * 250);
      const delayMs = exponentialMs + jitterMs;
      const safeReason = sanitizeLogMessage((error as Error)?.message || 'transient error');
      console.warn(
        `Cloud SQL retry ${attempt}/${maxAttempts - 1}${options.label ? ` [${options.label}]` : ''} in ${delayMs}ms (${safeReason})`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error('Cloud SQL database operation failed after maximum retry attempts.');
}

export async function queryWithRetry<R extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
  options?: DbRetryOptions
): Promise<QueryResult<R>> {
  return withTransientDbRetry(() => pool.query<R>(text, params), options);
}

export async function gracefulClosePool(): Promise<void> {
  if (global._postgresPool) {
    const activePool = global._postgresPool;
    global._postgresPool = undefined;
    await activePool.end();
  }
}

export const pool = createCloudSqlPool();

let drizzleDb: ReturnType<typeof drizzle<typeof schema>>;
try {
  drizzleDb = drizzle(pool, { schema });
} catch {
  console.warn('[AI Studio] Drizzle database not connected — using mock');
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: any) => d?.data ?? {},
    update: async (d: any) => d?.data ?? {},
    delete: async () => ({}),
  };
  drizzleDb = new Proxy({} as any, {
    get: (_target, prop) =>
      prop === 'query' ? new Proxy({}, { get: () => noOp }) : async () => [],
  });
}
export const db = drizzleDb;

export async function verifyCloudSqlConnection(): Promise<CloudSqlHealthStatus> {
  const started = Date.now();
  const profile = getCloudSqlRuntimeProfile();
  const persistenceRequired = isPersistenceRequired();
  if (!isDatabaseConfigured()) {
    if (persistenceRequired) {
      throw new Error(
        'PostgreSQL persistence is required, but database configuration is absent.'
      );
    }
    return {
      ok: true,
      storageBackend: 'in_memory',
      persistenceRequired,
      projectId: profile.projectId,
      region: profile.region,
      instanceName: profile.instanceName,
      environment: profile.environment,
      transport: profile.transport,
      sslEnforced: profile.sslEnforced,
      sslMode: profile.sslMode,
      latencyMs: Date.now() - started,
      pool: {
        totalCount: 0,
        idleCount: 0,
        waitingCount: 0,
      },
    };
  }
  await withTransientDbRetry(() => pool.query('SELECT 1 AS ok'), {
    label: 'health_check',
  });

  return {
    ok: true,
    storageBackend: 'postgresql',
    persistenceRequired,
    projectId: profile.projectId,
    region: profile.region,
    instanceName: profile.instanceName,
    environment: profile.environment,
    transport: profile.transport,
    sslEnforced: profile.sslEnforced,
    sslMode: profile.sslMode,
    latencyMs: Date.now() - started,
    pool: {
      totalCount: pool.totalCount,
      idleCount: pool.idleCount,
      waitingCount: pool.waitingCount,
    },
  };
}
