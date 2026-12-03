import { ACTIVE_TAX_RULE_VERSION, RATE_TTL_DAYS, daysBetween, getTodayIsoDate } from '../engine/atollEngine.ts';

export interface EvidenceBackedRateCandidate {
  status: string;
  sourceTier: string;
  validFrom: string;
  validTo: string;
  collectedAt: string;
  taxRuleVersion: string;
  supplierAgreementReference: string | null;
  evidenceJson: string | null;
  verifiedAt: Date | string | null;
  verifiedByEmail: string | null;
}

export function isCurrentEvidenceBackedSupplierRate(
  rate: EvidenceBackedRateCandidate,
  today = getTodayIsoDate(),
): boolean {
  if (rate.status !== 'VERIFIED' || rate.sourceTier !== 'supplier_contract' ||
      !rate.supplierAgreementReference?.trim() || !rate.evidenceJson?.trim() ||
      !rate.verifiedAt || !rate.verifiedByEmail?.trim() || rate.taxRuleVersion !== ACTIVE_TAX_RULE_VERSION ||
      rate.validTo < today) return false;
  const ageDays = daysBetween(rate.collectedAt, today);
  if (ageDays < 0 || ageDays > RATE_TTL_DAYS) return false;
  try {
    const evidence = JSON.parse(rate.evidenceJson) as Record<string, any>;
    const now = Date.now();
    const freshWithin = (value: unknown, maxAgeMs: number) => {
      if (typeof value !== 'string') return false;
      const time = Date.parse(value);
      const age = now - time;
      return Number.isFinite(time) && age >= -5 * 60_000 && age <= maxAgeMs;
    };
    const agreement = evidence.supplierAgreement as Record<string, any>;
    const checkIn = typeof evidence.availabilityEvidence?.checkIn === 'string' ? evidence.availabilityEvidence.checkIn : '';
    const nights = Number(evidence.availabilityEvidence?.nights);
    const lastNight = checkIn && Number.isInteger(nights) && nights > 0
      ? new Date(new Date(checkIn + 'T00:00:00.000Z').getTime() + (nights - 1) * 86_400_000).toISOString().slice(0, 10)
      : '';
    return Boolean(checkIn && checkIn >= today && lastNight && checkIn >= rate.validFrom && lastNight <= rate.validTo) &&
      evidence.supplierAgreementReference === rate.supplierAgreementReference &&
      agreement?.reference === rate.supplierAgreementReference && agreement.validFrom <= rate.validFrom && agreement.validTo >= rate.validTo &&
      agreement.validFrom <= today && agreement.validTo >= today &&
      typeof agreement.sourceUrl === 'string' && agreement.sourceUrl.startsWith('https://') && freshWithin(agreement.checkedAt, 30 * 24 * 60 * 60_000) &&
      evidence.verifiedBy === rate.verifiedByEmail &&
      typeof evidence.rateEvidence?.url === 'string' && evidence.rateEvidence.url.startsWith('https://') && freshWithin(evidence.rateEvidence.checkedAt, RATE_TTL_DAYS * 24 * 60 * 60_000) &&
      typeof evidence.availabilityEvidence?.sourceUrl === 'string' && evidence.availabilityEvidence.sourceUrl.startsWith('https://') &&
      freshWithin(evidence.availabilityEvidence.checkedAt, 24 * 60 * 60_000) && evidence.availabilityEvidence.state === 'Available';
  } catch {
    return false;
  }
}
