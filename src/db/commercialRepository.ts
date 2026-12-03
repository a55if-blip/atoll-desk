import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { getMaldivesTimestamp } from '../utils/businessDate';
import {
  db,
  isDatabaseConfigured,
  isPersistenceRequired,
  withTransientDbRetry,
} from './index.ts';
import {
  availabilityRecords,
  commercialEnquiries,
  commercialProperties,
  rateRecords,
} from './schema.ts';
import { ensureFinanceSeeded, insertAuditEventRow } from './financeRepository.ts';
import {
  INITIAL_AVAILABILITY,
  INITIAL_ENQUIRIES,
  INITIAL_PROPERTIES,
  INITIAL_RATES,
} from '../data/seedData.ts';
import {
  RATE_TTL_DAYS,
  calculateMaldivesStayQuote,
  daysBetween,
  evaluateAvailabilityWindow,
  evaluateRateTriplet,
  getTodayIsoDate,
  isStayWindowCoveredByRate,
} from '../engine/atollEngine.ts';
import { hashContactSha256, sha256Hex } from '../utils/hash.ts';
import type {
  AvailabilityRecord,
  AvailabilityState,
  EnquiryRecord,
  MealPlan,
  Property,
  PropertyKind,
  RateRecord,
  RoomCategory,
  SourceTier,
  TransferType,
} from '../types/atoll.ts';

export interface CommercialState {
  properties: Property[];
  rates: RateRecord[];
  availability: AvailabilityRecord[];
  enquiries: EnquiryRecord[];
}

const ALLOWED_AVAILABILITY_STATES = new Set<AvailabilityState>([
  'Available',
  'Restricted',
  'Stop Sale',
  'Unknown',
  'Expired',
]);

const ALLOWED_SOURCE_TIERS = new Set<SourceTier>([
  'supplier_contract',
  'authorized_partner',
  'public_bar',
  'ota_scrape',
]);

const ALLOWED_MEAL_PLANS = new Set<MealPlan>(['BB', 'HB', 'FB', 'AI']);

function nowStamp(): string {
  return getMaldivesTimestamp();
}

function assertPersistenceAvailable(): void {
  if (isPersistenceRequired() && !isDatabaseConfigured()) {
    throw new Error(
      'PostgreSQL persistence is required in production mode, but Cloud SQL is not configured.'
    );
  }
}

function buildEnquiryContactHash(email: string, phone: string, guestName: string): string {
  const normalizedPhone = phone.replace(/\D/g, '');
  const seed = normalizedPhone || email.trim().toLowerCase() || guestName.trim().toLowerCase();
  return hashContactSha256(seed, 'enq_', 16);
}

export function computeQuoteVersionHash(params: {
  propertyId: string;
  roomCategoryId: string;
  checkIn: string;
  nights: number;
  adults: number;
  children: number;
  mealPlan: MealPlan;
  quotedTotalUsd?: number | null;
  supplierCostUsd?: number | null;
  commissionUsd?: number | null;
}): string {
  const canonical = JSON.stringify({
    propertyId: params.propertyId,
    roomCategoryId: params.roomCategoryId,
    checkIn: params.checkIn,
    nights: Number(params.nights),
    adults: Number(params.adults),
    children: Number(params.children),
    mealPlan: params.mealPlan,
    quotedTotalUsd:
      typeof params.quotedTotalUsd === 'number'
        ? Math.round(params.quotedTotalUsd * 100) / 100
        : null,
    supplierCostUsd:
      typeof params.supplierCostUsd === 'number'
        ? Math.round(params.supplierCostUsd * 100) / 100
        : null,
    commissionUsd:
      typeof params.commissionUsd === 'number'
        ? Math.round(params.commissionUsd * 100) / 100
        : null,
  });
  return `qh_${sha256Hex(canonical).slice(0, 16)}`;
}

// In-memory store used only in explicit dev/test mode when Cloud SQL is unconfigured
const memoryCommercial: CommercialState = {
  properties: INITIAL_PROPERTIES.map((p) => ({
    ...p,
    rooms: p.rooms.map((r) => ({ ...r, mealPlanRatesUsd: { ...r.mealPlanRatesUsd } })),
  })),
  rates: INITIAL_RATES.map((r) => ({ ...r })),
  availability: INITIAL_AVAILABILITY.map((a) => ({ ...a })),
  enquiries: INITIAL_ENQUIRIES.map((e) => {
    const qh = computeQuoteVersionHash(e);
    return {
      ...e,
      quoteVersionHash: qh,
      approvedQuoteHash: e.humanApprovedToSend ? qh : undefined,
    };
  }),
};

let commercialSeedPromise: Promise<void> | null = null;

