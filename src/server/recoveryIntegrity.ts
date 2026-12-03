import { createHash } from 'node:crypto';

export interface RecoveryIntegrityResult {
  bytes: number;
  sha256: string;
}

export interface RecoveryAttestation {
  version: 1;
  environment: 'production';
  capturedAt: string;
  source: {
    bucket: string;
    objectName: string;
    generation: string;
    sizeBytes: number;
    sha256: string;
  };
  schema: {
    engine: 'PostgreSQL';
    majorVersion: 18;
    fingerprint: string;
  };
  restore: {
    status: 'succeeded';
    verifiedAt: string;
    isolated: true;
    targetEnvironment: 'isolated';
    engine: 'PostgreSQL';
    majorVersion: 18;
    schemaFingerprint: string;
    publicTableCount: number;
  };
}

export interface RecoveryAttestationValidation {
  valid: boolean;
  reason?: string;
}

const SHA256_HEX = /^[a-f0-9]{64}$/i;
const POSITIVE_INTEGER = /^[1-9]\d*$/;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** Stable SHA-256 fingerprint for a canonical, ordered schema snapshot. */
export function fingerprintRecoverySchema(snapshot: unknown): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

/** Validate recovery evidence without exposing object names, hashes or other metadata. */
export function validateRecoveryAttestation(
  value: unknown,
  options: { nowMs?: number; maxAgeMs?: number } = {},
): RecoveryAttestationValidation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { valid: false, reason: 'missing-or-invalid-attestation' };
  }

  const attestation = value as Partial<RecoveryAttestation>;
  const source = attestation.source;
  const schema = attestation.schema;
  const restore = attestation.restore;
  if (
    attestation.version !== 1 ||
    attestation.environment !== 'production' ||
    !attestation.capturedAt ||
    !source?.bucket?.trim() ||
    !source.objectName?.trim() ||
    !POSITIVE_INTEGER.test(source.generation || '') ||
    !Number.isSafeInteger(source.sizeBytes) ||
    Number(source.sizeBytes) <= 0 ||
    !SHA256_HEX.test(source.sha256 || '') ||
    schema?.engine !== 'PostgreSQL' ||
    schema.majorVersion !== 18 ||
    !SHA256_HEX.test(schema.fingerprint || '') ||
    restore?.status !== 'succeeded' ||
    restore.isolated !== true ||
    restore.targetEnvironment !== 'isolated' ||
    restore.engine !== 'PostgreSQL' ||
    restore.majorVersion !== 18 ||
    !restore.verifiedAt ||
    !SHA256_HEX.test(restore.schemaFingerprint || '') ||
    restore.schemaFingerprint.toLowerCase() !== schema.fingerprint.toLowerCase() ||
    !Number.isInteger(restore.publicTableCount) ||
    Number(restore.publicTableCount) <= 0
  ) {
    return { valid: false, reason: 'incomplete-or-invalid-attestation' };
  }

  const nowMs = options.nowMs ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? 24 * 60 * 60 * 1000;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0 || maxAgeMs > 7 * 24 * 60 * 60 * 1000) {
    return { valid: false, reason: 'invalid-freshness-policy' };
  }

  const capturedAt = Date.parse(attestation.capturedAt);
  const verifiedAt = Date.parse(restore.verifiedAt);
  if (
    !Number.isFinite(capturedAt) ||
    !Number.isFinite(verifiedAt) ||
    capturedAt > verifiedAt ||
    capturedAt > nowMs + MAX_CLOCK_SKEW_MS ||
    verifiedAt > nowMs + MAX_CLOCK_SKEW_MS ||
    nowMs - capturedAt > maxAgeMs ||
    nowMs - verifiedAt > maxAgeMs
  ) {
    return { valid: false, reason: 'stale-or-invalid-timestamps' };
  }

  return { valid: true };
}

