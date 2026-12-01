import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptLeadContact, encryptLeadContact, parseLeadContactKeyring,
} from '../src/server/tenantLeadContactCrypto.ts';

const key = Buffer.alloc(32, 7).toString('base64');
const key2 = Buffer.alloc(32, 9).toString('base64');

test('lead contact keyring validates 256-bit keys and the active key ID', () => {
  const parsed = parseLeadContactKeyring(JSON.stringify({ v1: key, v2: key2 }), 'v2');
  assert.equal(parsed.activeKeyId, 'v2');
  assert.equal(parsed.keyring.v2.length, 32);
  assert.throws(() => parseLeadContactKeyring('', 'v1'), /KEYRING_REQUIRED/);
  assert.throws(() => parseLeadContactKeyring(JSON.stringify({ v1: 'short' }), 'v1'), /KEYRING_INVALID/);
  assert.throws(() => parseLeadContactKeyring(JSON.stringify({ v1: key }), 'missing'), /ACTIVE_KEY_MISSING/);
});

test('lead phone and email are AES-256-GCM encrypted and authenticated to tenant and lead IDs', () => {
  const { keyring, activeKeyId } = parseLeadContactKeyring(JSON.stringify({ v1: key }), 'v1');
  const contact = { phone: '+9609633388', email: 'guest@example.com' };
  const aad = 'tenant-a:lead-1';
  const encrypted = encryptLeadContact(contact, keyring, activeKeyId, aad);
  assert.ok(!encrypted.contactCiphertext.includes(contact.phone));
  assert.ok(!encrypted.contactCiphertext.includes(contact.email));
  assert.deepEqual(decryptLeadContact(encrypted, keyring, aad), contact);
  assert.throws(() => decryptLeadContact(encrypted, keyring, 'tenant-b:lead-1'));
  assert.throws(() => decryptLeadContact({ ...encrypted, contactCiphertext: Buffer.from('tampered').toString('base64') }, keyring, aad));
});

test('old contact encryption keys remain decryptable during staged key rotation', () => {
  const oldRing = parseLeadContactKeyring(JSON.stringify({ v1: key }), 'v1');
  const newRing = parseLeadContactKeyring(JSON.stringify({ v1: key, v2: key2 }), 'v2');
  const encryptedOld = encryptLeadContact({ phone: '+9609633388', email: '' }, oldRing.keyring, 'v1', 'tenant-a:lead-1');
  const encryptedNew = encryptLeadContact({ phone: '+9607770000', email: '' }, newRing.keyring, 'v2', 'tenant-a:lead-2');
  assert.equal(decryptLeadContact(encryptedOld, newRing.keyring, 'tenant-a:lead-1').phone, '+9609633388');
  assert.equal(decryptLeadContact(encryptedNew, newRing.keyring, 'tenant-a:lead-2').phone, '+9607770000');
});