async function ensureCommercialBaselineSeeded(): Promise<void> {
  assertPersistenceAvailable();
  if (!isDatabaseConfigured()) return;
  if (commercialSeedPromise) return commercialSeedPromise;

  commercialSeedPromise = withTransientDbRetry(
    async () => {
      const existingProps = await db
        .select({ id: commercialProperties.id })
        .from(commercialProperties)
        .limit(1);
      if (existingProps.length === 0) {
        await db
          .insert(commercialProperties)
          .values(
            INITIAL_PROPERTIES.map((p) => ({
              id: p.id,
              name: p.name,
              atoll: p.atoll,
              kind: p.kind,
              starRating: p.starRating,
              transferType: p.transferType,
              transferReturnAdultUsd: p.transferReturnAdultUsd,
              transferReturnChildUsd: p.transferReturnChildUsd,
              greenTaxPerPaxNightUsd: p.greenTaxPerPaxNightUsd,
              defaultCommissionPct: p.defaultCommissionPct,
              imageUrl: p.imageUrl,
              imageAlt: p.imageAlt,
              supplierName: p.supplierName,
              roomsJson: JSON.stringify(p.rooms),
            }))
          )
          .onConflictDoNothing();
      }

      const existingRates = await db
        .select({ id: rateRecords.id })
        .from(rateRecords)
        .limit(1);
      if (existingRates.length === 0) {
        await db
          .insert(rateRecords)
          .values(
            INITIAL_RATES.map((r) => ({
              id: r.id,
              propertyId: r.propertyId,
              roomCategoryId: r.roomCategoryId,
              seasonLabel: r.seasonLabel,
              validFrom: r.validFrom,
              validTo: r.validTo,
              rateUsd: r.rateUsd,
              sourceTier: r.sourceTier,
              sourceUrl: r.sourceUrl,
              collectedAt: r.collectedAt,
              taxRuleVersion: r.taxRuleVersion,
              offerNote: r.offerNote ?? null,
              status: r.status,
              blockReason: r.blockReason ?? null,
            }))
          )
          .onConflictDoNothing();
      }

      const existingAvail = await db
        .select({ id: availabilityRecords.id })
        .from(availabilityRecords)
        .limit(1);
      if (existingAvail.length === 0) {
        await db
          .insert(availabilityRecords)
          .values(
            INITIAL_AVAILABILITY.map((a) => ({
              id: a.id,
              propertyId: a.propertyId,
              roomCategoryId: a.roomCategoryId,
              date: a.date,
              state: a.state,
              source: a.source,
              verifiedAt: a.verifiedAt,
              restrictionNote: a.restrictionNote ?? null,
              minStayNights: a.minStayNights ?? null,
            }))
          )
          .onConflictDoNothing();
      }

      const existingEnq = await db
        .select({ id: commercialEnquiries.id })
        .from(commercialEnquiries)
        .limit(1);
      if (existingEnq.length === 0) {
        await db
          .insert(commercialEnquiries)
          .values(
            INITIAL_ENQUIRIES.map((e) => {
              const qHash = computeQuoteVersionHash(e);
              return {
                id: e.id,
                channel: e.channel,
                receivedAt: e.receivedAt,
                guestName: e.guestName,
                guestEmail: e.guestEmail,
                guestPhone: e.guestPhone,
                contactHash: buildEnquiryContactHash(e.guestEmail, e.guestPhone, e.guestName),
                contactVerified: e.contactVerified,
                propertyId: e.propertyId,
                roomCategoryId: e.roomCategoryId,
                checkIn: e.checkIn,
                nights: e.nights,
                adults: e.adults,
                children: e.children,
                mealPlan: e.mealPlan,
                assignedTo: e.assignedTo,
                duplicateFlag: e.duplicateFlag,
                quoteStatus: e.quoteStatus,
                humanApprovedToSend: e.humanApprovedToSend,
                approvedBy: e.approvedBy ?? null,
                approvedAt: e.approvedAt ?? null,
                blockReason: e.blockReason ?? null,
                quotedTotalUsd: e.quotedTotalUsd ?? null,
                supplierCostUsd: e.supplierCostUsd ?? null,
                commissionUsd: e.commissionUsd ?? null,
                quoteVersionHash: qHash,
                approvedQuoteHash: e.humanApprovedToSend ? qHash : null,
                bookingConfirmationRef: e.quoteStatus === 'Booked' ? `CONF-${e.id}` : null,
              };
            })
          )
          .onConflictDoNothing();
      }
    },
    { label: 'seed_commercial' }
  ).catch((err) => {
    commercialSeedPromise = null;
    throw err;
  });

  return commercialSeedPromise;
}

function mapPropertyRow(row: typeof commercialProperties.$inferSelect): Property {
  let rooms: RoomCategory[] = [];
  try {
    const parsed = JSON.parse(row.roomsJson);
    if (Array.isArray(parsed)) rooms = parsed;
  } catch {
    rooms = [];
  }
  return {
    id: row.id,
    name: row.name,
    atoll: row.atoll,
    kind: row.kind as PropertyKind,
    starRating: Number(row.starRating),
    transferType: row.transferType as TransferType,
    transferReturnAdultUsd: Number(row.transferReturnAdultUsd),
    transferReturnChildUsd: Number(row.transferReturnChildUsd),
    greenTaxPerPaxNightUsd: Number(row.greenTaxPerPaxNightUsd),
    defaultCommissionPct: Number(row.defaultCommissionPct),
    imageUrl: row.imageUrl,
    imageAlt: row.imageAlt,
    supplierName: row.supplierName,
    rooms,
  };
}

function mapRateRow(row: typeof rateRecords.$inferSelect): RateRecord {
  return {
    id: row.id,
    propertyId: row.propertyId,
    roomCategoryId: row.roomCategoryId,
    seasonLabel: row.seasonLabel,
    validFrom: row.validFrom,
    validTo: row.validTo,
    rateUsd: row.rateUsd !== null && row.rateUsd !== undefined ? Number(row.rateUsd) : null,
    sourceTier: row.sourceTier as SourceTier,
    sourceUrl: row.sourceUrl,
    collectedAt: row.collectedAt,
    taxRuleVersion: row.taxRuleVersion,
    offerNote: row.offerNote ?? undefined,
    status: row.status as RateRecord['status'],
    blockReason: row.blockReason ?? undefined,
  };
}

function mapAvailabilityRow(row: typeof availabilityRecords.$inferSelect): AvailabilityRecord {
  return {
    id: row.id,
    propertyId: row.propertyId,
    roomCategoryId: row.roomCategoryId,
    date: row.date,
    state: row.state as AvailabilityState,
    source: row.source,
    verifiedAt: row.verifiedAt,
    restrictionNote: row.restrictionNote ?? undefined,
    minStayNights:
      row.minStayNights !== null && row.minStayNights !== undefined
        ? Number(row.minStayNights)
        : undefined,
  };
}

