import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { fingerprintRecoverySchema, validateRecoveryAttestation, validateRecoveryBucketPolicy, verifyRecoveryDumpIntegrity, type RecoveryAttestation } from '../src/server/recoveryIntegrity.ts';
import { shouldRunProductionRecoveryExport } from '../src/server/recoveryExport.ts';

test('recovery dump read-back verifies byte length and SHA-256', () => {
  const expected = Buffer.from('synthetic-postgres-recovery-archive');
  const actual = Buffer.from(expected);
  assert.deepEqual(verifyRecoveryDumpIntegrity(expected, actual), {
    bytes: expected.byteLength,
    sha256: createHash('sha256').update(expected).digest('hex'),
  });
});

test('recovery dump read-back rejects a truncated object', () => {
  const expected = Buffer.from('synthetic-postgres-recovery-archive');
  const actual = Buffer.from('synthetic-postgres-recovery');
  assert.throws(() => verifyRecoveryDumpIntegrity(expected, actual), /size mismatch/);
});

test('recovery dump read-back rejects same-length corruption', () => {
  const expected = Buffer.from('synthetic-postgres-recovery-archive');
  const actual = Buffer.from('synthetic-postgres-recovery-archivE');
  assert.throws(() => verifyRecoveryDumpIntegrity(expected, actual), /checksum mismatch/);
});


const VALID_ATTESTATION: RecoveryAttestation = {
  version: 1,
  environment: 'production',
  capturedAt: '2026-12-02T09:00:00.000Z',
  source: {
    bucket: 'private-recovery-bucket',
    objectName: 'atoll-desk/production/2026-12-02/database.dump',
    generation: '1796202067030763',
    sizeBytes: 4096,
    sha256: '2d7dc7924fa5b692d3bba58d1167e9b0d28acdac867d4fdff0a719a54c75475d',
  },
  schema: { engine: 'PostgreSQL', majorVersion: 18, fingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
  restore: {
    status: 'succeeded', verifiedAt: '2026-12-02T09:09:00.000Z', isolated: true,
    targetEnvironment: 'isolated', engine: 'PostgreSQL', majorVersion: 18,
    schemaFingerprint: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', publicTableCount: 18,
  },
};

test('recovery attestation accepts complete fresh production export and isolated PostgreSQL 18 restore', () => {
  assert.deepEqual(validateRecoveryAttestation(VALID_ATTESTATION, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }), { valid: true });
});

