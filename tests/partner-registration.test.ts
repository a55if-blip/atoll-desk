import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPartnerRegistrationRows,
  validatePartnerRegistration,
  validatePartnerProfileUpdate,
  type PartnerRegistrationIdentity,
  type PartnerRegistrationInput,
} from '../src/server/partnerRegistration.ts';

const validInput: PartnerRegistrationInput = {
  displayName: ' Island Travel Partners ',
  slug: 'island-travel',
  whatsappE164: '+9607000000',
};

const identity: PartnerRegistrationIdentity = {
  uid: 'firebase-uid-partner-001',
  email: 'Owner@IslandTravel.mv',
  userId: 42,
};

function validated() {
  return validatePartnerRegistration(validInput, 'atolldesk.xyz');
}

test('valid partner registration trims the business name and derives its Atoll Desk hostname', () => {
  assert.deepEqual(validated(), {
    displayName: 'Island Travel Partners',
    slug: 'island-travel',
    hostname: 'island-travel.atolldesk.xyz',
    whatsappE164: '+9607000000',
  });
});

test('partner registration rejects malformed, uppercase and reserved slugs', () => {
  for (const slug of ['ab', 'Island-Travel', '-island', 'island-', 'two words', 'admin', 'api', 'www', 'x'.repeat(51)]) {
    assert.throws(
      () => validatePartnerRegistration({ ...validInput, slug }, 'atolldesk.xyz'),
      (error: unknown) => error instanceof Error && error.message === 'INVALID_PARTNER_SLUG',
      slug,
    );
  }
});

test('partner registration enforces business name bounds', () => {
  for (const displayName of ['', 'A', 'x'.repeat(121)]) {
    assert.throws(
      () => validatePartnerRegistration({ ...validInput, displayName }, 'atolldesk.xyz'),
      (error: unknown) => error instanceof Error && error.message === 'INVALID_PARTNER_DISPLAY_NAME',
    );
  }
});

test('partner registration requires an E.164 WhatsApp number', () => {
  for (const whatsappE164 of ['9607000000', '+0607000000', '+9607000', '+9607000000000000', '+960 7000000', '']) {
    assert.throws(
      () => validatePartnerRegistration({ ...validInput, whatsappE164 }, 'atolldesk.xyz'),
      (error: unknown) => error instanceof Error && error.message === 'INVALID_PARTNER_WHATSAPP',
    );
  }
});

test('partner registration rejects invalid or path-injected base domains', () => {
  const tooLongBaseDomain = ['a'.repeat(63), 'b'.repeat(63), 'c'.repeat(63), 'd'.repeat(60)].join('.');
  for (const baseDomain of ['', 'https://atolldesk.xyz', 'atolldesk.xyz/path', 'not a host', '127.0.0.1', tooLongBaseDomain]) {
    assert.throws(
      () => validatePartnerRegistration(validInput, baseDomain),
      (error: unknown) => error instanceof Error && error.message === 'INVALID_PARTNER_BASE_DOMAIN',
    );
  }
});

test('registration row builder creates a pending tenant, unverified subdomain and first admin atomically', () => {
  const rows = buildPartnerRegistrationRows({
    registration: validated(),
    identity,
    now: new Date('2026-12-03T08:00:00.000Z'),
    idFactory: (() => {
      let n = 0;
      return () => `generated-${++n}`;
    })(),
  });

  assert.deepEqual(rows.tenant, {
    id: 'tenant-generated-1',
    slug: 'island-travel',
    displayName: 'Island Travel Partners',
    tenantType: 'partner',
    status: 'pending_setup',
    registeredByUid: 'firebase-uid-partner-001',
    createdAt: new Date('2026-12-03T08:00:00.000Z'),
    updatedAt: new Date('2026-12-03T08:00:00.000Z'),
  });
  assert.deepEqual(rows.domain, {
    id: 'generated-2', tenantId: 'tenant-generated-1', hostname: 'island-travel.atolldesk.xyz',
    domainType: 'partner_subdomain', isPrimary: true, verifiedAt: null,
  });
  assert.deepEqual(rows.membership, {
    id: 'generated-3', tenantId: 'tenant-generated-1', email: 'owner@islandtravel.mv', userId: 42,
    role: 'partner_admin', status: 'active', createdAt: new Date('2026-12-03T08:00:00.000Z'),
    updatedAt: new Date('2026-12-03T08:00:00.000Z'),
  });
  assert.deepEqual(rows.contact, {
    id: 'generated-4', tenantId: 'tenant-generated-1', channel: 'whatsapp', identifier: '+9607000000',
    isPrimary: true, verifiedAt: null,
  });
  assert.equal(rows.audit.id, 'generated-5');
  assert.equal(rows.audit.tenantId, 'tenant-generated-1');
  assert.equal(rows.audit.actorEmail, 'owner@islandtravel.mv');
  assert.equal(rows.audit.action, 'partner.self_registered');
  assert.equal(rows.audit.targetId, 'tenant-generated-1');
  assert.deepEqual(JSON.parse(rows.audit.detailsJson), {
    displayName: 'Island Travel Partners', slug: 'island-travel',
    hostname: 'island-travel.atolldesk.xyz', contactChannel: 'whatsapp',
  });
  assert.equal('tenantCommissionTerms' in rows, false);
  assert.equal('propertyEntitlements' in rows, false);
});

test('registration row builder rejects missing verified identity attributes', () => {
  assert.throws(() => buildPartnerRegistrationRows({
    registration: validated(), identity: { ...identity, uid: '' }, now: new Date(), idFactory: () => 'id',
  }), /INVALID_PARTNER_IDENTITY/);
  assert.throws(() => buildPartnerRegistrationRows({
    registration: validated(), identity: { ...identity, email: '' }, now: new Date(), idFactory: () => 'id',
  }), /INVALID_PARTNER_IDENTITY/);
  assert.throws(() => buildPartnerRegistrationRows({
    registration: validated(), identity: { ...identity, userId: 0 }, now: new Date(), idFactory: () => 'id',
  }), /INVALID_PARTNER_IDENTITY/);
});


test('pending partner profile updates accept only display name and E.164 WhatsApp number', () => {
  assert.deepEqual(validatePartnerProfileUpdate({
    displayName: 'Island Travel Group', whatsappE164: '+9607111222', tenantId: 'ignored', status: 'active',
  }), { displayName: 'Island Travel Group', whatsappE164: '+9607111222' });
  assert.deepEqual(validatePartnerProfileUpdate({ displayName: ' Island Travel ' }), { displayName: 'Island Travel' });
  assert.deepEqual(validatePartnerProfileUpdate({ whatsappE164: '+9607111222' }), { whatsappE164: '+9607111222' });
});

test('pending partner profile updates reject unknown-only, empty and invalid fields', () => {
  for (const input of [null, [], {}, { tenantId: 'tenant-other' }, { status: 'active' }, { displayName: 'X' }, { whatsappE164: '9607111222' }]) {
    assert.throws(() => validatePartnerProfileUpdate(input));
  }
});