function mapEnquiryRow(row: typeof commercialEnquiries.$inferSelect): EnquiryRecord {
  return {
    id: row.id,
    channel: row.channel as EnquiryRecord['channel'],
    receivedAt: row.receivedAt,
    guestName: row.guestName,
    guestEmail: row.guestEmail,
    guestPhone: row.guestPhone,
    contactVerified: row.contactVerified,
    propertyId: row.propertyId,
    roomCategoryId: row.roomCategoryId,
    checkIn: row.checkIn,
    nights: Number(row.nights),
    adults: Number(row.adults),
    children: Number(row.children),
    mealPlan: row.mealPlan as MealPlan,
    assignedTo: row.assignedTo,
    duplicateFlag: row.duplicateFlag,
    quoteStatus: row.quoteStatus as EnquiryRecord['quoteStatus'],
    humanApprovedToSend: row.humanApprovedToSend,
    approvedBy: row.approvedBy ?? undefined,
    approvedAt: row.approvedAt ?? undefined,
    blockReason: row.blockReason ?? undefined,
    quotedTotalUsd:
      row.quotedTotalUsd !== null && row.quotedTotalUsd !== undefined
        ? Number(row.quotedTotalUsd)
        : undefined,
    supplierCostUsd:
      row.supplierCostUsd !== null && row.supplierCostUsd !== undefined
        ? Number(row.supplierCostUsd)
        : undefined,
    commissionUsd:
      row.commissionUsd !== null && row.commissionUsd !== undefined
        ? Number(row.commissionUsd)
        : undefined,
    quoteVersionHash: row.quoteVersionHash ?? undefined,
    approvedQuoteHash: row.approvedQuoteHash ?? undefined,
    bookingConfirmationRef: row.bookingConfirmationRef ?? undefined,
  };
}

export async function getCommercialState(): Promise<CommercialState> {
  assertPersistenceAvailable();
  if (!isDatabaseConfigured()) {
    return {
      properties: memoryCommercial.properties.map((p) => ({
        ...p,
        rooms: p.rooms.map((r) => ({ ...r, mealPlanRatesUsd: { ...r.mealPlanRatesUsd } })),
      })),
      rates: memoryCommercial.rates.map((r) => ({ ...r })),
      availability: memoryCommercial.availability.map((a) => ({ ...a })),
      enquiries: memoryCommercial.enquiries.map((e) => ({ ...e })),
    };
  }

  await ensureCommercialBaselineSeeded();

  return withTransientDbRetry(
    async () => {
      const [propRows, rateRows, availRows, enqRows] = await Promise.all([
        db.select().from(commercialProperties).orderBy(asc(commercialProperties.createdAt)),
        db.select().from(rateRecords).orderBy(desc(rateRecords.createdAt)),
        db.select().from(availabilityRecords).orderBy(asc(availabilityRecords.date)),
        db.select().from(commercialEnquiries).orderBy(desc(commercialEnquiries.createdAt)),
      ]);

      return {
        properties: propRows.map(mapPropertyRow),
        rates: rateRows.map(mapRateRow),
        availability: availRows.map(mapAvailabilityRow),
        enquiries: enqRows.map(mapEnquiryRow),
      };
    },
    { label: 'get_commercial_state' }
  );
}

export async function upsertCommercialPropertyTx(params: {
  property: Property;
  actor: string;
}): Promise<Property> {
  assertPersistenceAvailable();
  const { property, actor } = params;
  if (!property.id || !property.name) {
    throw new Error('Property id and name are required.');
  }

  if (!isDatabaseConfigured()) {
    const idx = memoryCommercial.properties.findIndex((p) => p.id === property.id);
    if (idx === -1) {
      memoryCommercial.properties.unshift(property);
    } else {
      memoryCommercial.properties[idx] = property;
    }
    await insertAuditEventRow({
      actor,
      domain: 'Rates',
      action: `Interfaced Commercial Property: ${property.name}`,
      detail: `${property.kind} (${property.atoll}, $${property.greenTaxPerPaxNightUsd} Green Tax) persisted.`,
    });
    return property;
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();
  await withTransientDbRetry(
    async () => {
      await db.transaction(async (tx) => {
        await tx
          .insert(commercialProperties)
          .values({
            id: property.id.slice(0, 120),
            name: property.name.slice(0, 200),
            atoll: property.atoll.slice(0, 120),
            kind: property.kind,
            starRating: property.starRating,
            transferType: property.transferType,
            transferReturnAdultUsd: property.transferReturnAdultUsd,
            transferReturnChildUsd: property.transferReturnChildUsd,
            greenTaxPerPaxNightUsd: property.greenTaxPerPaxNightUsd,
            defaultCommissionPct: property.defaultCommissionPct,
            imageUrl: property.imageUrl,
            imageAlt: property.imageAlt,
            supplierName: property.supplierName,
            roomsJson: JSON.stringify(property.rooms),
          })
          .onConflictDoUpdate({
            target: commercialProperties.id,
            set: {
              name: property.name.slice(0, 200),
              atoll: property.atoll.slice(0, 120),
              roomsJson: JSON.stringify(property.rooms),
              updatedAt: new Date(),
            },
          });

        await insertAuditEventRow(
          {
            actor,
            domain: 'Rates',
            action: `Interfaced Commercial Property: ${property.name}`,
            detail: `${property.kind} (${property.atoll}, $${property.greenTaxPerPaxNightUsd} Green Tax) saved to PostgreSQL.`,
          },
          tx
        );
      });
    },
    { label: 'upsert_commercial_property' }
  );

  return property;
}

export async function ingestRateTripletTx(params: {
  candidate: Omit<RateRecord, 'id' | 'status' | 'blockReason'>;
  actor: string;
  userId: number | null;
}): Promise<{
  record: RateRecord;
  tierViolation: boolean;
  tierViolationMessage?: string;
}> {
  assertPersistenceAvailable();
  const { candidate, actor, userId } = params;
  if (!ALLOWED_SOURCE_TIERS.has(candidate.sourceTier)) {
    throw new Error('Invalid sourceTier supplied for rate triplet.');
  }

  if (!isDatabaseConfigured()) {
    const newId = `RT-2026-${String(memoryCommercial.rates.length + 1).padStart(3, '0')}`;
    const evaluated = evaluateRateTriplet({ ...candidate, id: newId }, memoryCommercial.rates);
    memoryCommercial.rates.unshift(evaluated.record);

    await insertAuditEventRow({
      actor: evaluated.tierViolation ? `${actor} · JEV-SECURITY` : actor,
      domain: 'Rates',
      action: evaluated.tierViolation
        ? `Blocked Source-Tier Violation (${newId})`
        : `Ingested Rate ${newId} (${evaluated.record.status})`,
      detail:
        evaluated.record.status === 'VERIFIED'
          ? `Verified fresh triplet $${evaluated.record.rateUsd} (${evaluated.record.taxRuleVersion}).`
          : evaluated.record.blockReason || 'Rate blocked by provenance/TTL guard.',
    });
    return evaluated;
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        const existingRates = (await tx.select().from(rateRecords)).map(mapRateRow);
        const newId = `RT-2026-${String(existingRates.length + 1).padStart(3, '0')}-${Date.now()
          .toString(36)
          .slice(-3)
          .toUpperCase()}`;
        const evaluated = evaluateRateTriplet({ ...candidate, id: newId }, existingRates);

        await tx.insert(rateRecords).values({
          id: evaluated.record.id,
          propertyId: evaluated.record.propertyId,
          roomCategoryId: evaluated.record.roomCategoryId,
          seasonLabel: evaluated.record.seasonLabel,
          validFrom: evaluated.record.validFrom,
          validTo: evaluated.record.validTo,
          rateUsd: evaluated.record.rateUsd,
          sourceTier: evaluated.record.sourceTier,
          sourceUrl: evaluated.record.sourceUrl,
          collectedAt: evaluated.record.collectedAt,
          taxRuleVersion: evaluated.record.taxRuleVersion,
          offerNote: evaluated.record.offerNote ?? null,
          status: evaluated.record.status,
          blockReason: evaluated.record.blockReason ?? null,
          createdByUserId: userId,
        });

        await insertAuditEventRow(
          {
            actor: evaluated.tierViolation ? `${actor} · JEV-SECURITY` : actor,
            domain: 'Rates',
            action: evaluated.tierViolation
              ? `Blocked Source-Tier Violation (${evaluated.record.id})`
              : `Ingested Rate ${evaluated.record.id} (${evaluated.record.status})`,
            detail:
              evaluated.record.status === 'VERIFIED'
                ? `Verified fresh triplet $${evaluated.record.rateUsd} (${evaluated.record.taxRuleVersion}).`
                : evaluated.record.blockReason || 'Rate blocked by provenance/TTL guard.',
          },
          tx
        );

        return evaluated;
      }),
    { label: 'ingest_rate_record' }
  );
}