test('recovery attestation rejects missing object identity, generation, size or schema identity', () => {
  const missingGeneration = structuredClone(VALID_ATTESTATION);
  delete (missingGeneration.source as Partial<typeof missingGeneration.source>).generation;
  assert.equal(validateRecoveryAttestation(missingGeneration, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
  const missingSchema = structuredClone(VALID_ATTESTATION);
  delete (missingSchema.schema as Partial<typeof missingSchema.schema>).fingerprint;
  assert.equal(validateRecoveryAttestation(missingSchema, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
});

test('recovery attestation rejects wrong environment and non-isolated restore', () => {
  assert.equal(validateRecoveryAttestation({ ...VALID_ATTESTATION, environment: 'staging' } as unknown, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
  const nonIsolated = { ...VALID_ATTESTATION, restore: { ...VALID_ATTESTATION.restore, isolated: false as true } };
  assert.equal(validateRecoveryAttestation(nonIsolated, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
});

test('recovery attestation rejects schema mismatch and failed restore', () => {
  const mismatch = { ...VALID_ATTESTATION, restore: { ...VALID_ATTESTATION.restore, schemaFingerprint: 'b'.repeat(64) } };
  assert.equal(validateRecoveryAttestation(mismatch, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
  const failed = { ...VALID_ATTESTATION, restore: { ...VALID_ATTESTATION.restore, status: 'failed' as 'succeeded' } };
  assert.equal(validateRecoveryAttestation(failed, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
});

test('recovery attestation rejects stale and future-dated timestamps', () => {
  assert.equal(validateRecoveryAttestation(VALID_ATTESTATION, { nowMs: Date.parse('2026-12-04T09:20:00.000Z') }).valid, false);
  const future = { ...VALID_ATTESTATION, restore: { ...VALID_ATTESTATION.restore, verifiedAt: '2026-12-03T09:20:00.000Z' } };
  assert.equal(validateRecoveryAttestation(future, { nowMs: Date.parse('2026-12-02T09:20:00.000Z') }).valid, false);
});


test('recovery bucket policy accepts private uniform access, bounded deletion and prefix-scoped transfer role', () => {
  const transferCondition = 'resource.type == "storage.googleapis.com/Object" && resource.name.startsWith("projects/_/buckets/private-recovery-bucket/objects/atoll-desk/production/")';
  assert.deepEqual(validateRecoveryBucketPolicy({
    runtimeServiceAccount: 'atoll-recovery@project.iam.gserviceaccount.com',
    publicAccessPrevention: 'enforced',
    uniformBucketLevelAccessEnabled: true,
    maxRetentionDays: 30,
    softDeleteRetentionDays: 0,
    retentionPolicyDays: 0,
    lifecycleRules: [{ actionType: 'Delete', ageDays: 30, prefixes: ['atoll-desk/production/'] }],
    requiredProjectAuditRole: 'projects/project/roles/atollRecoveryBucketAuditor',
    requiredProjectTransferRole: 'projects/project/roles/atollRecoveryBucketObjectTransfer',
    requiredProjectTransferCondition: transferCondition,
    projectIamBindings: [
      { role: 'projects/project/roles/atollRecoveryBucketAuditor', members: ['serviceAccount:atoll-recovery@project.iam.gserviceaccount.com'] },
      { role: 'projects/project/roles/atollRecoveryBucketObjectTransfer', members: ['serviceAccount:atoll-recovery@project.iam.gserviceaccount.com'], condition: { expression: transferCondition } },
    ],
    iamBindings: [],
  }), { valid: true });
});

test('recovery bucket policy rejects public access, missing lifecycle and over-privileged service accounts', () => {
  const transferCondition = 'resource.type == "storage.googleapis.com/Object" && resource.name.startsWith("projects/_/buckets/private-recovery-bucket/objects/atoll-desk/production/")';
  const base = {
    runtimeServiceAccount: 'atoll-recovery@project.iam.gserviceaccount.com',
    publicAccessPrevention: 'enforced',
    uniformBucketLevelAccessEnabled: true,
    maxRetentionDays: 30,
    softDeleteRetentionDays: 0,
    retentionPolicyDays: 0,
    lifecycleRules: [{ actionType: 'Delete', ageDays: 30, prefixes: ['atoll-desk/production/'] }],
    iamBindings: [] as Array<{ role?: string; members?: string[] }>,
    requiredProjectAuditRole: 'projects/project/roles/atollRecoveryBucketAuditor',
    requiredProjectTransferRole: 'projects/project/roles/atollRecoveryBucketObjectTransfer',
    requiredProjectTransferCondition: transferCondition,
    projectIamBindings: [
      { role: 'projects/project/roles/atollRecoveryBucketAuditor', members: ['serviceAccount:atoll-recovery@project.iam.gserviceaccount.com'] },
      { role: 'projects/project/roles/atollRecoveryBucketObjectTransfer', members: ['serviceAccount:atoll-recovery@project.iam.gserviceaccount.com'], condition: { expression: transferCondition } },
    ],
  };
  assert.equal(validateRecoveryBucketPolicy({ ...base, iamBindings: [{ role: 'roles/storage.admin', members: ['serviceAccount:atoll-recovery@project.iam.gserviceaccount.com'] }] }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, iamBindings: [{ role: 'roles/storage.objectViewer', members: ['allUsers'] }] }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, lifecycleRules: [] }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, publicAccessPrevention: 'inherited' }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, projectIamBindings: [{ role: 'roles/storage.admin', members: ['serviceAccount:atoll-recovery@project.iam.gserviceaccount.com'] }] }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, projectIamBindings: base.projectIamBindings.filter((binding) => binding.role !== 'projects/project/roles/atollRecoveryBucketObjectTransfer') }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, projectIamBindings: base.projectIamBindings.map((binding) => binding.role === 'projects/project/roles/atollRecoveryBucketObjectTransfer' ? { ...binding, condition: { expression: 'resource.name.startsWith("projects/_/buckets/other-bucket/")' } } : binding) }).valid, false);
  assert.equal(validateRecoveryBucketPolicy({ ...base, softDeleteRetentionDays: 7, maxRetentionDays: 30, lifecycleRules: [{ actionType: 'Delete', ageDays: 30, prefixes: ['atoll-desk/production/'] }] }).valid, false);
});

test('recovery export only activates for the exact production service or dedicated job with explicit opt-in', () => {
  assert.equal(shouldRunProductionRecoveryExport({ K_SERVICE: 'atoll-desk', ATOLL_RECOVERY_EXPORT_ON_START: 'true' } as NodeJS.ProcessEnv), true);
  assert.equal(shouldRunProductionRecoveryExport({ CLOUD_RUN_JOB: 'atoll-desk-recovery-export', ATOLL_RECOVERY_EXPORT_ON_START: 'true' } as NodeJS.ProcessEnv), true);
  assert.equal(shouldRunProductionRecoveryExport({ CLOUD_RUN_JOB: 'other-job', ATOLL_RECOVERY_EXPORT_ON_START: 'true' } as NodeJS.ProcessEnv), false);
  assert.equal(shouldRunProductionRecoveryExport({ CLOUD_RUN_JOB: 'atoll-desk-recovery-export', ATOLL_RECOVERY_EXPORT_ON_START: 'false' } as NodeJS.ProcessEnv), false);
});

test('recovery schema fingerprint is deterministic and changes with the schema snapshot', () => {
  const source = { columns: [['public', 'leads', 'id', 1, 'uuid']], indexes: [['public', 'leads', 'leads_pkey']] };
  assert.equal(fingerprintRecoverySchema(source), fingerprintRecoverySchema(source));
  assert.notEqual(fingerprintRecoverySchema(source), fingerprintRecoverySchema({ ...source, indexes: [] }));
});
