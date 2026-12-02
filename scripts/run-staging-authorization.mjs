#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const baseUrl = process.env.STAGING_BASE_URL || 'https://partner-release-candidate---atoll-desk-staging-rhiad5tcea-uw.a.run.app';
const proxyUrl = process.env.STAGING_PROXY_URL || 'http://127.0.0.1:18766';
const secretPath = process.env.STAGING_TEST_AUTH_SECRET_FILE || `${process.env.HOME}/.atoll-desk/staging-test-auth.key`;
const secret = readFileSync(secretPath, 'utf8').trim();
if (secret.length < 32) throw new Error('Staging test signing key is missing or too short.');
const origin = new URL(baseUrl);
if (origin.protocol !== 'https:' || !origin.hostname.includes('atoll-desk-staging') || origin.hostname.includes('atolldesk.xyz')) {
  throw new Error(`Refusing unsafe staging origin: ${origin.host}`);
}
// The authorized Mac may have a clock offset from Cloud Run. Issue test JWTs
// against the candidate's HTTP Date header so expiry checks use the verifier's clock.
const clockResponse = await fetch(`${proxyUrl}/`);
const serverDate = clockResponse.headers.get('date');
const serverNowMs = serverDate ? Date.parse(serverDate) : Number.NaN;
if (!clockResponse.ok || !Number.isFinite(serverNowMs)) {
  throw new Error('Could not obtain a trusted staging server clock for test-token issuance.');
}
const now = Math.floor(serverNowMs / 1000);
const localClockSkewSeconds = Math.round((Date.now() - serverNowMs) / 1000);
console.log('[STAGING_TEST_CLOCK]', JSON.stringify({ serverDate, localClockSkewSeconds }));
const testAudience = process.env.STAGING_TEST_AUTH_AUDIENCE || 'atoll-desk-staging';
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function token(uid, email, roles = [], options = {}) {
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({
    iss: 'atoll-desk-staging-test', aud: testAudience,
    sub: uid, uid, email, email_verified: true,
    iat: options.iat ?? now, auth_time: options.iat ?? now,
    exp: options.exp ?? now + 600, jti: options.jti ?? randomUUID(),
    ...(roles.length ? { role: roles[0], roles } : { roles: [] }),
    firebase: { sign_in_provider: 'staging-test' },
  });
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

const diagnosticToken = token('atoll-staging-diagnostic', 'staging-diagnostic@example.com');
const [diagnosticHeader, diagnosticPayload, diagnosticSignature] = diagnosticToken.split('.');
const fingerprint = (value) => createHash('sha256').update(value).digest('hex').slice(0, 16);
console.log('[STAGING_TEST_AUTH_FIXTURE]', JSON.stringify({
  keyFingerprint: fingerprint(secret),
  signingInputFingerprint: fingerprint(`${diagnosticHeader}.${diagnosticPayload}`),
  signatureFingerprint: fingerprint(Buffer.from(diagnosticSignature, 'base64url')),
  tokenBytes: Buffer.byteLength(diagnosticToken),
  audience: testAudience,
}));

const env = {
  ...process.env,
  STAGING_BASE_URL: baseUrl,
  STAGING_PROXY_URL: proxyUrl,
  STAGING_ALLOWED_HOSTS: origin.hostname,
  STAGING_PLATFORM_HOST: origin.hostname,
  STAGING_PARTNER_HOST: process.env.STAGING_PARTNER_HOST || 'reservationsandsales.staging.atolldesk.xyz',
  STAGING_IAM_PROXY: 'true',
  STAGING_ADMIN_TOKEN: token('atoll-stg-platform-admin', 'atoll-staging-platform-admin@example.com', ['admin']),
  STAGING_PARTNER_ADMIN_TOKEN: token('atoll-stg-partner-admin', 'atoll-staging-partner-admin@example.com'),
  STAGING_FINANCE_TOKEN: token('atoll-stg-finance', 'atoll-staging-finance@example.com', ['finance']),
  STAGING_SALES_TOKEN: token('atoll-stg-sales', 'atoll-staging-sales@example.com', ['sales']),
  STAGING_RESERVATIONS_TOKEN: token('atoll-stg-reservations', 'atoll-staging-reservations@example.com', ['reservations']),
  STAGING_AUDITOR_TOKEN: token('atoll-stg-auditor', 'atoll-staging-auditor@example.com', ['auditor']),
  STAGING_UNPRIVILEGED_TOKEN: token('atoll-stg-unprivileged', 'atoll-staging-unprivileged@example.com'),
  STAGING_EXPIRED_TOKEN: token('atoll-stg-expired', 'atoll-staging-expired@example.com', [], { iat: now - 660, exp: now - 60 }),
  STAGING_REVOKED_TOKEN: token('atoll-stg-revoked', 'atoll-staging-revoked@example.com', [], { jti: 'staging-revoked-jti' }),
  STAGING_USER_A_TOKEN: token('atoll-stg-user-a', 'atoll-staging-user-a@example.com', ['sales']),
  STAGING_USER_B_TOKEN: token('atoll-stg-user-b', 'atoll-staging-user-b@example.com'),
  STAGING_CHAT_KEY_A: 'wa_aaaaaaaaaaaaaaaa',
  STAGING_CHAT_KEY_B: 'wa_bbbbbbbbbbbbbbbb',
};

if (process.env.STAGING_FIXTURE_FILE) {
  env.STAGING_FINANCE_FIXTURE_JSON = readFileSync(process.env.STAGING_FIXTURE_FILE, 'utf8');
}

const result = spawnSync('bun', ['test', 'tests/staging-authorization.test.ts'], {
  cwd: process.cwd(), env, stdio: 'inherit',
});
process.exit(result.status ?? 1);