export async function updateAvailabilityRecordTx(params: {
  record: AvailabilityRecord;
  actor: string;
  userId: number | null;
}): Promise<AvailabilityRecord> {
  assertPersistenceAvailable();
  const { record, actor, userId } = params;
  if (!ALLOWED_AVAILABILITY_STATES.has(record.state)) {
    throw new Error(
      'Availability state must be Available, Restricted, Stop Sale, Unknown, or Expired.'
    );
  }

  const normalized: AvailabilityRecord = {
    ...record,
    source: record.source.trim() || 'Authorized Supplier Bulletin',
    verifiedAt: record.state === 'Unknown' ? 'Unverified' : getTodayIsoDate(),
    restrictionNote: record.restrictionNote?.trim() || undefined,
    minStayNights:
      record.state === 'Restricted' && record.minStayNights && record.minStayNights > 0
        ? Math.floor(record.minStayNights)
        : undefined,
  };

  if (!isDatabaseConfigured()) {
    const idx = memoryCommercial.availability.findIndex(
      (a) =>
        a.id === normalized.id ||
        (a.propertyId === normalized.propertyId &&
          a.roomCategoryId === normalized.roomCategoryId &&
          a.date === normalized.date)
    );
    if (idx === -1) {
      memoryCommercial.availability.push(normalized);
    } else {
      memoryCommercial.availability[idx] = {
        ...normalized,
        id: memoryCommercial.availability[idx].id,
      };
    }
    await insertAuditEventRow({
      actor,
      domain: 'Availability',
      action: `Updated ${normalized.date} to ${normalized.state}`,
      detail: `${normalized.propertyId} · ${normalized.roomCategoryId} via ${normalized.source}`,
    });
    return normalized;
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        const [persisted] = await tx
          .insert(availabilityRecords)
          .values({
            id: normalized.id,
            propertyId: normalized.propertyId,
            roomCategoryId: normalized.roomCategoryId,
            date: normalized.date,
            state: normalized.state,
            source: normalized.source,
            verifiedAt: normalized.verifiedAt,
            restrictionNote: normalized.restrictionNote ?? null,
            minStayNights: normalized.minStayNights ?? null,
            updatedByUserId: userId,
          })
          .onConflictDoUpdate({
            target: [
              availabilityRecords.propertyId,
              availabilityRecords.roomCategoryId,
              availabilityRecords.date,
            ],
            set: {
              state: normalized.state,
              source: normalized.source,
              verifiedAt: normalized.verifiedAt,
              restrictionNote: normalized.restrictionNote ?? null,
              minStayNights: normalized.minStayNights ?? null,
              updatedByUserId: userId,
              updatedAt: new Date(),
            },
          })
          .returning();

        await insertAuditEventRow(
          {
            actor,
            domain: 'Availability',
            action: `Updated ${normalized.date} to ${normalized.state}`,
            detail: `${normalized.propertyId} · ${normalized.roomCategoryId} via ${normalized.source}`,
          },
          tx
        );

        return mapAvailabilityRow(persisted);
      }),
    { label: 'upsert_availability_record' }
  );
}

