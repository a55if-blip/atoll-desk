import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { isStagingTestAuthEnabled, shouldUseStagingTestAuth, verifyStagingTestToken } from '../src/lib/stagingTestAuth.ts';

const secret = 'local-unit-test-secret-that-is-longer-than-thirty-two-bytes';
const audience = 'atoll-desk-staging';
const now = 1_800_000_000;

function sign(overrides: Record<string, unknown> = {}) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    iss: 'atoll-desk-staging-test', aud: audience,
    sub: 'staging-user', uid: 'staging-user', email: 'staging-user@example.com',
    email_verified: true, iat: now, auth_time: now, exp: now + 600,
    jti: 'test-jti', role: 'sales', roles: ['sales'], ...overrides,
  })).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

test('staging test token verifier accepts a correctly signed, short-lived fixture', () => {
  const decoded = verifyStagingTestToken(sign(), secret, audience, [], now);
  assert.equal(decoded.uid, 'staging-user');
  assert.equal(decoded.email, 'staging-user@example.com');
  assert.equal(decoded.email_verified, true);
});

test('staging test token verifier trims Secret Manager newline characters', () => {
  const decoded = verifyStagingTestToken(sign(), `${secret}\n`, audience, [], now);
  assert.equal(decoded.uid, 'staging-user');
});

test('staging test token verifier rejects expired tokens', () => {
  assert.throws(() => verifyStagingTestToken(sign({ iat: now - 660, exp: now - 60 }), secret, audience, [], now));
});

test('staging test token verifier rejects revoked token identifiers', () => {
  assert.throws(() => verifyStagingTestToken(sign(), secret, audience, ['test-jti'], now));
});

test('staging test token verifier rejects wrong issuer, audience and signature', () => {
  assert.throws(() => verifyStagingTestToken(sign({ iss: 'production' }), secret, audience, [], now));
  assert.throws(() => verifyStagingTestToken(sign({ aud: 'production' }), secret, audience, [], now));
  const token = sign();
  assert.throws(() => verifyStagingTestToken(`${token.slice(0, -1)}x`, secret, audience, [], now));
});

test('only the dedicated synthetic issuer is routed to staging test-token verification', () => {
  const stagingToken = sign();
  const firebaseToken = sign({ iss: 'https://securetoken.google.com/dddd-ace72', aud: 'dddd-ace72' });
  assert.equal(shouldUseStagingTestAuth(stagingToken, 'atoll-desk-staging', 'true'), true);
  assert.equal(shouldUseStagingTestAuth(firebaseToken, 'atoll-desk-staging', 'true'), false);
  assert.equal(shouldUseStagingTestAuth(stagingToken, 'atoll-desk', 'true'), false);
  assert.equal(shouldUseStagingTestAuth(stagingToken, 'atoll-desk-staging', 'false'), false);
  assert.equal(shouldUseStagingTestAuth('not.a.token', 'atoll-desk-staging', 'true'), false);
});

test('staging test authentication is enabled only for the exact staging Cloud Run service', () => {
  assert.equal(isStagingTestAuthEnabled({ K_SERVICE: 'atoll-desk-staging', STAGING_TEST_AUTH_ENABLED: 'true' }), true);
  assert.equal(isStagingTestAuthEnabled({ K_SERVICE: 'atoll-desk', STAGING_TEST_AUTH_ENABLED: 'true' }), false);
  assert.equal(isStagingTestAuthEnabled({ K_SERVICE: 'atoll-desk-staging', STAGING_TEST_AUTH_ENABLED: 'false' }), false);
  assert.equal(isStagingTestAuthEnabled({ STAGING_TEST_AUTH_ENABLED: 'true' }), false);
});
