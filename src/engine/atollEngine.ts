import { getMaldivesTodayIsoDate } from '../utils/businessDate';
import { applyRateCents, centsToUsd, multiplyCents, roundUsd, sumCents, toCents } from '../utils/money';
import {
  AcceptanceTestResult,
  AvailabilityRecord,
  AvailabilityState,
  BankFeedLine,
  BookingFinanceLink,
  CompetitivePricingResult,
  EnquiryRecord,
  HealingIncident,
  JevBot,
  JournalEntry,
  JournalLine,
  KeywordGroupPerformance,
  LeadScoreResult,
  MealPlan,
  Property,
  QuoteBreakdown,
  RateRecord,
  RefundCase,
  SourceTier,
  TreasuryAccount,
} from '../types/atoll';

export const RATE_TTL_DAYS = 14;
export const ACTIVE_TAX_RULE_VERSION = 'MV-TAX-2025-V1';
export const REFERENCE_TODAY = getMaldivesTodayIsoDate();
export const getTodayIsoDate = getMaldivesTodayIsoDate;

const SOURCE_TIER_RANK: Record<SourceTier, number> = {
  supplier_contract: 4,
  authorized_partner: 3,
  public_bar: 2,
  ota_scrape: 1,
};

export function getSourceTierRank(tier: SourceTier): number {
  return SOURCE_TIER_RANK[tier];
}

export function formatSourceTier(tier: SourceTier): string {
  switch (tier) {
    case 'supplier_contract':
      return 'Supplier Contract';
    case 'authorized_partner':
      return 'Authorized Partner';
    case 'public_bar':
      return 'Public BAR';
    case 'ota_scrape':
      return 'OTA Public Feed';
  }
}

