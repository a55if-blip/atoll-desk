import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhoneCountryConsistent } from '../src/utils/contactIdentity.ts';

test('international phone numbers must match the stated country', () => {
  assert.equal(isPhoneCountryConsistent('+447400123456', 'UK'), true);
  assert.equal(isPhoneCountryConsistent('+971501234567', 'United Arab Emirates'), true);
  assert.equal(isPhoneCountryConsistent('+919876543210', 'India'), true);
  assert.equal(isPhoneCountryConsistent('+971501234567', 'India'), false);
  assert.equal(isPhoneCountryConsistent('0501234567', 'United Arab Emirates'), false);
  assert.equal(isPhoneCountryConsistent('+447400123456', 'Unknown'), false);
});