export async function createEnquiryTx(params: {
  payload: Omit<EnquiryRecord, 'id' | 'receivedAt'>;
  actor: string;
  userId: number | null;
}): Promise<EnquiryRecord> {
  assertPersistenceAvailable();
  const { payload, actor, userId } = params;
  if (!ALLOWED_MEAL_PLANS.has(payload.mealPlan)) {
    throw new Error('Invalid meal plan supplied.');
  }

  const receivedAt = nowStamp();
  const contactHash = buildEnquiryContactHash(
    payload.guestEmail,
    payload.guestPhone,
    payload.guestName
  );
  const quoteVersionHash = computeQuoteVersionHash(payload);

  if (!isDatabaseConfigured()) {
    const duplicateDetected = memoryCommercial.enquiries.some(
      (e) =>
        buildEnquiryContactHash(e.guestEmail, e.guestPhone, e.guestName) === contactHash &&
        e.propertyId === payload.propertyId &&
        e.roomCategoryId === payload.roomCategoryId &&
        e.checkIn === payload.checkIn &&
        e.nights === payload.nights &&
        e.quoteStatus !== 'Booked'
    );
    const id = `ENQ-2611-${String(88 + memoryCommercial.enquiries.length).padStart(3, '0')}`;
    const created: EnquiryRecord = {
      ...payload,
      id,
      receivedAt,
      duplicateFlag: payload.duplicateFlag || duplicateDetected,
      humanApprovedToSend: false, // Draft-only invariant enforced server-side
      approvedBy: undefined,
      approvedAt: undefined,
      quoteVersionHash,
      approvedQuoteHash: undefined,
      bookingConfirmationRef: undefined,
    };
    memoryCommercial.enquiries.unshift(created);
    await insertAuditEventRow({
      actor,
      domain: 'Sales',
      action: `Ingested ${created.channel} Enquiry ${id}`,
      detail: `${created.guestName} · ${created.nights} nights from ${created.checkIn} (human_approved_to_send = false).`,
    });
    return created;
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        const existing = await tx
          .select({
            id: commercialEnquiries.id,
            contactHash: commercialEnquiries.contactHash,
            propertyId: commercialEnquiries.propertyId,
            roomCategoryId: commercialEnquiries.roomCategoryId,
            checkIn: commercialEnquiries.checkIn,
            nights: commercialEnquiries.nights,
            quoteStatus: commercialEnquiries.quoteStatus,
          })
          .from(commercialEnquiries);

        const duplicateDetected = existing.some(
          (e) =>
            e.contactHash === contactHash &&
            e.propertyId === payload.propertyId &&
            e.roomCategoryId === payload.roomCategoryId &&
            e.checkIn === payload.checkIn &&
            e.nights === payload.nights &&
            e.quoteStatus !== 'Booked'
        );

        const id = `ENQ-2611-${String(88 + existing.length).padStart(3, '0')}-${Date.now()
          .toString(36)
          .slice(-3)
          .toUpperCase()}`;

        const created: EnquiryRecord = {
          ...payload,
          id,
          receivedAt,
          duplicateFlag: payload.duplicateFlag || duplicateDetected,
          humanApprovedToSend: false,
          approvedBy: undefined,
          approvedAt: undefined,
          quoteVersionHash,
          approvedQuoteHash: undefined,
          bookingConfirmationRef: undefined,
        };

        await tx.insert(commercialEnquiries).values({
          id: created.id,
          channel: created.channel,
          receivedAt: created.receivedAt,
          guestName: created.guestName,
          guestEmail: created.guestEmail,
          guestPhone: created.guestPhone,
          contactHash,
          contactVerified: created.contactVerified,
          propertyId: created.propertyId,
          roomCategoryId: created.roomCategoryId,
          checkIn: created.checkIn,
          nights: created.nights,
          adults: created.adults,
          children: created.children,
          mealPlan: created.mealPlan,
          assignedTo: created.assignedTo,
          duplicateFlag: created.duplicateFlag,
          quoteStatus: created.quoteStatus,
          humanApprovedToSend: false,
          approvedBy: null,
          approvedAt: null,
          blockReason: created.blockReason ?? null,
          quotedTotalUsd: created.quotedTotalUsd ?? null,
          supplierCostUsd: created.supplierCostUsd ?? null,
          commissionUsd: created.commissionUsd ?? null,
          quoteVersionHash,
          approvedQuoteHash: null,
          bookingConfirmationRef: null,
          createdByUserId: userId,
        });

        await insertAuditEventRow(
          {
            actor,
            domain: 'Sales',
            action: `Ingested ${created.channel} Enquiry ${created.id}`,
            detail: `${created.guestName} · ${created.nights} nights from ${created.checkIn} (human_approved_to_send = false, version ${quoteVersionHash}).`,
          },
          tx
        );

        return created;
      }),
    { label: 'create_commercial_enquiry' }
  );
}