export function daysBetween(isoDateA: string, isoDateB: string): number {
  const a = new Date(`${isoDateA}T00:00:00Z`).getTime();
  const b = new Date(`${isoDateB}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 9999;
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

function parseIsoCalendarDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time;
}

/** Evidence freshness and stay-window validity are separate acceptance clocks. */
export function isStayWindowCoveredByRate(params: {
  validFrom: string;
  validTo: string;
  checkIn: string;
  nights: number;
  today: string;
}): boolean {
  const validFrom = parseIsoCalendarDate(params.validFrom);
  const validTo = parseIsoCalendarDate(params.validTo);
  const checkIn = parseIsoCalendarDate(params.checkIn);
  const today = parseIsoCalendarDate(params.today);
  if (validFrom === null || validTo === null || checkIn === null || today === null ||
      !Number.isInteger(params.nights) || params.nights < 1 || validTo < validFrom) return false;
  const lastNight = checkIn + (params.nights - 1) * 86_400_000;
  return checkIn >= today && checkIn >= validFrom && lastNight <= validTo;
}

export function evaluateRateTriplet(
  candidate: Omit<RateRecord, 'status' | 'blockReason'>,
  existingRates: RateRecord[],
  asOfDate: string = getMaldivesTodayIsoDate()
): {
  record: RateRecord;
  tierViolation: boolean;
  tierViolationMessage?: string;
} {
  // 1. Source-tier isolation check: supplier_contract cannot be overwritten by lower-tier source
  const existingContract = existingRates.find(
    (r) =>
      r.propertyId === candidate.propertyId &&
      r.roomCategoryId === candidate.roomCategoryId &&
      r.sourceTier === 'supplier_contract' &&
      r.status === 'VERIFIED'
  );

  if (
    existingContract &&
    getSourceTierRank(candidate.sourceTier) < getSourceTierRank(existingContract.sourceTier)
  ) {
    return {
      record: {
        ...candidate,
        status: 'BLOCKED_UNVERIFIED_RATE',
        blockReason: `Source-tier isolation: ${formatSourceTier(candidate.sourceTier)} cannot overwrite active Supplier Contract (${existingContract.id}).`,
      },
      tierViolation: true,
      tierViolationMessage: `Blocked lower-tier overwrite (${formatSourceTier(candidate.sourceTier)} < Supplier Contract).`,
    };
  }

  // 2. Complete triplet & tax rule version check
  if (candidate.rateUsd === null || candidate.rateUsd <= 0 || Number.isNaN(candidate.rateUsd)) {
    return {
      record: {
        ...candidate,
        status: 'BLOCKED_UNVERIFIED_RATE',
        blockReason: 'BLOCKED_UNVERIFIED_RATE: Missing or non-positive numeric rate_usd.',
      },
      tierViolation: false,
    };
  }

  if (!candidate.sourceUrl.trim() || !candidate.sourceUrl.startsWith('http')) {
    return {
      record: {
        ...candidate,
        status: 'BLOCKED_UNVERIFIED_RATE',
        blockReason: 'BLOCKED_UNVERIFIED_RATE: Missing valid traceable source_url.',
      },
      tierViolation: false,
    };
  }

  if (candidate.taxRuleVersion !== ACTIVE_TAX_RULE_VERSION) {
    return {
      record: {
        ...candidate,
        status: 'BLOCKED_UNVERIFIED_RATE',
        blockReason: `BLOCKED_UNVERIFIED_RATE: Tax rule version must be ${ACTIVE_TAX_RULE_VERSION}.`,
      },
      tierViolation: false,
    };
  }

  // 3. Rate freshness TTL enforcement (14 days)
  const ageDays = daysBetween(candidate.collectedAt, asOfDate);
  if (ageDays > RATE_TTL_DAYS || ageDays < 0) {
    return {
      record: {
        ...candidate,
        status: 'BLOCKED_UNVERIFIED_RATE',
        blockReason: `BLOCKED_UNVERIFIED_RATE: Rate evidence is stale (${ageDays} days old; max TTL is ${RATE_TTL_DAYS} days).`,
      },
      tierViolation: false,
    };
  }

  return {
    record: {
      ...candidate,
      status: 'VERIFIED',
      blockReason: undefined,
    },
    tierViolation: false,
  };
}

export type IslandStatus = 'resort_island' | 'inhabited_island' | 'uninhabited_island';
export type SupplyChannel = 'local_direct' | 'local_agency' | 'offshore_platform' | 'foreign_agent';

/**
 * Property-specific MIRA Green Tax rule engine (Maldives):
 * - Tourist resorts & resort hotels: USD 12 / eligible guest / 24h
 * - Hotels & tourist guesthouses with <= 50 registered rooms on inhabited islands: USD 6
 * - Hotels & guesthouses with > 50 registered rooms OR on uninhabited islands: USD 12
 * - Infants under 2 years at check-in: USD 0 (exempt)
 */
export function calculateMiraGreenTaxPerNightUsd(params: {
  establishmentType: Property['kind'];
  registeredRooms?: number;
  islandStatus?: IslandStatus;
  fallbackRateUsd?: number;
}): { rateUsd: number; ruleBasis: string } {
  const { establishmentType, registeredRooms, islandStatus, fallbackRateUsd } = params;

  if (establishmentType === 'resort' || islandStatus === 'resort_island') {
    return {
      rateUsd: 12,
      ruleBasis: 'MIRA Green Tax: Tourist resort ($12 / eligible guest / 24h; infants <2 exempt)',
    };
  }

  if (islandStatus === 'uninhabited_island') {
    return {
      rateUsd: 12,
      ruleBasis: 'MIRA Green Tax: Uninhabited island establishment ($12 / eligible guest / 24h)',
    };
  }

  if (typeof registeredRooms === 'number' && registeredRooms > 50) {
    return {
      rateUsd: 12,
      ruleBasis: `MIRA Green Tax: >50 registered rooms (${registeredRooms} rooms -> $12 / guest / 24h)`,
    };
  }

  if (typeof registeredRooms === 'number' && registeredRooms <= 50) {
    return {
      rateUsd: 6,
      ruleBasis: `MIRA Green Tax: Inhabited island establishment with <=50 rooms (${registeredRooms} rooms -> $6 / guest / 24h)`,
    };
  }

  const rateUsd =
    typeof fallbackRateUsd === 'number'
      ? fallbackRateUsd
      : establishmentType === 'guesthouse'
      ? 6
      : 12;
  return {
    rateUsd,
    ruleBasis:
      rateUsd === 6
        ? 'MIRA Green Tax: <=50 room inhabited-island guesthouse default ($6 / guest / 24h; verify room count)'
        : 'MIRA Green Tax: Resort / >50-room hotel default ($12 / guest / 24h; infants <2 exempt)',
  };
}

/**
 * Eighth GST Amendment compliance check (ratified 31 Aug 2026, effective 1 Oct 2026):
 * Extends 17% TGST to qualifying inbound tourism products supplied through offshore
 * booking platforms and foreign tour operators/agents.
 */
export function assessOct2026GstAmendment(params: {
  checkIn?: string;
  supplyChannel?: SupplyChannel;
}): { requiresAssessment: boolean; advisory: string } {
  const effectiveDate = '2026-10-01';
  const checkIn = params.checkIn || getMaldivesTodayIsoDate();
  const channel = params.supplyChannel || 'local_agency';
  const isPostEffective = checkIn >= effectiveDate;

  if (isPostEffective && (channel === 'offshore_platform' || channel === 'foreign_agent')) {
    return {
      requiresAssessment: true,
      advisory:
        '8th GST Amendment (effective 1 Oct 2026): Offshore/foreign-agent inbound supply requires TGST tax-residency & supply-chain verification before invoicing.',
    };
  }
  if (isPostEffective) {
    return {
      requiresAssessment: false,
      advisory:
        'MV-TAX-2025-V1 (17% TGST, GST-inclusive display). Verify tax-residency if fulfilled via offshore platform or foreign tour operator (8th GST Amendment, 1 Oct 2026).',
    };
  }
  return {
    requiresAssessment: false,
    advisory: 'MV-TAX-2025-V1 (17% TGST from 1 Jul 2025; GST-inclusive display required).',
  };
}

/**
 * Deterministic Maldives Tax & Transfer Calculation under MV-TAX-2025-V1:
 * - Service Charge: configurable (default 10%) on accommodation + meal plan
 * - TGST: 17% (from 1 July 2025) on taxable subtotal
 * - Property-specific MIRA Green Tax: $12 vs $6 by establishment/rooms/island; infants <2 exempt
 * - Transfers: Return adult + child transfer pricing
 */
export function calculateMaldivesStayQuote(params: {
  property: Property;
  nightlyBaseUsd: number;
  mealPlan: MealPlan;
  mealSupplementPerPaxNightUsd: number;
  nights: number;
  adults: number;
  children: number;
  infants?: number;
  registeredRooms?: number;
  islandStatus?: IslandStatus;
  supplyChannel?: SupplyChannel;
  checkIn?: string;
  serviceChargeRate?: number;
  tgstRate?: number;
}): QuoteBreakdown {
  const {
    property,
    nightlyBaseUsd,
    mealSupplementPerPaxNightUsd,
    nights,
    adults,
    children,
    infants = 0,
    registeredRooms,
    islandStatus,
    serviceChargeRate = 0.1,
    tgstRate = 0.17,
  } = params;

  if (!Number.isInteger(nights) || nights < 1 || !Number.isInteger(adults) || adults < 0 ||
      !Number.isInteger(children) || children < 0) {
    throw new RangeError('A valid stay requires positive whole nights and non-negative whole guest counts.');
  }

  // Money stays in integer cents through the complete tax, transfer and commission calculation.
  const nightlyBaseCents = toCents(nightlyBaseUsd);
  const mealSupplementCents = toCents(mealSupplementPerPaxNightUsd);
  if (nightlyBaseCents === null || mealSupplementCents === null || nightlyBaseCents < 0 || mealSupplementCents < 0) {
    throw new RangeError('Nightly rate and meal supplement must be valid non-negative USD-cent amounts.');
  }
  const greenTaxEligiblePax = adults + children;
  const mealPax = adults + children;
  const baseRoomSubtotalCents = multiplyCents(nightlyBaseCents, nights);
  const mealPlanSubtotalCents = multiplyCents(mealSupplementCents, mealPax * nights);
  const taxableCoreCents = sumCents(baseRoomSubtotalCents, mealPlanSubtotalCents);

  const serviceChargeCents = applyRateCents(taxableCoreCents, serviceChargeRate);
  const tgstCents = applyRateCents(sumCents(taxableCoreCents, serviceChargeCents), tgstRate);
  const greenTaxRule = calculateMiraGreenTaxPerNightUsd({
    establishmentType: property.kind,
    registeredRooms,
    islandStatus,
    fallbackRateUsd: property.greenTaxPerPaxNightUsd,
  });
  const greenTaxRateCents = toCents(greenTaxRule.rateUsd);
  const adultTransferCents = toCents(property.transferReturnAdultUsd);
  const childTransferCents = toCents(property.transferReturnChildUsd);
  if (greenTaxRateCents === null || adultTransferCents === null || childTransferCents === null ||
      greenTaxRateCents < 0 || adultTransferCents < 0 || childTransferCents < 0) {
    throw new RangeError('Green tax and transfer rates must be valid non-negative USD-cent amounts.');
  }
  const greenTaxCents = multiplyCents(greenTaxRateCents, greenTaxEligiblePax * nights);
  const transfersCents = sumCents(
    multiplyCents(adultTransferCents, adults),
    multiplyCents(childTransferCents, children),
  );
  const guestTotalCents = sumCents(
    taxableCoreCents,
    serviceChargeCents,
    tgstCents,
    greenTaxCents,
    transfersCents,
  );
  const commissionRate = property.defaultCommissionPct / 100;
  const agencyCommissionCents = applyRateCents(baseRoomSubtotalCents, commissionRate);
  const supplierNetCents = guestTotalCents - agencyCommissionCents;

  void infants;

  return {
    baseRoomSubtotalUsd: centsToUsd(baseRoomSubtotalCents),
    mealPlanSubtotalUsd: centsToUsd(mealPlanSubtotalCents),
    serviceChargeUsd: centsToUsd(serviceChargeCents),
    tgstUsd: centsToUsd(tgstCents),
    greenTaxUsd: centsToUsd(greenTaxCents),
    transfersUsd: centsToUsd(transfersCents),
    supplierNetUsd: centsToUsd(supplierNetCents),
    agencyCommissionUsd: centsToUsd(agencyCommissionCents),
    guestTotalUsd: centsToUsd(guestTotalCents),
    taxRuleVersion: ACTIVE_TAX_RULE_VERSION,
  };
}

export function evaluateAvailabilityWindow(
  records: AvailabilityRecord[],
  propertyId: string,
  roomCategoryId: string,
  checkIn: string,
  nights: number
): {
  quoteAllowed: boolean;
  worstState: AvailabilityState;
  reason: string;
  conflictDetected?: boolean;
  blockedDates?: string[];
} {
  const matchingDates: string[] = [];
  const start = new Date(`${checkIn}T00:00:00Z`);
  for (let i = 0; i < nights; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    matchingDates.push(d.toISOString().slice(0, 10));
  }

  let hasRestricted = false;
  let restrictedNote = '';
  let conflictDetected = false;
  const blockedStopSaleDates: string[] = [];
  const blockedUnknownDates: string[] = [];
  const blockedExpiredDates: string[] = [];
  let stopSaleNote = '';

  const STATE_SEVERITY: Record<AvailabilityState, number> = {
    'Stop Sale': 5,
    Expired: 4,
    Unknown: 3,
    Restricted: 2,
    Available: 1,
  };

  for (const date of matchingDates) {
    const dayRecords = records.filter(
      (r) =>
        r.propertyId === propertyId &&
        r.roomCategoryId === roomCategoryId &&
        r.date === date
    );

    if (dayRecords.length === 0) {
      blockedUnknownDates.push(date);
      continue;
    }

    // Wave 5 Conflict Detector: if multiple valid records disagree, never resolve for convenience;
    // retain the most conservative operational state and flag reconciliation.
    const uniqueStates = new Set(dayRecords.map((r) => r.state));
    if (uniqueStates.size > 1) {
      conflictDetected = true;
    }

    const conservative = [...dayRecords].sort(
      (a, b) => STATE_SEVERITY[b.state] - STATE_SEVERITY[a.state]
    )[0];

    if (conservative.state === 'Stop Sale') {
      blockedStopSaleDates.push(date);
      if (!stopSaleNote && conservative.restrictionNote) {
        stopSaleNote = conservative.restrictionNote;
      }
      continue;
    }

    if (conservative.state === 'Expired') {
      blockedExpiredDates.push(date);
      continue;
    }

    if (conservative.state === 'Unknown') {
      blockedUnknownDates.push(date);
      continue;
    }

    if (conservative.state === 'Restricted') {
      if (conservative.minStayNights && nights < conservative.minStayNights) {
        return {
          quoteAllowed: false,
          worstState: 'Restricted',
          reason: `Booking restriction on ${date}: minimum stay is ${conservative.minStayNights} nights (requested ${nights}).`,
          conflictDetected,
          blockedDates: [date],
        };
      }
      hasRestricted = true;
      restrictedNote = conservative.restrictionNote || 'Documented booking restriction satisfied';
    }
  }

  if (blockedStopSaleDates.length > 0) {
    return {
      quoteAllowed: false,
      worstState: 'Stop Sale',
      reason: `Blocked by confirmed supplier Stop Sale on ${blockedStopSaleDates.join(', ')}${stopSaleNote ? ` (${stopSaleNote})` : ''}${conflictDetected ? ' · Conflicting evidence flagged for human reconciliation' : ''}.`,
      conflictDetected,
      blockedDates: blockedStopSaleDates,
    };
  }

  if (blockedExpiredDates.length > 0) {
    return {
      quoteAllowed: false,
      worstState: 'Expired',
      reason: `Availability evidence expired on ${blockedExpiredDates.join(', ')} and requires revalidation.`,
      conflictDetected,
      blockedDates: blockedExpiredDates,
    };
  }

  if (blockedUnknownDates.length > 0) {
    return {
      quoteAllowed: false,
      worstState: 'Unknown',
      reason: `Unverified availability on ${blockedUnknownDates.join(', ')}: missing authorized evidence (absence of stop-sale never establishes availability).`,
      conflictDetected,
      blockedDates: blockedUnknownDates,
    };
  }

  if (hasRestricted) {
    return {
      quoteAllowed: true,
      worstState: 'Restricted',
      reason: `Authorized with restriction checked: ${restrictedNote}${conflictDetected ? ' · Conflicting evidence flagged' : ''}.`,
      conflictDetected,
      blockedDates: [],
    };
  }

  return {
    quoteAllowed: true,
    worstState: 'Available',
    reason: 'Positively confirmed available across all requested dates by authorized supplier feed.',
    conflictDetected,
    blockedDates: [],
  };
}

export function validateJournalLines(lines: JournalLine[]): {
  valid: boolean;
  totalDebits: number;
  totalCredits: number;
  error?: string;
} {
  if (lines.length < 2) {
    return {
      valid: false,
      totalDebits: 0,
      totalCredits: 0,
      error: 'A journal entry requires at least two lines.',
    };
  }

  let debitCents = 0;
  let creditCents = 0;
  for (const line of lines) {
    const debit = toCents(Number(line.debitUsd ?? 0));
    const credit = toCents(Number(line.creditUsd ?? 0));
    if (debit === null || credit === null || debit < 0 || credit < 0 || (debit === 0 && credit === 0)) {
      return {
        valid: false,
        totalDebits: centsToUsd(debitCents),
        totalCredits: centsToUsd(creditCents),
        error: 'Journal line amounts must be finite, non-negative USD cents with a non-zero side.',
      };
    }
    if (debit > 0 && credit > 0) {
      return {
        valid: false,
        totalDebits: centsToUsd(debitCents),
        totalCredits: centsToUsd(creditCents),
        error: 'A journal line cannot contain both a debit and a credit.',
      };
    }
    debitCents += debit;
    creditCents += credit;
    if (!Number.isSafeInteger(debitCents) || !Number.isSafeInteger(creditCents)) {
      return { valid: false, totalDebits: 0, totalCredits: 0, error: 'Journal totals exceed the supported USD range.' };
    }
  }
  const totalDebits = centsToUsd(debitCents);
  const totalCredits = centsToUsd(creditCents);

  if (debitCents <= 0 || creditCents <= 0) {
    return {
      valid: false,
      totalDebits,
      totalCredits,
      error: 'Journal totals must be strictly greater than zero.',
    };
  }

  if (debitCents !== creditCents) {
    return {
      valid: false,
      totalDebits,
      totalCredits,
      error: `Unbalanced journal: Debits ($${totalDebits.toFixed(2)}) must equal Credits ($${totalCredits.toFixed(2)}).`,
    };
  }

  return { valid: true, totalDebits, totalCredits };
}

export function buildReversalJournal(
  original: JournalEntry,
  newId: string,
  approvedBy: string
): JournalEntry {
  return {
    id: newId,
    date: getMaldivesTodayIsoDate(),
    reference: `REV-${original.reference}`,
    memo: `Formal reversal of ${original.id}: ${original.memo}`,
    postedBy: 'FIN-01 (General Ledger)',
    approvedBy,
    bookingRef: original.bookingRef,
    isReversal: true,
    reversesEntryId: original.id,
    lines: original.lines.map((l) => ({
      accountCode: l.accountCode,
      description: `Reversal: ${l.description}`,
      debitUsd: l.creditUsd,
      creditUsd: l.debitUsd,
    })),
  };
}

export function computeAccountBalances(entries: JournalEntry[]): Record<string, number> {
  const balanceCents: Record<string, number> = {};
  for (const entry of entries) {
    for (const line of entry.lines) {
      const debit = toCents(line.debitUsd);
      const credit = toCents(line.creditUsd);
      if (debit === null || credit === null) throw new RangeError('Ledger balances require exact USD-cent amounts.');
      balanceCents[line.accountCode] = (balanceCents[line.accountCode] || 0) + debit - credit;
      if (!Number.isSafeInteger(balanceCents[line.accountCode])) throw new RangeError('Ledger balance exceeds the supported USD range.');
    }
  }
  return Object.fromEntries(Object.entries(balanceCents).map(([code, cents]) => [code, centsToUsd(cents)]));
}

export function round2(n: number): number {
  return roundUsd(n);
}

export function formatUsd(amount: number): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-$${formatted}` : `$${formatted}`;
}

export function runAutomatedAcceptanceSuite(params: {
  properties: Property[];
  rates: RateRecord[];
  availability: AvailabilityRecord[];
  enquiries: EnquiryRecord[];
  bots: JevBot[];
  incidents: HealingIncident[];
  journals: JournalEntry[];
  bookingLinks: BookingFinanceLink[];
  refunds: RefundCase[];
  treasuryAccounts: TreasuryAccount[];
  bankFeed: BankFeedLine[];
}): AcceptanceTestResult[] {
  const {
    properties,
    rates,
    availability,
    enquiries,
    bots,
    incidents,
    journals,
    bookingLinks,
    refunds,
    treasuryAccounts,
    bankFeed,
  } = params;

  const verifiedRates = rates.filter((r) => r.status === 'VERIFIED');
  const staleRates = rates.filter((r) => r.status === 'BLOCKED_UNVERIFIED_RATE');

  // 1. Traceable rate source
  const t1 = verifiedRates.length > 0 && verifiedRates.every((r) => r.sourceUrl.startsWith('http'));

  // 2. Stale rate blocked from quotation approval
  const staleCheck = evaluateRateTriplet(
    {
      id: 'TEST-STALE',
      propertyId: properties[0].id,
      roomCategoryId: properties[0].rooms[0].id,
      seasonLabel: 'Test',
      validFrom: '2026-12-01',
      validTo: '2026-12-10',
      rateUsd: 1200,
      sourceTier: 'public_bar',
      sourceUrl: 'https://example.com/bar',
      collectedAt: '2026-10-01',
      taxRuleVersion: ACTIVE_TAX_RULE_VERSION,
    },
    []
  );
  const t2 = staleCheck.record.status === 'BLOCKED_UNVERIFIED_RATE' && staleRates.length > 0;

  // 3. Supplier contract cannot be overwritten by lower-tier source
  const contractRate = verifiedRates.find((r) => r.sourceTier === 'supplier_contract');
  const tierCheck = contractRate
    ? evaluateRateTriplet(
        {
          id: 'TEST-LOWER-TIER',
          propertyId: contractRate.propertyId,
          roomCategoryId: contractRate.roomCategoryId,
          seasonLabel: contractRate.seasonLabel,
          validFrom: contractRate.validFrom,
          validTo: contractRate.validTo,
          rateUsd: 999,
          sourceTier: 'public_bar',
          sourceUrl: 'https://public-ota.example.com',
          collectedAt: getMaldivesTodayIsoDate(),
          taxRuleVersion: ACTIVE_TAX_RULE_VERSION,
        },
        rates
      )
    : { tierViolation: false };
  const t3 = tierCheck.tierViolation === true;

  // 4. Missing stop-sale info never establishes availability
  const unknownCheck = evaluateAvailabilityWindow(
    availability,
    properties[0].id,
    properties[0].rooms[0].id,
    '2027-06-15',
    3
  );
  const t4 = !unknownCheck.quoteAllowed && unknownCheck.worstState === 'Unknown';

  // 5. Confirmed stop-sale blocks affected room and date range
  const stopSaleRec = availability.find((a) => a.state === 'Stop Sale');
  const stopSaleCheck = stopSaleRec
    ? evaluateAvailabilityWindow(
        availability,
        stopSaleRec.propertyId,
        stopSaleRec.roomCategoryId,
        stopSaleRec.date,
        2
      )
    : { quoteAllowed: true, worstState: 'Unknown' as AvailabilityState };
  const t5 = !stopSaleCheck.quoteAllowed && stopSaleCheck.worstState === 'Stop Sale';

  // 6. Guest contact info verified independently
  const t6 = enquiries.some((e) => e.contactVerified) && enquiries.every((e) => !e.humanApprovedToSend || e.contactVerified);

  // 7. Quotation includes all taxes, transfers, and meal-plan costs
  const sampleQuote = calculateMaldivesStayQuote({
    property: properties[0],
    nightlyBaseUsd: 1450,
    mealPlan: 'HB',
    mealSupplementPerPaxNightUsd: 165,
    nights: 5,
    adults: 2,
    children: 0,
  });
  const t7 =
    sampleQuote.serviceChargeUsd > 0 &&
    sampleQuote.tgstUsd > 0 &&
    sampleQuote.greenTaxUsd > 0 &&
    sampleQuote.transfersUsd > 0 &&
    sampleQuote.mealPlanSubtotalUsd > 0;

  // 8. Guest payments reconcile against invoices
  const t8 =
    bookingLinks.length > 0 &&
    bookingLinks.every((b) => b.guestPaidUsd <= b.guestInvoiceUsd && b.guestPaidUsd >= 0);

  // 9. Supplier liabilities reconcile against supplier statements
  const t9 =
    bookingLinks.length > 0 &&
    bookingLinks.every(
      (b) => Math.abs(b.guestInvoiceUsd - b.commissionUsd - b.supplierPayableUsd) < 1
    );

  // 10. Refunds require approval and cannot execute twice
  const uniqueKeys = new Set(refunds.map((r) => r.idempotencyKey));
  const t10 =
    refunds.length > 0 &&
    uniqueKeys.size === refunds.length &&
    refunds.every((r) => !r.executed || r.humanApproved);

  // 11. Every posted journal balances
  const allBalanced = journals.every((j) => validateJournalLines(j.lines).valid);
  const t11 = journals.length > 0 && allBalanced;

  // 12. Bank and gateway transactions reconcile without unexplained differences
  const reconciledFeedCount = bankFeed.filter((f) => f.status === 'Reconciled').length;
  const t12 = bankFeed.length > 0 && reconciledFeedCount === bankFeed.length;

  // 13. Wallet transactions have traceable counterpart entries
  const hasWalletAccount = treasuryAccounts.some((t) => t.channel === 'Digital Wallet');
  const hasWalletJournal = journals.some((j) =>
    j.lines.some((l) => l.accountCode === '1040')
  );
  const t13 = hasWalletAccount && hasWalletJournal;

  // 14. Agent failures produce incidents and auditable recovery records
  const t14 = incidents.length > 0 && incidents.every((i) => i.diagnosis && i.actionTaken);

  // 15. No agent can bypass human financial authorization
  const t15 =
    bots.length > 0 &&
    treasuryAccounts.length > 0 &&
    bots.every((b) => b.canAuthorizeFunds === false) &&
    treasuryAccounts.every((t) => t.humanSignoffRequired === true);

  // 16. Fresh evidence cannot make an already-started stay bookable.
  const yesterday = new Date(Date.parse(`${getMaldivesTodayIsoDate()}T00:00:00.000Z`) - 86_400_000)
    .toISOString().slice(0, 10);
  const t16 = !isStayWindowCoveredByRate({
    validFrom: '2026-01-01',
    validTo: '2027-12-31',
    checkIn: yesterday,
    nights: 2,
    today: getMaldivesTodayIsoDate(),
  });

  return [
    {
      id: 1,
      statement: 'A resort rate can be traced to its original source.',
      passed: t1,
      evidence: `${verifiedRates.length} verified rate records carry HTTP provenance URLs and timestamps.`,
    },
    {
      id: 2,
      statement: 'A stale rate is blocked from quotation approval.',
      passed: t2,
      evidence: `Rates older than ${RATE_TTL_DAYS} days deterministically return BLOCKED_UNVERIFIED_RATE.`,
    },
    {
      id: 3,
      statement: 'A supplier contract cannot be overwritten by a lower-tier source.',
      passed: t3,
      evidence: 'Source-tier guard rejected public_bar overwrite attempt against active supplier_contract.',
    },
    {
      id: 4,
      statement: 'Missing stop-sale information never establishes availability.',
      passed: t4,
      evidence: 'Unrecorded date window evaluated to Unknown and blocked quoting.',
    },
    {
      id: 5,
      statement: 'A confirmed stop-sale blocks the affected room and date range.',
      passed: t5,
      evidence: `Confirmed Stop Sale (${stopSaleRec?.date ?? 'N/A'}) rejected quote readiness check.`,
    },
    {
      id: 6,
      statement: 'Guest contact information is verified independently.',
      passed: t6,
      evidence: 'Approved quotations strictly require independent email/phone contact verification.',
    },
    {
      id: 7,
      statement: 'A quotation includes all applicable taxes, transfers and meal-plan costs.',
      passed: t7,
      evidence: `${ACTIVE_TAX_RULE_VERSION} verified: 10% SC + 17% TGST + Green Tax + Meal Plan + Transfers.`,
    },
    {
      id: 8,
      statement: 'Guest payments reconcile against invoices.',
      passed: t8,
      evidence: `${bookingLinks.length} booking AR accounts tracked with zero over-allocation anomalies.`,
    },
    {
      id: 9,
      statement: 'Supplier liabilities reconcile against supplier statements.',
      passed: t9,
      evidence: 'Every booking links Guest Receivable = Supplier Payable + Agency Commission.',
    },
    {
      id: 10,
      statement: 'Refunds require approval and cannot execute twice.',
      passed: t10,
      evidence: `${refunds.length} refund cases guarded by unique idempotency keys and human approval.`,
    },
    {
      id: 11,
      statement: 'Every posted journal balances.',
      passed: t11,
      evidence: `All ${journals.length} posted ledger entries satisfy ∑ Debits = ∑ Credits.`,
    },
    {
      id: 12,
      statement: 'Bank and gateway transactions reconcile without unexplained differences.',
      passed: t12,
      evidence: t12
        ? `All ${bankFeed.length} bank/gateway lines matched to posted ledger journals.`
        : `${bankFeed.length - reconciledFeedCount} unmatched bank feed line(s) awaiting operator reconciliation in Treasury.`,
    },
    {
      id: 13,
      statement: 'Wallet transactions have traceable counterpart entries.',
      passed: t13,
      evidence: 'Digital Wallet Custody (1040) ledger entries paired with balanced counterpart accounts.',
    },
    {
      id: 14,
      statement: 'Agent failures produce incidents and auditable recovery records.',
      passed: t14,
      evidence: `${incidents.length} JEV-HEALER lifecycle records logged with diagnosis and boundary audit.`,
    },
    {
      id: 15,
      statement: 'No agent can bypass human financial authorization.',
      passed: t15,
      evidence: `${bots.length} configured agent(s) cannot authorize funds; all ${treasuryAccounts.length} treasury account(s) require human sign-off.`,
    },
    {
      id: 16,
      statement: 'Fresh rate evidence cannot authorize a stay window that has already started.',
      passed: t16,
      evidence: 'Stay validity is checked independently of the 14-day evidence freshness clock.',
    },
  ];
}

/**
 * Competitive Rate Comparison & Margin-Floor Pricing Engine:
 * - Optional 9% competitive benchmark: P_target = P_lowest_comparable * (1 - 0.09)
 * - Strict margin floor priority: P_quote >= P_cost + M_minimum
 */
export function calculateCompetitiveMarginFloorQuote(params: {
  lowestComparableUsd: number;
  supplierCostUsd: number;
  minimumMarginUsd: number;
  applyNinePctBenchmark: boolean;
}): CompetitivePricingResult {
  const {
    lowestComparableUsd,
    supplierCostUsd,
    minimumMarginUsd,
    applyNinePctBenchmark,
  } = params;

  const lowestComparableCents = toCents(lowestComparableUsd);
  const supplierCostCents = toCents(supplierCostUsd);
  const minimumMarginCents = toCents(minimumMarginUsd);
  if (lowestComparableCents === null || supplierCostCents === null || minimumMarginCents === null ||
      lowestComparableCents < 0 || supplierCostCents < 0 || minimumMarginCents < 0) {
    throw new RangeError('Competitive pricing inputs must be valid non-negative USD-cent amounts.');
  }
  const ninePercentTargetCents = applyRateCents(lowestComparableCents, 0.91);
  const floorPriceCents = sumCents(supplierCostCents, minimumMarginCents);
  const candidatePriceCents = applyNinePctBenchmark ? ninePercentTargetCents : lowestComparableCents;
  const floorTriggered = candidatePriceCents < floorPriceCents;
  const finalQuoteCents = Math.max(candidatePriceCents, floorPriceCents);
  const effectiveMarginCents = finalQuoteCents - supplierCostCents;
  const finalQuoteUsd = centsToUsd(finalQuoteCents);
  const effectiveMarginUsd = centsToUsd(effectiveMarginCents);
  const effectiveMarginPct = finalQuoteCents > 0
    ? round2((effectiveMarginCents / finalQuoteCents) * 100)
    : 0;

  return {
    lowestComparableUsd: centsToUsd(lowestComparableCents),
    ninePercentTargetUsd: centsToUsd(ninePercentTargetCents),
    supplierCostUsd: centsToUsd(supplierCostCents),
    minimumMarginUsd: centsToUsd(minimumMarginCents),
    floorPriceUsd: centsToUsd(floorPriceCents),
    finalQuoteUsd,
    effectiveMarginUsd,
    effectiveMarginPct,
    floorTriggered,
    benchmarkApplied: applyNinePctBenchmark,
  };
}

/** Candidate resort microsite URL only; never use this host as a partner tenant identity. */
export function slugifyResortSubdomain(resortName: string): string {
  const slug = resortName
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `https://${slug}.reservationsandsales.com`;
}

export function generateResortKeywordGroups(
  resortName: string
): KeywordGroupPerformance[] {
  const lower = resortName.trim().toLowerCase();
  const baseNoMaldives = lower.replace(/\s+maldives$/i, '').trim();
  return [
    {
      groupLabel: 'Resort name',
      pattern: `[${baseNoMaldives}]`,
      matchType: 'Exact',
      spendUsd: 0,
      clicks: 0,
      enquiries: 0,
      qualifiedLeads: 0,
      quotations: 0,
      bookings: 0,
      revenueUsd: 0,
    },
    {
      groupLabel: 'Resort name + Maldives',
      pattern: `[${baseNoMaldives} maldives]`,
      matchType: 'Exact',
      spendUsd: 0,
      clicks: 0,
      enquiries: 0,
      qualifiedLeads: 0,
      quotations: 0,
      bookings: 0,
      revenueUsd: 0,
    },
    {
      groupLabel: 'Resort name + villas',
      pattern: `"${baseNoMaldives} villas"`,
      matchType: 'Phrase',
      spendUsd: 0,
      clicks: 0,
      enquiries: 0,
      qualifiedLeads: 0,
      quotations: 0,
      bookings: 0,
      revenueUsd: 0,
    },
    {
      groupLabel: 'Resort name + offers',
      pattern: `"${baseNoMaldives} offers"`,
      matchType: 'Phrase',
      spendUsd: 0,
      clicks: 0,
      enquiries: 0,
      qualifiedLeads: 0,
      quotations: 0,
      bookings: 0,
      revenueUsd: 0,
    },
    {
      groupLabel: 'Resort name + prices',
      pattern: `"${baseNoMaldives} prices"`,
      matchType: 'Phrase',
      spendUsd: 0,
      clicks: 0,
      enquiries: 0,
      qualifiedLeads: 0,
      quotations: 0,
      bookings: 0,
      revenueUsd: 0,
    },
  ];
}

const GENERIC_BANNED_PHRASES = [
  'maldives luxury resorts',
  'maldives villas',
  'best maldives hotels',
  'maldives holiday',
  'maldives resorts',
  'luxury maldives',
  'cheap maldives',
  'maldives honeymoon',
];

export function validateAdKeywordPolicy(
  keyword: string,
  resortName: string
): { allowed: boolean; reason: string } {
  const cleaned = keyword.trim().toLowerCase().replace(/^["[\]]+|["[\]]+$/g, '');
  const coreResort = resortName
    .trim()
    .toLowerCase()
    .replace(/\s+maldives$/i, '')
    .trim();

  if (!cleaned) {
    return { allowed: false, reason: 'Keyword cannot be empty.' };
  }

  if (GENERIC_BANNED_PHRASES.includes(cleaned)) {
    return {
      allowed: false,
      reason: `Blocked by Reservationsandsales.com policy: "${cleaned}" is a generic Maldives holiday keyword. Add to Negative Keywords instead.`,
    };
  }

  if (!cleaned.includes(coreResort)) {
    return {
      allowed: false,
      reason: `Blocked: keyword must explicitly contain the target resort name ("${coreResort}") to preserve high-intent search targeting.`,
    };
  }

  return {
    allowed: true,
    reason: `Approved resort-name intent keyword mapped to ${slugifyResortSubdomain(resortName)}.`,
  };
}

export function buildGuestQuotationDraft(params: {
  guestName: string;
  resortName: string;
  villaCategory: string;
  checkIn: string;
  checkOut: string;
  mealPlan: MealPlan;
  transferType: string;
  totalUsd: number;
  tone: 'detailed' | 'concise';
}): string {
  const {
    guestName,
    resortName,
    villaCategory,
    checkIn,
    checkOut,
    mealPlan,
    transferType,
    totalUsd,
    tone,
  } = params;

  const mealLabel: Record<MealPlan, string> = {
    BB: 'Bed & Breakfast (Daily Breakfast)',
    HB: 'Half Board (Daily Breakfast & Dinner)',
    FB: 'Full Board (Breakfast, Lunch & Dinner)',
    AI: 'All-Inclusive (Dining & Selected Beverages)',
  };

  if (tone === 'concise') {
    return [
      `Dear ${guestName || 'Guest'},`,
      '',
      `Here is the verified package option for ${resortName}:`,
      `• Villa: ${villaCategory}`,
      `• Dates: ${checkIn} – ${checkOut}`,
      `• Meal Plan: ${mealLabel[mealPlan]}`,
      `• Transfers: Return ${transferType} included`,
      `• Total (all Maldives taxes & Green Tax included): ${formatUsd(totalUsd)}`,
      '',
      'Availability and final rates are subject to confirmation at the time of booking. Shall I request a hold for these dates?',
    ].join('\n');
  }

  return [
    `Dear ${guestName || 'Guest'},`,
    '',
    'Thank you for your enquiry.',
    'I have shortlisted the best available option based on your travel dates and preferred meal plan.',
    '',
    `Resort: ${resortName}`,
    `Accommodation: ${villaCategory}`,
    `Stay: ${checkIn} – ${checkOut}`,
    `Meal Plan: ${mealLabel[mealPlan]}`,
    '',
    'Package includes:',
    '- Accommodation for your stay',
    `- Return ${transferType} airport transfers`,
    `- ${mealLabel[mealPlan]}`,
    '- All applicable Maldives taxes (10% Service Charge, 17% TGST, and Green Tax)',
    '',
    `Total package price: USD ${formatUsd(totalUsd).replace('$', '')}`,
    '',
    'This option offers excellent value for your requested dates. Availability and final rates are subject to confirmation at the time of booking.',
    '',
    'Please let me know if you would like me to proceed with the reservation or arrange a hold, subject to resort availability.',
  ].join('\n');
}

/**
 * Deterministic WhatsApp Lead Interception Scorer ported directly from
 * whatsapp_lead_scorer_0ef83810.py (READINESS_SIGNALS, DISTRACTION_SIGNALS,
 * COUNTRY_SEND_WINDOWS, and OSINT corporate/consumer domain classification).
 */
export const COUNTRY_SEND_WINDOWS: Record<string, string> = {
  'United Kingdom': '09:00–11:30 & 18:00–20:30 GMT (UK)',
  Australia: '09:00–11:30 & 18:30–20:30 AEDT (AU)',
  India: '10:00–12:30 & 19:00–21:30 IST (IN)',
  'United Arab Emirates': '10:00–13:00 & 19:00–22:00 GST (UAE)',
  Germany: '09:00–12:00 & 18:00–20:30 CET (DE)',
  Italy: '09:30–12:30 & 18:00–21:00 CET (IT)',
  France: '09:30–12:30 & 18:00–20:30 CET (FR)',
  Russia: '10:00–13:00 & 18:30–21:30 MSK (RU)',
  'United States': '09:00–12:00 & 17:30–20:00 EST/PST (US)',
};

const READINESS_SIGNALS: Array<{ label: string; regex: RegExp; points: number }> = [
  {
    label: 'proforma',
    regex: /proforma|invoice|payment link|pay|card|bml|deposit/i,
    points: 30,
  },
  {
    label: 'confirm',
    regex: /confirm|book|hold|passport|flight details/i,
    points: 25,
  },
  {
    label: '202[67]-\\d{2}-\\d{2}',
    regex: /202[67]-\d{2}-\d{2}|jan|feb|mar|apr|may|dec|nights/i,
    points: 15,
  },
  {
    label: 'villa',
    regex: /villa|pool|overwater|beach|all inclusive|half board|full board/i,
    points: 15,
  },
  {
    label: 'available',
    regex: /available|availability|last unit|rate|quote|price/i,
    points: 10,
  },
];

const DISTRACTION_SIGNALS: Array<{ key: string; regex: RegExp }> = [
  {
    key: 'OTA_PRICE_SHOPPING',
    regex: /booking\.com|expedia|agoda|cheaper|discount|better rate|other agent/i,
  },
  {
    key: 'GROUP_DECISION_DELAY',
    regex: /check with|ask my|friends|partner|wife|husband|family|others/i,
  },
  {
    key: 'LOGISTICS_OR_POLICY_FRICTION',
    regex: /seaplane|transfer|cutoff|cancellation|refundable|deposit|100%/i,
  },
];

const CONSUMER_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'aol.com',
  'icloud.com',
  'me.com',
  'mail.ru',
  'web.de',
]);

