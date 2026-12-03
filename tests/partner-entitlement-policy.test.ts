import test from 'node:test';
import assert from 'node:assert/strict';
import { isCurrentEvidenceBackedSupplierRate } from '../src/server/partnerEntitlementPolicy.ts';

const today = '2026-12-03';
const goodRate = {
  status: 'VERIFIED',
  sourceTier: 'supplier_contract',
  validFrom: '2026-11-01',
  validTo: '2027-03-31',
  collectedAt: '2026-12-02',
  taxRuleVersion: 'MV-TAX-2025-V1',
  supplierAgreementReference: 'SUPPLIER-2026-01',
  evidenceJson: JSON.stringify({
    supplierAgreementReference: 'SUPPLIER-2026-01',
    rateEvidence: { url: 'https://supplier.example/rates', checkedAt: new Date().toISOString() },
    availabilityEvidence: { sourceUrl: 'https://supplier.example/availability', checkedAt: new Date().toISOString(), state: 'Available', checkIn: '2026-12-10', nights: 5 },
    supplierAgreement: { reference: 'SUPPLIER-2026-01', validFrom: '2026-01-01', validTo: '2027-12-31', sourceUrl: 'https://supplier.example/contract.pdf', checkedAt: new Date().toISOString() },
    verifiedBy: 'abc@atolldesk.xyz',
  }),
  verifiedAt: new Date('2026-12-02T10:00:00Z'),
  verifiedByEmail: 'abc@atolldesk.xyz',
};

test('current supplier contract rate with complete evidence permits entitlement', () => {
  assert.equal(isCurrentEvidenceBackedSupplierRate(goodRate, today), true);
});

test('future-season rate can grant access when current supplier and stay availability evidence are fresh', () => {
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, validFrom: '2027-01-01', validTo: '2027-12-31' }, today), false);
  const futureEvidence = JSON.parse(goodRate.evidenceJson);
  futureEvidence.availabilityEvidence.checkIn = '2027-01-10';
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, validFrom: '2027-01-01', validTo: '2027-12-31', evidenceJson: JSON.stringify(futureEvidence) }, today), true);
});

test('seeded rate without supplier agreement evidence cannot grant entitlement', () => {
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, supplierAgreementReference: null, evidenceJson: null, verifiedAt: null, verifiedByEmail: null }, today), false);
});

test('stale, blocked or wrong-tax-version rates cannot grant entitlement', () => {
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, collectedAt: '2026-11-18' }, today), false);
  const staleEvidence = JSON.parse(goodRate.evidenceJson);
  staleEvidence.rateEvidence.checkedAt = '2026-11-18T00:00:00.000Z';
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, evidenceJson: JSON.stringify(staleEvidence) }, today), false);
  const staleAvailability = JSON.parse(goodRate.evidenceJson);
  staleAvailability.availabilityEvidence.checkedAt = '2026-12-01T00:00:00.000Z';
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, evidenceJson: JSON.stringify(staleAvailability) }, today), false);
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, status: 'BLOCKED_UNVERIFIED_RATE' }, today), false);
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, taxRuleVersion: 'MV-TAX-2024-V1' }, today), false);
});

test('invalid or non-available evidence cannot grant entitlement', () => {
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, evidenceJson: '{' }, today), false);
  assert.equal(isCurrentEvidenceBackedSupplierRate({ ...goodRate, evidenceJson: JSON.stringify({
    supplierAgreementReference: 'SUPPLIER-2026-01',
    rateEvidence: { url: 'https://supplier.example/rates', checkedAt: new Date().toISOString() },
    availabilityEvidence: { sourceUrl: 'https://supplier.example/availability', checkedAt: new Date().toISOString(), state: 'Stop Sale' },
    supplierAgreement: { reference: 'SUPPLIER-2026-01', validFrom: '2026-01-01', validTo: '2027-12-31', sourceUrl: 'https://supplier.example/contract.pdf', checkedAt: new Date().toISOString() },
    verifiedBy: 'abc@atolldesk.xyz',
  }) }, today), false);
});

test('past check-in dates cannot grant entitlement even when availability evidence was checked recently', () => {
  const pastStay = JSON.parse(goodRate.evidenceJson);
  pastStay.availabilityEvidence.checkIn = '2026-12-02';
  pastStay.availabilityEvidence.checkedAt = new Date().toISOString();
  assert.equal(isCurrentEvidenceBackedSupplierRate({
    ...goodRate,
    collectedAt: today,
    evidenceJson: JSON.stringify(pastStay),
  }, today), false);
});