export interface RecoveryBucketPolicyInput {
  runtimeServiceAccount: string;
  publicAccessPrevention?: string;
  uniformBucketLevelAccessEnabled?: boolean;
  maxRetentionDays: number;
  softDeleteRetentionDays?: number;
  retentionPolicyDays?: number;
  lifecycleRules: Array<{ actionType?: string; ageDays?: number; prefixes?: string[] }>;
  iamBindings: Array<{ role?: string; members?: string[] }>;
  projectIamBindings?: Array<{ role?: string; members?: string[]; condition?: { expression?: string } }>;
  requiredProjectAuditRole: string;
  requiredProjectTransferRole: string;
  requiredProjectTransferCondition: string;
}

/** Require a private bucket, scoped writer/reader access and automatic bounded retention. */
export function validateRecoveryBucketPolicy(input: RecoveryBucketPolicyInput): RecoveryAttestationValidation {
  if (
    !input.runtimeServiceAccount.includes('@') ||
    input.publicAccessPrevention !== 'enforced' ||
    input.uniformBucketLevelAccessEnabled !== true
  ) {
    return { valid: false, reason: 'bucket-must-be-private-with-uniform-access' };
  }

  if (!Number.isInteger(input.maxRetentionDays) || input.maxRetentionDays < 1 || input.maxRetentionDays > 90) {
    return { valid: false, reason: 'invalid-retention-policy' };
  }

  const softDeleteDays = input.softDeleteRetentionDays || 0;
  const retainedDays = input.retentionPolicyDays || 0;
  const hasBoundedDelete = input.lifecycleRules.some((rule) =>
    rule.actionType === 'Delete' &&
    Number.isInteger(rule.ageDays) &&
    Number(rule.ageDays) > 0 &&
    Math.max(Number(rule.ageDays), retainedDays) + softDeleteDays <= input.maxRetentionDays &&
    (!rule.prefixes?.length || rule.prefixes.some((prefix) => prefix === 'atoll-desk/' || prefix === 'atoll-desk/production/')),
  );
  if (!hasBoundedDelete) {
    return { valid: false, reason: 'bounded-retention-rule-missing' };
  }

  if (input.iamBindings.some((binding) =>
    (binding.members || []).some((member) => member === 'allUsers' || member === 'allAuthenticatedUsers'),
  )) {
    return { valid: false, reason: 'public-bucket-access-grant' };
  }

  const principal = 'serviceAccount:' + input.runtimeServiceAccount;
  const projectBindings = (input.projectIamBindings || []).filter((binding) => (binding.members || []).includes(principal));
  const broadProjectRole = projectBindings.some((binding) =>
    binding.role === 'roles/owner' || binding.role === 'roles/editor' || (binding.role || '').startsWith('roles/storage.')
  );
  if (broadProjectRole) {
    return { valid: false, reason: 'runtime-service-account-has-project-wide-storage-access' };
  }
  if (!projectBindings.some((binding) => binding.role === input.requiredProjectAuditRole)) {
    return { valid: false, reason: 'read-only-project-audit-role-missing' };
  }
  const bucketRuntimeRoles = input.iamBindings
    .filter((binding) => (binding.members || []).includes(principal))
    .map((binding) => binding.role || '');
  if (bucketRuntimeRoles.length > 0) {
    return { valid: false, reason: 'unexpected-bucket-level-runtime-grant' };
  }
  const scopedTransfer = projectBindings.find((binding) =>
    binding.role === input.requiredProjectTransferRole &&
    binding.condition?.expression === input.requiredProjectTransferCondition,
  );
  if (!scopedTransfer) {
    return { valid: false, reason: 'bucket-prefix-scoped-transfer-role-missing' };
  }

  return { valid: true };
}

/** Verify a downloaded recovery object against the exact archive bytes produced by pg_dump. */
export function verifyRecoveryDumpIntegrity(
  expected: Uint8Array,
  actual: Uint8Array,
): RecoveryIntegrityResult {
  if (expected.byteLength !== actual.byteLength) {
    throw new Error('Recovery export read-back size mismatch.');
  }

  const expectedHash = createHash('sha256').update(expected).digest('hex');
  const actualHash = createHash('sha256').update(actual).digest('hex');
  if (actualHash !== expectedHash) {
    throw new Error('Recovery export read-back checksum mismatch.');
  }

  return { bytes: actual.byteLength, sha256: actualHash };
}
