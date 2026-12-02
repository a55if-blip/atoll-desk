import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { verifyRecoveryDumpIntegrity } from '../src/server/recoveryIntegrity.ts';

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
