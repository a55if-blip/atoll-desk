import { createHash } from 'node:crypto';

export interface RecoveryIntegrityResult {
  bytes: number;
  sha256: string;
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
