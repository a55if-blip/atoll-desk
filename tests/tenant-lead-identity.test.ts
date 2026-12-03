import test from 'node:test';
import assert from 'node:assert/strict';
import { createTenantLeadIdentityHashes } from '../src/server/tenantLeadIdentity.ts';

const source = {
  rawPhone: '+960 777-1234', rawEmail: 'guest@example.com', country: 'Maldives',
  firstName: 'Guest', resortCode: 'OOR', checkIn: '2027-02-05', checkOut: '2027-02-12',
  villaType: 'Grand Water Villa',
};

test('tenant lead identity HMACs are stable for the same secret and source', () => {
  const a = createTenantLeadIdentityHashes(source, 'a'.repeat(40));
  const b = createTenantLeadIdentityHashes(source, 'a'.repeat(40));
  assert.deepEqual(a, b);
  assert.match(a.contactHash, /^[a-f0-9]{64}$/);
  assert.match(a.dedupeKey, /^[a-f0-9]{64}$/);
});

test('tenant lead identity HMACs are keyed and do not expose contact material', () => {
  const a = createTenantLeadIdentityHashes(source, 'a'.repeat(40));
  const b = createTenantLeadIdentityHashes(source, 'b'.repeat(40));
  assert.notEqual(a.contactHash, b.contactHash);
  assert.notEqual(a.dedupeKey, b.dedupeKey);
  assert.ok(!a.contactHash.includes('7771234'));
  assert.ok(!a.contactHash.includes('guest@example.com'));
});

test('tenant lead identity fails closed without a sufficiently long secret', () => {
  assert.throws(() => createTenantLeadIdentityHashes(source, ''), /CONTACT_HASH_SECRET_REQUIRED/);
  assert.throws(() => createTenantLeadIdentityHashes(source, 'short'), /CONTACT_HASH_SECRET_REQUIRED/);
});