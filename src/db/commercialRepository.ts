import { asc, desc, eq } from 'drizzle-orm';
import { db, isDatabaseConfigured, withTransientDbRetry } from './index.ts';
import {
  availabilityRecords,
  commercialEnquiries,
  commercialProperties,
  rateRecords,
} from './schema.ts';
import { insertAuditEventRow } from './financeRepository.ts';
import {
  INITIAL_AVAILABILITY,
  INITIAL_ENQUIRIES,
  INITIAL_PROPERTIES,
  INITIAL_RATES,
} from '../data/seedData.ts';
import {
  evaluateAvailabilityWindow,
  evaluateRateTriplet,
  getTodayIsoDate,
} from '../engine/atollEngine.ts';
import { hashContactSha256 } from '../utils/hash.ts';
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
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${getTodayIsoDate()} ${hh}:${mm}`;
}

function buildEnquiryContactHash(email: string, phone: string, guestName: string): string {
  const normalizedPhone = phone.replace(/\D/g, '');
  const seed = normalizedPhone || email.trim().toLowerCase() || guestName.trim().toLowerCase();
  return hashContactSha256(seed, 'enq_', 16);
}

// In-memory store used only when Cloud SQL is not configured in the runtime environment
const memoryCommercial: CommercialState = {
  properties: INITIAL_PROPERTIES.map((p) => ({
    ...p,
    rooms: p.rooms.map((r) => ({ ...r, mealPlanRatesUsd: { ...r.mealPlanRatesUsd } })),
  })),
  rates: INITIAL_RATES.map((r) => ({ ...r })),
  availability: INITIAL_AVAILABILITY.map((a) => ({ ...a })),
  enquiries: INITIAL_ENQUIRIES.map((e) => ({ ...e })),
};

let commercialSeedPromise: Promise<void> | null = null;

async function ensureCommercialBaselineSeeded(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (commercialSeedPromise) return commercialSeedPromise;

  commercialSeedPromise = withTransientDbRetry(async () => {
    const existingProps = await db.select({ id: commercialProperties.id }).from(commercialProperties).limit(1);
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

    const existingRates = await db.select({ id: rateRecords.id }).from(rateRecords).limit(1);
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
          INITIAL_ENQUIRIES.map((e) => ({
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
          }))
        )
        .onConflictDoNothing();
    }
  }, { label: 'seed_commercial' }).catch((err) => {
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
  };
}

export async function getCommercialState(): Promise<CommercialState> {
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
  await withTransientDbRetry(
    async () => {
      await db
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
    },
    { label: 'upsert_commercial_property' }
  );

  await insertAuditEventRow({
    actor,
    domain: 'Rates',
    action: `Interfaced Commercial Property: ${property.name}`,
    detail: `${property.kind} (${property.atoll}, $${property.greenTaxPerPaxNightUsd} Green Tax) saved to PostgreSQL.`,
  });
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
  const existingRates = await withTransientDbRetry(
    async () => (await db.select().from(rateRecords)).map(mapRateRow),
    { label: 'load_rates_for_ingest' }
  );

  const newId = `RT-2026-${String(existingRates.length + 1).padStart(3, '0')}-${Date.now()
    .toString(36)
    .slice(-3)
    .toUpperCase()}`;
  const evaluated = evaluateRateTriplet({ ...candidate, id: newId }, existingRates);

  await withTransientDbRetry(
    async () => {
      await db.insert(rateRecords).values({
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
    },
    { label: 'insert_rate_record' }
  );

  await insertAuditEventRow({
    actor: evaluated.tierViolation ? `${actor} · JEV-SECURITY` : actor,
    domain: 'Rates',
    action: evaluated.tierViolation
      ? `Blocked Source-Tier Violation (${evaluated.record.id})`
      : `Ingested Rate ${evaluated.record.id} (${evaluated.record.status})`,
    detail:
      evaluated.record.status === 'VERIFIED'
        ? `Verified fresh triplet $${evaluated.record.rateUsd} (${evaluated.record.taxRuleVersion}).`
        : evaluated.record.blockReason || 'Rate blocked by provenance/TTL guard.',
  });

  return evaluated;
}

export async function updateAvailabilityRecordTx(params: {
  record: AvailabilityRecord;
  actor: string;
  userId: number | null;
}): Promise<AvailabilityRecord> {
  const { record, actor, userId } = params;
  if (!ALLOWED_AVAILABILITY_STATES.has(record.state)) {
    throw new Error('Availability state must be Available, Restricted, Stop Sale, Unknown, or Expired.');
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
    const idx = memoryCommercial.availability.findIndex((a) => a.id === normalized.id);
    if (idx === -1) {
      memoryCommercial.availability.push(normalized);
    } else {
      memoryCommercial.availability[idx] = normalized;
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
  await withTransientDbRetry(
    async () => {
      await db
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
          target: availabilityRecords.id,
          set: {
            state: normalized.state,
            source: normalized.source,
            verifiedAt: normalized.verifiedAt,
            restrictionNote: normalized.restrictionNote ?? null,
            minStayNights: normalized.minStayNights ?? null,
            updatedByUserId: userId,
            updatedAt: new Date(),
          },
        });
    },
    { label: 'upsert_availability_record' }
  );

  await insertAuditEventRow({
    actor,
    domain: 'Availability',
    action: `Updated ${normalized.date} to ${normalized.state}`,
    detail: `${normalized.propertyId} · ${normalized.roomCategoryId} via ${normalized.source}`,
  });

  return normalized;
}

export async function createEnquiryTx(params: {
  payload: Omit<EnquiryRecord, 'id' | 'receivedAt'>;
  actor: string;
  userId: number | null;
}): Promise<EnquiryRecord> {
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

  if (!isDatabaseConfigured()) {
    const id = `ENQ-2611-${String(88 + memoryCommercial.enquiries.length).padStart(3, '0')}`;
    const created: EnquiryRecord = {
      ...payload,
      id,
      receivedAt,
      humanApprovedToSend: false, // Draft-only invariant enforced server-side
      approvedBy: undefined,
      approvedAt: undefined,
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
  const existing = await db.select({ id: commercialEnquiries.id }).from(commercialEnquiries);
  const id = `ENQ-2611-${String(88 + existing.length).padStart(3, '0')}-${Date.now()
    .toString(36)
    .slice(-3)
    .toUpperCase()}`;

  const created: EnquiryRecord = {
    ...payload,
    id,
    receivedAt,
    humanApprovedToSend: false,
    approvedBy: undefined,
    approvedAt: undefined,
  };

  await withTransientDbRetry(
    async () => {
      await db.insert(commercialEnquiries).values({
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
        createdByUserId: userId,
      });
    },
    { label: 'insert_commercial_enquiry' }
  );

  await insertAuditEventRow({
    actor,
    domain: 'Sales',
    action: `Ingested ${created.channel} Enquiry ${created.id}`,
    detail: `${created.guestName} · ${created.nights} nights from ${created.checkIn} (human_approved_to_send = false).`,
  });

  return created;
}

export async function verifyEnquiryContactTx(params: {
  enquiryId: string;
  actor: string;
}): Promise<EnquiryRecord> {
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
  const rows = await db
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

  const updated = await withTransientDbRetry(
    async () =>
      db
        .update(commercialEnquiries)
        .set({
          contactVerified: true,
          quoteStatus: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(commercialEnquiries.id, enquiryId))
        .returning(),
    { label: 'verify_enquiry_contact' }
  );

  await insertAuditEventRow({
    actor,
    domain: 'Sales',
    action: `Verified Guest Contact (${enquiryId})`,
    detail: 'Guest email and phone reachability verified by operator.',
  });
  return mapEnquiryRow(updated[0]);
}

export async function approveEnquiryQuoteTx(params: {
  enquiryId: string;
  actor: string;
}): Promise<EnquiryRecord> {
  const { enquiryId, actor } = params;
  const approvedAt = nowStamp();

  const state = await getCommercialState();
  const enq = state.enquiries.find((e) => e.id === enquiryId);
  if (!enq) {
    throw new Error(`Enquiry ${enquiryId} not found.`);
  }
  if (!enq.contactVerified) {
    throw new Error('Mandatory guard: Verify guest contact before approving quotation.');
  }

  const verifiedRate = state.rates.find(
    (r) =>
      r.propertyId === enq.propertyId &&
      r.roomCategoryId === enq.roomCategoryId &&
      r.status === 'VERIFIED'
  );
  if (!verifiedRate || !verifiedRate.rateUsd) {
    throw new Error('BLOCKED_UNVERIFIED_RATE: No fresh verified rate triplet for selected villa.');
  }

  const avail = evaluateAvailabilityWindow(
    state.availability,
    enq.propertyId,
    enq.roomCategoryId,
    enq.checkIn,
    enq.nights
  );
  if (!avail.quoteAllowed) {
    throw new Error(`Mandatory availability guard: ${avail.reason}`);
  }

  if (!isDatabaseConfigured()) {
    const memEnq = memoryCommercial.enquiries.find((e) => e.id === enquiryId)!;
    memEnq.humanApprovedToSend = true;
    memEnq.approvedBy = actor;
    memEnq.approvedAt = approvedAt;
    memEnq.quoteStatus = 'Approved Ready';
    await insertAuditEventRow({
      actor,
      domain: 'Sales',
      action: `Human Approved Quotation ${enquiryId}`,
      detail: 'Set human_approved_to_send = true after verifying rate freshness, availability, and contact.',
    });
    return { ...memEnq };
  }

  const updated = await withTransientDbRetry(
    async () =>
      db
        .update(commercialEnquiries)
        .set({
          humanApprovedToSend: true,
          approvedBy: actor,
          approvedAt,
          quoteStatus: 'Approved Ready',
          updatedAt: new Date(),
        })
        .where(eq(commercialEnquiries.id, enquiryId))
        .returning(),
    { label: 'approve_enquiry_quote' }
  );

  await insertAuditEventRow({
    actor,
    domain: 'Sales',
    action: `Human Approved Quotation ${enquiryId}`,
    detail: 'Set human_approved_to_send = true after verifying rate freshness, availability, and contact.',
  });
  return mapEnquiryRow(updated[0]);
}

export async function markEnquiryBookedTx(params: {
  enquiryId: string;
}): Promise<void> {
  const { enquiryId } = params;
  if (!isDatabaseConfigured()) {
    const enq = memoryCommercial.enquiries.find((e) => e.id === enquiryId);
    if (enq) enq.quoteStatus = 'Booked';
    return;
  }

  await ensureCommercialBaselineSeeded();
  await withTransientDbRetry(
    async () => {
      await db
        .update(commercialEnquiries)
        .set({
          quoteStatus: 'Booked',
          updatedAt: new Date(),
        })
        .where(eq(commercialEnquiries.id, enquiryId));
    },
    { label: 'mark_enquiry_booked' }
  );
}
