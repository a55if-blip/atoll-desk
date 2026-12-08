import test from 'node:test';
import assert from 'node:assert/strict';
import express, { type RequestHandler } from 'express';
import type { AddressInfo } from 'node:net';
import { registerPartnerRegistrationRoutes } from '../src/server/partnerRegistrationRoutes.ts';

const identity = { uid: 'verified-firebase-uid', email: 'owner@partner.mv', email_verified: true };
const dbUser = { id: 72, uid: identity.uid, email: identity.email, displayName: 'Partner Owner', photoUrl: null };
const pendingRegistration = {
  tenant: { id: 'tenant-uuid-1', slug: 'island-travel', displayName: 'Island Travel', status: 'pending_setup' },
  workspace: { hostname: 'island-travel.atolldesk.xyz', verifiedAt: null },
  contact: { whatsappE164: '+9607000000' },
  nextSteps: [
    { id: 'domain', status: 'pending' },
    { id: 'commercial', status: 'pending' },
    { id: 'inventory', status: 'pending' },
  ],
};

function auth(options: { authenticated?: boolean; verified?: boolean } = {}): RequestHandler {
  return (req, res, next) => {
    if (options.authenticated === false || req.headers.authorization !== 'Bearer verified-test-token') {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    Object.assign(req, {
      user: { ...identity, email_verified: options.verified !== false },
      dbUser,
    });
    next();
  };
}

async function send(options: {
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  body?: unknown;
  authorization?: string | null;
  verified?: boolean;
  createRegistration?: (input: any) => Promise<any>;
  getRegistration?: (identity: any) => Promise<any>;
  updateRegistration?: (identity: any, input: any) => Promise<any>;
  isRegistrationHost?: (host: string) => boolean;
}): Promise<Response> {
  const app = express();
  app.use(express.json());
  registerPartnerRegistrationRoutes(app, {
    requireAuth: auth({ authenticated: options.authorization !== null, verified: options.verified }),
    createRegistration: options.createRegistration ?? (async () => pendingRegistration),
    getRegistration: options.getRegistration ?? (async () => null),
    updateRegistration: options.updateRegistration ?? (async () => pendingRegistration),
    isRegistrationHost: options.isRegistrationHost ?? (() => true),
  });
  const server = app.listen(0);
  try {
    const address = server.address() as AddressInfo;
    const headers: Record<string, string> = {};
    if (options.authorization !== null) headers.authorization = options.authorization ?? 'Bearer verified-test-token';
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    return await fetch(`http://127.0.0.1:${address.port}${options.path}`, {
      method: options.method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('partner registration rejects unauthenticated requests before repository calls', async () => {
  let calls = 0;
  const response = await send({
    method: 'POST', path: '/api/partners/register', authorization: null,
    createRegistration: async () => { calls += 1; return pendingRegistration; },
  });
  assert.equal(response.status, 401);
  assert.equal(calls, 0);
});

test('partner registration rejects unverified identities', async () => {
  let calls = 0;
  const response = await send({
    method: 'POST', path: '/api/partners/register', verified: false,
    body: { displayName: 'Island Travel', slug: 'island-travel', whatsappE164: '+9607000000' },
    createRegistration: async () => { calls += 1; return pendingRegistration; },
  });
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test('verified partner can create a pending workspace using identity from the token', async () => {
  let captured: any;
  const response = await send({
    method: 'POST', path: '/api/partners/register',
    body: {
      displayName: 'Island Travel', slug: 'island-travel', whatsappE164: '+9607000000',
      adminEmail: 'attacker@example.com', userId: 999, tenantId: 'tenant-victim', hostname: 'victim.example.com',
      role: 'platform_superuser', status: 'active', contractReference: 'pretend-signed', platformSharePct: 100,
    },
    createRegistration: async (input) => { captured = input; return pendingRegistration; },
  });
  assert.equal(response.status, 201);
  assert.deepEqual(captured.identity, { uid: identity.uid, email: identity.email, userId: dbUser.id });
  assert.deepEqual(captured.registration, {
    displayName: 'Island Travel', slug: 'island-travel', hostname: 'island-travel.atolldesk.xyz', whatsappE164: '+9607000000',
  });
  const body = await response.json() as any;
  assert.equal(body.registered, true);
  assert.equal(body.tenant.status, 'pending_setup');
  assert.equal(body.workspace.verifiedAt, null);
});

test('partner registration validates submitted business details before repository calls', async () => {
  let calls = 0;
  const response = await send({
    method: 'POST', path: '/api/partners/register',
    body: { displayName: 'X', slug: 'bad slug', whatsappE164: '9607000000' },
    createRegistration: async () => { calls += 1; return pendingRegistration; },
  });
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test('partner registration maps uniqueness conflicts to a generic 409 response', async () => {
  const response = await send({
    method: 'POST', path: '/api/partners/register',
    body: { displayName: 'Island Travel', slug: 'island-travel', whatsappE164: '+9607000000' },
    createRegistration: async () => { throw { code: '23505' }; },
  });
  assert.equal(response.status, 409);
  const body = await response.text();
  assert.match(body, /workspace details are unavailable/i);
  assert.doesNotMatch(body, /victim|owner@partner/);
});

test('onboarding status is looked up by verified Firebase UID, not client tenant id', async () => {
  let queriedIdentity: any;
  const response = await send({
    method: 'GET', path: '/api/partners/onboarding?tenantId=tenant-victim',
    getRegistration: async (value) => { queriedIdentity = value; return pendingRegistration; },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(queriedIdentity, { uid: identity.uid, email: identity.email, userId: dbUser.id });
  const body = await response.json() as any;
  assert.equal(body.registered, true);
  assert.equal(body.tenant.id, 'tenant-uuid-1');
});

test('unregistered verified identity receives an empty onboarding state', async () => {
  const response = await send({ method: 'GET', path: '/api/partners/onboarding' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { registered: false });
});

test('pending first administrator can update only allowed profile fields by UID', async () => {
  let updateUid = '';
  let updateInput: any;
  const response = await send({
    method: 'PATCH', path: '/api/partners/onboarding',
    body: {
      displayName: 'Island Travel Group', whatsappE164: '+9607111222',
      tenantId: 'tenant-victim', registeredByUid: 'victim-uid', status: 'active', hostname: 'evil.example.com',
      commissionTerms: { partnerSharePct: 0, platformSharePct: 100 },
    },
    updateRegistration: async (uid, input) => { updateUid = uid; updateInput = input; return pendingRegistration; },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(updateUid, { uid: identity.uid, email: identity.email, userId: dbUser.id });
  assert.deepEqual(updateInput, { displayName: 'Island Travel Group', whatsappE164: '+9607111222' });
  assert.equal((await response.json() as any).tenant.status, 'pending_setup');
});

test('profile update rejects an empty or invalid change set', async () => {
  let calls = 0;
  const response = await send({
    method: 'PATCH', path: '/api/partners/onboarding', body: { status: 'active', tenantId: 'tenant-other' },
    updateRegistration: async () => { calls += 1; return pendingRegistration; },
  });
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test('profile update hides tenants not owned by the authenticated identity', async () => {
  const response = await send({
    method: 'PATCH', path: '/api/partners/onboarding', body: { displayName: 'Changed Name' },
    updateRegistration: async () => null,
  });
  assert.equal(response.status, 404);
});


test('partner registration endpoints reject requests from unapproved hostnames', async () => {
  let calls = 0;
  const response = await send({
    method: 'POST', path: '/api/partners/register',
    body: { displayName: 'Island Travel', slug: 'island-travel', whatsappE164: '+9607000000' },
    isRegistrationHost: () => false,
    createRegistration: async () => { calls += 1; return pendingRegistration; },
  });
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});