export async function updateEnquiryQuoteTx(params: {
  enquiryId: string;
  patch: Partial<
    Pick<
      EnquiryRecord,
      | 'roomCategoryId'
      | 'checkIn'
      | 'nights'
      | 'adults'
      | 'children'
      | 'mealPlan'
      | 'quotedTotalUsd'
      | 'supplierCostUsd'
      | 'commissionUsd'
      | 'blockReason'
    >
  >;
  actor: string;
}): Promise<{ enquiry: EnquiryRecord; approvalInvalidated: boolean }> {
  assertPersistenceAvailable();
  const { enquiryId, patch, actor } = params;
  if (patch.mealPlan && !ALLOWED_MEAL_PLANS.has(patch.mealPlan)) {
    throw new Error('Invalid meal plan supplied.');
  }

  const applyPatch = (current: EnquiryRecord): { next: EnquiryRecord; invalidated: boolean } => {
    if (current.quoteStatus === 'Booked') {
      throw new Error(`Enquiry ${enquiryId} is already Booked and cannot be modified.`);
    }
    const merged: EnquiryRecord = {
      ...current,
      roomCategoryId: patch.roomCategoryId ?? current.roomCategoryId,
      checkIn: patch.checkIn ?? current.checkIn,
      nights: patch.nights !== undefined ? Math.max(1, Number(patch.nights)) : current.nights,
      adults: patch.adults !== undefined ? Math.max(1, Number(patch.adults)) : current.adults,
      children:
        patch.children !== undefined ? Math.max(0, Number(patch.children)) : current.children,
      mealPlan: patch.mealPlan ?? current.mealPlan,
      quotedTotalUsd:
        patch.quotedTotalUsd !== undefined ? patch.quotedTotalUsd : current.quotedTotalUsd,
      supplierCostUsd:
        patch.supplierCostUsd !== undefined ? patch.supplierCostUsd : current.supplierCostUsd,
      commissionUsd:
        patch.commissionUsd !== undefined ? patch.commissionUsd : current.commissionUsd,
      blockReason: patch.blockReason !== undefined ? patch.blockReason : current.blockReason,
    };

    const nextHash = computeQuoteVersionHash(merged);
    const invalidated =
      Boolean(current.humanApprovedToSend) && nextHash !== current.approvedQuoteHash;

    const next: EnquiryRecord = {
      ...merged,
      quoteVersionHash: nextHash,
      humanApprovedToSend: invalidated ? false : current.humanApprovedToSend,
      approvedBy: invalidated ? undefined : current.approvedBy,
      approvedAt: invalidated ? undefined : current.approvedAt,
      approvedQuoteHash: invalidated ? undefined : current.approvedQuoteHash,
      quoteStatus: invalidated
        ? merged.contactVerified
          ? 'Awaiting Human Approval'
          : 'Draft'
        : current.quoteStatus,
    };
    return { next, invalidated };
  };

  if (!isDatabaseConfigured()) {
    const idx = memoryCommercial.enquiries.findIndex((e) => e.id === enquiryId);
    if (idx === -1) throw new Error(`Enquiry ${enquiryId} not found.`);
    const { next, invalidated } = applyPatch(memoryCommercial.enquiries[idx]);
    memoryCommercial.enquiries[idx] = next;
    await insertAuditEventRow({
      actor,
      domain: 'Sales',
      action: invalidated
        ? `Invalidated Quote Approval (${enquiryId})`
        : `Updated Enquiry Quote (${enquiryId})`,
      detail: invalidated
        ? `Quote modified to version ${next.quoteVersionHash}; prior approval cleared pending re-signoff.`
        : `Updated quote details (version ${next.quoteVersionHash}).`,
    });
    return { enquiry: { ...next }, approvalInvalidated: invalidated };
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(commercialEnquiries)
          .where(eq(commercialEnquiries.id, enquiryId))
          .limit(1);
        if (rows.length === 0) throw new Error(`Enquiry ${enquiryId} not found.`);

        const current = mapEnquiryRow(rows[0]);
        const { next, invalidated } = applyPatch(current);

        const [updated] = await tx
          .update(commercialEnquiries)
          .set({
            roomCategoryId: next.roomCategoryId,
            checkIn: next.checkIn,
            nights: next.nights,
            adults: next.adults,
            children: next.children,
            mealPlan: next.mealPlan,
            quotedTotalUsd: next.quotedTotalUsd ?? null,
            supplierCostUsd: next.supplierCostUsd ?? null,
            commissionUsd: next.commissionUsd ?? null,
            blockReason: next.blockReason ?? null,
            quoteVersionHash: next.quoteVersionHash ?? null,
            approvedQuoteHash: next.approvedQuoteHash ?? null,
            humanApprovedToSend: next.humanApprovedToSend,
            approvedBy: next.approvedBy ?? null,
            approvedAt: next.approvedAt ?? null,
            quoteStatus: next.quoteStatus,
            updatedAt: new Date(),
          })
          .where(eq(commercialEnquiries.id, enquiryId))
          .returning();

        await insertAuditEventRow(
          {
            actor,
            domain: 'Sales',
            action: invalidated
              ? `Invalidated Quote Approval (${enquiryId})`
              : `Updated Enquiry Quote (${enquiryId})`,
            detail: invalidated
              ? `Quote modified to version ${next.quoteVersionHash}; prior approval cleared pending re-signoff.`
              : `Updated quote details (version ${next.quoteVersionHash}).`,
          },
          tx
        );

        return { enquiry: mapEnquiryRow(updated), approvalInvalidated: invalidated };
      }),
    { label: 'update_enquiry_quote' }
  );
}

export async function verifyEnquiryContactTx(params: {
  enquiryId: string;
  actor: string;
}): Promise<EnquiryRecord> {
  assertPersistenceAvailable();
  const { enquiryId, actor } = params;

  if (!isDatabaseConfigured()) {
    const enq = memoryCommercial.enquiries.find((e) => e.id === enquiryId);
    if (!enq) throw new Error(`Enquiry ${enquiryId} not found.`);
    enq.contactVerified = true;
    if (enq.quoteStatus === 'Draft') {
      enq.quoteStatus = 'Awaiting Human Approval';
    }
    await insertAuditEventRow({
      actor,
      domain: 'Sales',
      action: `Verified Guest Contact (${enquiryId})`,
      detail: 'Guest email and phone reachability verified by operator.',
    });
    return { ...enq };
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(commercialEnquiries)
          .where(eq(commercialEnquiries.id, enquiryId))
          .limit(1);
        if (rows.length === 0) {
          throw new Error(`Enquiry ${enquiryId} not found.`);
        }
        const current = rows[0];
        const nextStatus =
          current.quoteStatus === 'Draft' ? 'Awaiting Human Approval' : current.quoteStatus;

        const updated = await tx
          .update(commercialEnquiries)
          .set({
            contactVerified: true,
            quoteStatus: nextStatus,
            updatedAt: new Date(),
          })
          .where(eq(commercialEnquiries.id, enquiryId))
          .returning();

        await insertAuditEventRow(
          {
            actor,
            domain: 'Sales',
            action: `Verified Guest Contact (${enquiryId})`,
            detail: 'Guest email and phone reachability verified by operator.',
          },
          tx
        );

        return mapEnquiryRow(updated[0]);
      }),
    { label: 'verify_enquiry_contact' }
  );
}

