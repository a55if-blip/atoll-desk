import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';

export const STAGING_TEST_AUTH_ISSUER = 'atoll-desk-staging-test';

/**
 * Select the synthetic HMAC verifier only for the dedicated staging issuer.
 * Normal Firebase ID tokens in staging still go through Firebase Admin, using
 * the isolated staging Firebase project. Production can never select this path.
 */
export function shouldUseStagingTestAuth(
  token: string,
  serviceName: string | undefined,
  enabled: string | undefined,
): boolean {
  if (serviceName !== 'atoll-desk-staging' || enabled !== 'true') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    return payload.iss === STAGING_TEST_AUTH_ISSUER;
  } catch {
    return false;
  }
}

export function isStagingTestAuthEnabled(env: Record<string, string | undefined> = process.env): boolean {
  // Cloud Run supplies K_SERVICE. Requiring the exact staging service name
  // prevents this test-only issuer from ever becoming a production fallback.
  return env.K_SERVICE === 'atoll-desk-staging' && env.STAGING_TEST_AUTH_ENABLED === 'true';
}

export function verifyStagingTestToken(
  token: string,
  secret: string,
  audience: string,
  revokedJtis: readonly string[] = [],
  nowSeconds = Math.floor(Date.now() / 1000),
): DecodedIdToken {
  const normalizedSecret = secret.trim();
  if (normalizedSecret.length < 32 || !audience) throw new Error('Staging test authentication is not configured.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed staging test token.');

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<string, unknown>;
  if (header.alg !== 'HS256' || header.typ !== 'JWT') throw new Error('Unsupported staging test token.');

  const signingInput = `${parts[0]}.${parts[1]}`;
  const expected = createHmac('sha256', normalizedSecret).update(signingInput).digest();
  const actual = Buffer.from(parts[2], 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    if (process.env.STAGING_TEST_AUTH_DIAGNOSTICS === 'true') {
      const fingerprint = (value: string | Uint8Array) =>
        createHash('sha256').update(value).digest('hex').slice(0, 16);
      console.error('[STAGING_TEST_AUTH_SIGNATURE_MISMATCH]', {
        keyFingerprint: fingerprint(normalizedSecret),
        signingInputFingerprint: fingerprint(signingInput),
        expectedSignatureFingerprint: fingerprint(expected),
        actualSignatureFingerprint: fingerprint(actual),
        keyBytes: Buffer.byteLength(normalizedSecret),
        tokenBytes: Buffer.byteLength(token),
      });
    }
    throw new Error('Invalid staging test token signature.');
  }

  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== STAGING_TEST_AUTH_ISSUER || !audiences.includes(audience)) {
    throw new Error('Invalid staging test token issuer or audience.');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.uid !== payload.sub) {
    throw new Error('Invalid staging test token subject.');
  }
  if (typeof payload.email !== 'string' || !payload.email || payload.email_verified !== true) {
    throw new Error('A verified test identity is required.');
  }
  if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number' ||
      payload.iat > nowSeconds + 30 || payload.exp <= nowSeconds ||
      payload.exp - payload.iat > 900) {
    throw new Error('Staging test token is expired or outside its permitted lifetime.');
  }
  if (typeof payload.jti !== 'string' || revokedJtis.includes(payload.jti)) {
    throw new Error('Staging test token has been revoked.');
  }

  return {
    ...payload,
    uid: payload.sub,
    firebase: payload.firebase ?? { sign_in_provider: 'staging-test' },
  } as unknown as DecodedIdToken;
}
