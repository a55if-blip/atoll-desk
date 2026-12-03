import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isStayWindowCoveredByRate } from '../src/engine/atollEngine.ts';

const rate = { validFrom: '2026-12-01', validTo: '2026-12-31', today: '2026-12-03' };

test('stay-window validity accepts a future stay fully inside the rate season', () => {
  assert.equal(isStayWindowCoveredByRate({ ...rate, checkIn: '2026-12-10', nights: 5 }), true);
});

test('stay-window validity rejects past stays, season overrun and malformed dates', () => {
  assert.equal(isStayWindowCoveredByRate({ ...rate, checkIn: '2026-12-02', nights: 2 }), false);
  assert.equal(isStayWindowCoveredByRate({ ...rate, checkIn: '2026-12-30', nights: 3 }), false);
  assert.equal(isStayWindowCoveredByRate({ ...rate, checkIn: '2026-02-30', nights: 1 }), false);
  assert.equal(isStayWindowCoveredByRate({ ...rate, checkIn: '2026-12-10', nights: 0 }), false);
});

test('quote and partner entitlement paths share the stay-window invariant', () => {
  const repository = readFileSync(new URL('../src/db/commercialRepository.ts', import.meta.url), 'utf8');
  const partnerPolicy = readFileSync(new URL('../src/server/partnerEntitlementPolicy.ts', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const enquiries = readFileSync(new URL('../src/components/EnquiriesQuotesModule.tsx', import.meta.url), 'utf8');
  assert.match(repository, /isStayWindowCoveredByRate\(/);
  assert.match(partnerPolicy, /isStayWindowCoveredByRate\(/);
  assert.match(app, /isStayWindowCoveredByRate\(/);
  assert.match(enquiries, /isStayWindowCoveredByRate\(/);
});
