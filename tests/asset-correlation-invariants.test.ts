import test from 'node:test';
import assert from 'node:assert/strict';
import { runAutomatedAcceptanceSuite } from '../src/engine/atollEngine.ts';
import {
  INITIAL_PROPERTIES,
  INITIAL_RATES,
  INITIAL_AVAILABILITY,
  INITIAL_ENQUIRIES,
  INITIAL_BOTS,
  INITIAL_HEALING_INCIDENTS,
  INITIAL_JOURNALS,
  INITIAL_BOOKING_LINKS,
  INITIAL_REFUNDS,
  INITIAL_TREASURY_ACCOUNTS,
  INITIAL_BANK_FEED,
} from '../src/data/seedData.ts';

function runAcceptance(bots = INITIAL_BOTS) {
  return runAutomatedAcceptanceSuite({
    properties: INITIAL_PROPERTIES,
    rates: INITIAL_RATES,
    availability: INITIAL_AVAILABILITY,
    enquiries: INITIAL_ENQUIRIES,
    bots,
    incidents: INITIAL_HEALING_INCIDENTS,
    journals: INITIAL_JOURNALS,
    bookingLinks: INITIAL_BOOKING_LINKS,
    refunds: INITIAL_REFUNDS,
    treasuryAccounts: INITIAL_TREASURY_ACCOUNTS,
    bankFeed: INITIAL_BANK_FEED,
  });
}

test('acceptance registry asserts the independent stay-window clock', () => {
  const invariant = runAcceptance().find((result) => result.id === 16);
  assert.ok(invariant, 'stay-window invariant is registered');
  assert.equal(invariant.passed, true);
});

test('finance authorization invariant tests policy rather than a fixed bot fixture count', () => {
  const invariant = runAcceptance(INITIAL_BOTS.slice(0, 3)).find((result) => result.id === 15);
  assert.ok(invariant, 'finance authorization invariant is registered');
  assert.equal(invariant.passed, true);
  const unsafeBots = INITIAL_BOTS.slice(0, 3).map((bot, index) => ({
    ...bot,
    canAuthorizeFunds: index === 1,
  }));
  assert.equal(runAcceptance(unsafeBots).find((result) => result.id === 15)?.passed, false);
});