function validateEnquiryCommercialGates(params: {
  enq: EnquiryRecord;
  properties: Property[];
  rates: RateRecord[];
  availability: AvailabilityRecord[];
}): {
  quotedTotalUsd: number;
  supplierCostUsd: number;
  commissionUsd: number;
  quoteVersionHash: string;
  verifiedRate: RateRecord;
} {
  const { enq, properties, rates, availability } = params;
  if (!enq.contactVerified) {
    throw new Error('Mandatory guard: Verify guest contact before approving or confirming quotation.');
  }

  const today = getTodayIsoDate();
  const verifiedRate = rates.find(
    (r) =>
      r.propertyId === enq.propertyId &&
      r.roomCategoryId === enq.roomCategoryId &&
      r.status === 'VERIFIED' &&
      r.rateUsd !== null &&
      daysBetween(r.collectedAt, today) >= 0 &&
      daysBetween(r.collectedAt, today) <= RATE_TTL_DAYS &&
      isStayWindowCoveredByRate({
        validFrom: r.validFrom,
        validTo: r.validTo,
        checkIn: enq.checkIn,
        nights: enq.nights,
        today,
      })
  );
  if (!verifiedRate || !verifiedRate.rateUsd) {
    throw new Error(
      'BLOCKED_UNVERIFIED_RATE: No fresh (<=14d) verified rate triplet covers the requested stay dates.'
    );
  }

  const avail = evaluateAvailabilityWindow(
    availability,
    enq.propertyId,
    enq.roomCategoryId,
    enq.checkIn,
    enq.nights
  );
  if (!avail.quoteAllowed) {
    throw new Error(`Mandatory availability guard: ${avail.reason}`);
  }

  const prop = properties.find((p) => p.id === enq.propertyId);
  const room = prop?.rooms.find((r) => r.id === enq.roomCategoryId);
  if (!prop || !room) {
    throw new Error('Mandatory property guard: Commercial property or villa category not found.');
  }

  const computed = calculateMaldivesStayQuote({
    property: prop,
    nightlyBaseUsd: verifiedRate.rateUsd,
    mealPlan: enq.mealPlan,
    mealSupplementPerPaxNightUsd: room.mealPlanRatesUsd[enq.mealPlan],
    nights: enq.nights,
    adults: enq.adults,
    children: enq.children,
  });

  const quotedTotalUsd = enq.quotedTotalUsd ?? computed.guestTotalUsd;
  const supplierCostUsd = enq.supplierCostUsd ?? computed.supplierNetUsd;
  const commissionUsd = enq.commissionUsd ?? computed.agencyCommissionUsd;

  if (quotedTotalUsd <= 0 || supplierCostUsd <= 0 || quotedTotalUsd < supplierCostUsd || commissionUsd < 0) {
    throw new Error(
      'Mandatory margin guard: Quoted total must cover supplier cost floor with non-negative margin.'
    );
  }

  const quoteVersionHash = computeQuoteVersionHash({
    ...enq,
    quotedTotalUsd,
    supplierCostUsd,
    commissionUsd,
  });

  return {
    quotedTotalUsd,
    supplierCostUsd,
    commissionUsd,
    quoteVersionHash,
    verifiedRate,
  };
}

export async function approveEnquiryQuoteTx(params: {
  enquiryId: string;
  actor: string;
}): Promise<EnquiryRecord> {
  assertPersistenceAvailable();
  const { enquiryId, actor } = params;
  const approvedAt = nowStamp();

  if (!isDatabaseConfigured()) {
    const enq = memoryCommercial.enquiries.find((e) => e.id === enquiryId);
    if (!enq) throw new Error(`Enquiry ${enquiryId} not found.`);
    const gate = validateEnquiryCommercialGates({
      enq,
      properties: memoryCommercial.properties,
      rates: memoryCommercial.rates,
      availability: memoryCommercial.availability,
    });
    enq.quotedTotalUsd = gate.quotedTotalUsd;
    enq.supplierCostUsd = gate.supplierCostUsd;
    enq.commissionUsd = gate.commissionUsd;
    enq.quoteVersionHash = gate.quoteVersionHash;
    enq.approvedQuoteHash = gate.quoteVersionHash;
    enq.humanApprovedToSend = true;
    enq.approvedBy = actor;
    enq.approvedAt = approvedAt;
    enq.quoteStatus = 'Approved Ready';

    await insertAuditEventRow({
      actor,
      domain: 'Sales',
      action: `Human Approved Quotation ${enquiryId}`,
      detail: `Locked approval to quote version ${gate.quoteVersionHash} after verifying rate ${gate.verifiedRate.id}, availability, and contact.`,
    });
    return { ...enq };
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        const propRows = await tx.select().from(commercialProperties);
        const rateRows = await tx.select().from(rateRecords);
        const availRows = await tx.select().from(availabilityRecords);
        const enqRows = await tx
          .select()
          .from(commercialEnquiries)
          .where(eq(commercialEnquiries.id, enquiryId))
          .limit(1);

        if (enqRows.length === 0) {
          throw new Error(`Enquiry ${enquiryId} not found.`);
        }

        const enq = mapEnquiryRow(enqRows[0]);
        const gate = validateEnquiryCommercialGates({
          enq,
          properties: propRows.map(mapPropertyRow),
          rates: rateRows.map(mapRateRow),
          availability: availRows.map(mapAvailabilityRow),
        });

        const updated = await tx
          .update(commercialEnquiries)
          .set({
            quotedTotalUsd: gate.quotedTotalUsd,
            supplierCostUsd: gate.supplierCostUsd,
            commissionUsd: gate.commissionUsd,
            quoteVersionHash: gate.quoteVersionHash,
            approvedQuoteHash: gate.quoteVersionHash,
            humanApprovedToSend: true,
            approvedBy: actor,
            approvedAt,
            quoteStatus: 'Approved Ready',
            updatedAt: new Date(),
          })
          .where(eq(commercialEnquiries.id, enquiryId))
          .returning();

        await insertAuditEventRow(
          {
            actor,
            domain: 'Sales',
            action: `Human Approved Quotation ${enquiryId}`,
            detail: `Locked approval to quote version ${gate.quoteVersionHash} after verifying rate ${gate.verifiedRate.id}, availability, and contact.`,
          },
          tx
        );

        return mapEnquiryRow(updated[0]);
      }),
    { label: 'approve_enquiry_quote' }
  );
}