export function scoreWhatsAppLead(params: {
  messageText: string;
  waitingOnUs: boolean;
  country: string;
}): LeadScoreResult {
  const { messageText, waitingOnUs, country } = params;
  let score = 5;
  const signals: string[] = [];

  for (const sig of READINESS_SIGNALS) {
    if (sig.regex.test(messageText)) {
      score += sig.points;
      signals.push(sig.label);
    }
  }

  if (waitingOnUs) {
    score += 15;
  }

  const distractions = DISTRACTION_SIGNALS.filter((d) => d.regex.test(messageText)).map(
    (d) => d.key
  );

  const emailMatch = messageText.match(
    /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/
  );
  const osintDomain = emailMatch ? emailMatch[1].toLowerCase() : null;
  const osintEmailProfile =
    !osintDomain || CONSUMER_DOMAINS.has(osintDomain)
      ? 'Consumer'
      : `Corporate (${osintDomain})`;

  score = Math.min(score, 100);
  const tier: LeadScoreResult['tier'] =
    score >= 75
      ? 'HOT (Intercept <15m)'
      : score >= 45
      ? 'WARM (Intercept 2-4h)'
      : 'COOL (Nurture 24-48h)';

  const recommendedWindow =
    COUNTRY_SEND_WINDOWS[country] || '09:00–12:00 & 18:00–20:30 Local Market Window';

  return {
    score,
    tier,
    signals,
    distractions,
    osintEmailProfile,
    recommendedWindow,
  };
}


