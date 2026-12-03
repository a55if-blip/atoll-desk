import test from 'node:test';
import assert from 'node:assert/strict';
import { centsToUsd, toCents } from '../src/utils/money.ts';
import { calculateCompetitiveMarginFloorQuote, calculateMaldivesStayQuote, validateJournalLines } from '../src/engine/atollEngine.ts';
import type { Property } from '../src/types/atoll.ts';
import { validateBalancedJournalLines } from '../src/db/financeRepository.ts';

test('USD conversion uses integer cents and normalizes binary representation noise', () => {
  assert.equal(toCents(0.1), 10);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(centsToUsd(12345), 123.45);
});

test('sub-cent journal amounts are rejected rather than accepted by a tolerance band', () => {
  assert.equal(toCents(0.005), null);
  const result = validateJournalLines([
    { accountCode: '1010', description: 'debit', debitUsd: 10.005, creditUsd: 0 },
    { accountCode: '3010', description: 'credit', debitUsd: 0, creditUsd: 10 },
  ]);
  assert.equal(result.valid, false);
});

test('journal balancing compares exact integer-cent totals', () => {
  assert.equal(validateJournalLines([
    { accountCode: '1010', description: 'debit', debitUsd: 0.1 + 0.2, creditUsd: 0 },
    { accountCode: '3010', description: 'credit', debitUsd: 0, creditUsd: 0.3 },
  ]).valid, true);
  assert.equal(validateJournalLines([
    { accountCode: '1010', description: 'debit', debitUsd: 10.01, creditUsd: 0 },
    { accountCode: '3010', description: 'credit', debitUsd: 0, creditUsd: 10 },
  ]).valid, false);
});


test('persistent finance repository uses the same exact-cent journal balance rule', () => {
  assert.equal(validateBalancedJournalLines([
    { accountCode: '1010', description: 'debit', debitUsd: 0.1 + 0.2, creditUsd: 0 },
    { accountCode: '3010', description: 'credit', debitUsd: 0, creditUsd: 0.3 },
  ]).valid, true);
  assert.equal(validateBalancedJournalLines([
    { accountCode: '1010', description: 'debit', debitUsd: 10.005, creditUsd: 0 },
    { accountCode: '3010', description: 'credit', debitUsd: 0, creditUsd: 10 },
  ]).valid, false);
  assert.equal(validateBalancedJournalLines([
    { accountCode: '1010', description: 'debit', debitUsd: 10.01, creditUsd: 0 },
    { accountCode: '3010', description: 'credit', debitUsd: 0, creditUsd: 10 },
  ]).valid, false);
});


test('stay tax, transfer and commission totals are accumulated in integer cents', () => {
  const property = {
    kind: 'resort',
    greenTaxPerPaxNightUsd: 12,
    transferReturnAdultUsd: 0,
    transferReturnChildUsd: 0,
    defaultCommissionPct: 14,
  } as unknown as Property;
  const quote = calculateMaldivesStayQuote({
    property,
    nightlyBaseUsd: 0.1,
    mealPlan: 'BB',
    mealSupplementPerPaxNightUsd: 0.1,
    nights: 3,
    adults: 2,
    children: 0,
  });
  assert.equal(quote.baseRoomSubtotalUsd, 0.3);
  assert.equal(quote.mealPlanSubtotalUsd, 0.6);
  assert.equal(quote.serviceChargeUsd, 0.09);
  assert.equal(quote.tgstUsd, 0.17);
  assert.equal(quote.greenTaxUsd, 72);
  assert.equal(quote.guestTotalUsd, 73.16);
  assert.equal(quote.agencyCommissionUsd, 0.04);
  assert.equal(quote.supplierNetUsd, 73.12);
});

test('competitive margin-floor pricing uses integer cents for all monetary values', () => {
  const quote = calculateCompetitiveMarginFloorQuote({
    lowestComparableUsd: 0.3,
    supplierCostUsd: 0.2,
    minimumMarginUsd: 0.1,
    applyNinePctBenchmark: true,
  });
  assert.equal(quote.ninePercentTargetUsd, 0.27);
  assert.equal(quote.floorPriceUsd, 0.3);
  assert.equal(quote.finalQuoteUsd, 0.3);
  assert.equal(quote.effectiveMarginUsd, 0.1);
  assert.equal(quote.floorTriggered, true);
});
