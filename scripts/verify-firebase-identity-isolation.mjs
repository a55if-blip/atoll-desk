import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const required = [
  'STAGING_FIREBASE_PROJECT_ID',
  'STAGING_FIREBASE_API_KEY',
  'STAGING_FIREBASE_TEST_EMAIL',
  'STAGING_SIGNING_SERVICE_ACCOUNT',
  'STAGING_PROXY_URL',
  'STAGING_CANDIDATE_URL',
  'PRODUCTION_PROXY_URL',
  'PRODUCTION_CANDIDATE_URL',
];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing required environment variable: ${name}`);
}

const stagingProjectId = process.env.STAGING_FIREBASE_PROJECT_ID;
const productionProjectId = process.env.PRODUCTION_FIREBASE_PROJECT_ID || 'maldives-live-6424';
if (stagingProjectId !== 'dddd-ace72' || productionProjectId !== 'maldives-live-6424') {
  throw new Error('Unexpected Firebase project pair; refusing cross-project test.');
}
if (process.env.STAGING_FIREBASE_TEST_EMAIL !== 'atoll-staging-platform-admin@example.com') {
  throw new Error('Only the dedicated synthetic staging admin identity is permitted.');
}

const stagingCandidate = new URL(process.env.STAGING_CANDIDATE_URL);
const productionCandidate = new URL(process.env.PRODUCTION_CANDIDATE_URL);
if (stagingCandidate.protocol !== 'https:' || productionCandidate.protocol !== 'https:'
  || !stagingCandidate.hostname.includes('atoll-desk-staging')
  || !productionCandidate.hostname.includes('atoll-desk-rhiad5tcea-uw.a.run.app')
  || productionCandidate.hostname.includes('staging')) {
  throw new Error('Candidate hostnames do not match the expected Cloud Run services.');
}

const appName = 'atoll-desk-real-firebase-isolation-check';
const app = getApps().find((candidate) => candidate.name === appName)
  || initializeApp({
    projectId: stagingProjectId,
    serviceAccountId: process.env.STAGING_SIGNING_SERVICE_ACCOUNT,
  }, appName);
const auth = getAuth(app);
const user = await auth.getUserByEmail(process.env.STAGING_FIREBASE_TEST_EMAIL);
if (user.disabled || !user.emailVerified) {
  throw new Error('Synthetic staging identity must be enabled and email-verified.');
}

// The custom token and resulting Firebase ID token remain in memory only.
const customToken = await auth.createCustomToken(
  user.uid,
  undefined,
  process.env.STAGING_SIGNING_SERVICE_ACCOUNT,
);
const exchange = await fetch(
  `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.STAGING_FIREBASE_API_KEY}`,
  {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  },
);
const exchangeBody = await exchange.json();
if (!exchange.ok || !exchangeBody.idToken) {
  throw new Error(`Firebase token exchange failed with HTTP ${exchange.status}.`);
}
// Signature/audience validation is local; the deployed staging API exercises revocation checking.
const decoded = await auth.verifyIdToken(exchangeBody.idToken, false);
if (
  decoded.aud !== stagingProjectId
  || decoded.iss !== `https://securetoken.google.com/${stagingProjectId}`
  || decoded.uid !== user.uid
  || decoded.email_verified !== true
) {
  throw new Error('Firebase ID token claims do not match the dedicated staging identity.');
}

async function checkApi(proxyUrl, candidateUrl, token) {
  const proxy = new URL(proxyUrl);
  const response = await fetch(new URL('/api/me', proxy), {
    headers: {
      Authorization: `Bearer ${token}`,
      Host: candidateUrl.hostname,
      'cache-control': 'no-store',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  return {
    status: response.status,
    serverDate: response.headers.get('date'),
  };
}

const staging = await checkApi(
  process.env.STAGING_PROXY_URL,
  stagingCandidate,
  exchangeBody.idToken,
);
if (staging.status !== 200) {
  throw new Error(`Staging Firebase ID token was not accepted (HTTP ${staging.status}).`);
}
const productionApi = await checkApi(
  process.env.PRODUCTION_PROXY_URL,
  productionCandidate,
  exchangeBody.idToken,
);
if (productionApi.status !== 401) {
  throw new Error(`Production API did not reject the staging Firebase ID token (HTTP ${productionApi.status}).`);
}

// Independently verify that production Firebase Admin rejects the staging
// audience. The production API request above also exercises its real middleware.
const productionAppName = 'atoll-desk-production-auth-isolation-check';
const productionApp = getApps().find((candidate) => candidate.name === productionAppName)
  || initializeApp({ projectId: productionProjectId }, productionAppName);
const productionAuth = getAuth(productionApp);
let productionRejected = false;
let productionRejectionCode = '';
try {
  await productionAuth.verifyIdToken(exchangeBody.idToken, false);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const code = typeof error === 'object' && error && 'code' in error
    ? String(error.code)
    : 'unknown';
  if (!/audience|issuer|project/i.test(message)) throw error;
  productionRejected = true;
  productionRejectionCode = code;
}
if (!productionRejected) {
  throw new Error('Production Firebase Admin unexpectedly accepted a staging Firebase ID token.');
}
const completedAt = staging.serverDate;
if (!completedAt || Number.isNaN(Date.parse(completedAt))) {
  throw new Error('Cloud Run server Date header missing; refusing to emit timestamped evidence.');
}

console.log(JSON.stringify({
  stagingProjectId,
  productionProjectId,
  syntheticStagingIdentityVerified: true,
  stagingFirebaseIdTokenAccepted: staging.status === 200,
  productionFirebaseAdminRejectedStagingToken: productionRejected,
  productionRejectionCode,
  stagingHttpStatus: staging.status,
  productionApiHttpStatus: productionApi.status,
  productionApiRejectedStagingToken: productionApi.status === 401,
  completedAt: new Date(completedAt).toISOString(),
  tokenOrSecretLogged: false,
}, null, 2));