export async function validateEnquiryForBooking(params: {
  enquiryId: string;
  bookingConfirmationRef: string;
  txOverride?: any;
}): Promise<EnquiryRecord> {
  assertPersistenceAvailable();
  const { enquiryId, bookingConfirmationRef, txOverride } = params;
  const confRef = bookingConfirmationRef.trim();
  if (confRef.length < 4) {
    throw new Error(
      'Mandatory booking confirmation guard: Provide a valid resort/supplier confirmation reference (minimum 4 characters).'
    );
  }

  let state: CommercialState;
  if (txOverride && isDatabaseConfigured()) {
    const propRows = await txOverride.select().from(commercialProperties);
    const rateRows = await txOverride.select().from(rateRecords);
    const availRows = await txOverride.select().from(availabilityRecords);
    const enqRows = await txOverride.select().from(commercialEnquiries);
    state = {
      properties: propRows.map(mapPropertyRow),
      rates: rateRows.map(mapRateRow),
      availability: availRows.map(mapAvailabilityRow),
      enquiries: enqRows.map(mapEnquiryRow),
    };
  } else {
    state = await getCommercialState();
  }

  const enq = state.enquiries.find((e) => e.id === enquiryId);
  if (!enq) {
    throw new Error(`Enquiry ${enquiryId} not found.`);
  }
  if (enq.quoteStatus === 'Booked') {
    throw new Error(`Enquiry ${enquiryId} is already booked.`);
  }
  if (!enq.humanApprovedToSend || enq.quoteStatus !== 'Approved Ready') {
    throw new Error(
      'Mandatory booking guard: Enquiry must hold an active human-approved quotation before confirming booking.'
    );
  }

  const gate = validateEnquiryCommercialGates({
    enq,
    properties: state.properties,
    rates: state.rates,
    availability: state.availability,
  });

  if (!enq.approvedQuoteHash || enq.approvedQuoteHash !== gate.quoteVersionHash) {
    throw new Error(
      'Mandatory quote-lock guard: Quotation details changed since human approval. Re-approve current quote version before booking.'
    );
  }

  return enq;
}

export async function markEnquiryBookedTx(params: {
  enquiryId: string;
  bookingConfirmationRef: string;
  actor?: string;
  txOverride?: any;
}): Promise<void> {
  assertPersistenceAvailable();
  const { enquiryId, bookingConfirmationRef, actor, txOverride } = params;
  const confRef = bookingConfirmationRef.trim();
  if (confRef.length < 4) {
    throw new Error('Mandatory booking confirmation reference is required.');
  }

  if (!isDatabaseConfigured()) {
    const enq = memoryCommercial.enquiries.find((e) => e.id === enquiryId);
    if (!enq) throw new Error(`Enquiry ${enquiryId} not found.`);
    if (enq.quoteStatus === 'Booked') {
      throw new Error(`Enquiry ${enquiryId} is already booked.`);
    }
    enq.quoteStatus = 'Booked';
    enq.bookingConfirmationRef = confRef;
    if (actor) {
      await insertAuditEventRow({
        actor,
        domain: 'Sales',
        action: `Confirmed Booking Evidence (${enquiryId})`,
        detail: `Recorded supplier confirmation reference ${confRef}.`,
      });
    }
    return;
  }

  if (!txOverride) {
    await ensureCommercialBaselineSeeded();
    await ensureFinanceSeeded();
  }

  const runInTx = async (tx: any) => {
    const updated = await tx
      .update(commercialEnquiries)
      .set({
        quoteStatus: 'Booked',
        bookingConfirmationRef: confRef,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(commercialEnquiries.id, enquiryId),
          ne(commercialEnquiries.quoteStatus, 'Booked')
        )
      )
      .returning({ id: commercialEnquiries.id });

    if (updated.length === 0) {
      throw new Error(`Enquiry ${enquiryId} not found or already booked.`);
    }

    if (actor) {
      await insertAuditEventRow(
        {
          actor,
          domain: 'Sales',
          action: `Confirmed Booking Evidence (${enquiryId})`,
          detail: `Recorded supplier confirmation reference ${confRef}.`,
        },
        tx
      );
    }
  };

  if (txOverride) {
    await runInTx(txOverride);
    return;
  }

  await withTransientDbRetry(() => db.transaction(runInTx), {
    label: 'mark_enquiry_booked',
  });
}

export async function confirmBookingAtomicTx<T>(params: {
  enquiryId: string;
  bookingConfirmationRef: string;
  actor: string;
  createFinanceRecord: (txOverride?: any) => Promise<T>;
}): Promise<T> {
  assertPersistenceAvailable();
  const { enquiryId, bookingConfirmationRef, actor, createFinanceRecord } = params;

  if (!isDatabaseConfigured()) {
    await validateEnquiryForBooking({ enquiryId, bookingConfirmationRef });
    const financeResult = await createFinanceRecord();
    await markEnquiryBookedTx({ enquiryId, bookingConfirmationRef, actor });
    return financeResult;
  }

  await ensureCommercialBaselineSeeded();
  await ensureFinanceSeeded();

  return withTransientDbRetry(
    async () =>
      db.transaction(async (tx) => {
        await validateEnquiryForBooking({
          enquiryId,
          bookingConfirmationRef,
          txOverride: tx,
        });
        const financeResult = await createFinanceRecord(tx);
        await markEnquiryBookedTx({
          enquiryId,
          bookingConfirmationRef,
          actor,
          txOverride: tx,
        });
        return financeResult;
      }),
    { label: 'confirm_booking_atomic' }
  );
}
