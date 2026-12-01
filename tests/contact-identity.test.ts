import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isDuplicateContact,
  normalizeEmailForMatch,
  normalizePhoneForMatch,
} from '../src/utils/contactIdentity.ts';

test('email matching is case-insensitive and trims whitespace', () => {
  assert.equal(normalizeEmailForMatch(' Guest@Example.com '), 'guest@example.com');
  assert.equal(normalizeEmailForMatch('not-an-email'), null);
});

test('phone matching requires explicit international country code', () => {
  assert.equal(normalizePhoneForMatch('+960 777-1234'), '9607771234');
  assert.equal(normalizePhoneForMatch('7771234'), null);
  assert.equal(normalizePhoneForMatch('+0 12345678'), null);
});

test('duplicate matching uses email or explicit international phone', () => {
  const records = [{ email: 'first@example.com', phone: '+9607771234' }];
  assert.equal(isDuplicateContact({ email: 'FIRST@example.com' }, records), true);
  assert.equal(isDuplicateContact({ phone: '+960 777 1234' }, records), true);
  assert.equal(isDuplicateContact({ phone: '7771234' }, records), false);
  assert.equal(isDuplicateContact({ email: 'new@example.com', phone: '+447700900000' }, records), false);
});
