import crypto from 'node:crypto';
import { count, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  tenantAuditLog, tenantBookingAttributions, tenantLeads, tenantPerformanceSnapshots, tenants,
} from '../db/schema.ts';

function asDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = value instanceof Date ? value : new Date(String(value));
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export interface PartnerPerformanceMetrics {
  leadCount: number;
  qualifiedLeadCount: number;
  bookingCount: number;
  responseSlaPct: number | null;
  bookingProfitMarginUsd: number;
  partnerShareUsd: number;
  platformShareUsd: number;
  periodStart: Date | null;
  periodEnd: Date | null;
}

/** Read live metrics from tenant-scoped leads and finance-reconciled attributions. */
export async function loadPartnerPerformanceMetrics(executor: any, tenantId: string): Promise<PartnerPerformanceMetrics> {
  const [leadMetrics] = await executor.select({
    leadCount: count(),
    qualifiedLeadCount: sql<number>`count(*) filter (where ${tenantLeads.qualified} = true)`,
    bookingCount: sql<number>`count(*) filter (where ${tenantLeads.bookingStatus} = 'confirmed' and ${tenantLeads.verifiedBookingAt} is not null)`,
    responseSlaPct: sql<number | null>`case when count(*) = 0 then null else 100.0 * count(*) filter (where ${tenantLeads.firstRespondedAt} is not null and ${tenantLeads.firstRespondedAt} <= ${tenantLeads.receivedAt} + interval '15 minutes') / count(*) end`,
    periodStart: sql<Date | null>`min(${tenantLeads.receivedAt})`,
    periodEnd: sql<Date | null>`max(${tenantLeads.receivedAt})`,
  }).from(tenantLeads).where(eq(tenantLeads.tenantId, tenantId));
  const [financial] = await executor.select({
    bookingProfitMarginUsd: sql<number>`coalesce(sum(${tenantBookingAttributions.profitMarginUsd}), 0)`,
    partnerShareUsd: sql<number>`coalesce(sum(${tenantBookingAttributions.partnerShareUsd}), 0)`,
    platformShareUsd: sql<number>`coalesce(sum(${tenantBookingAttributions.platformShareUsd}), 0)`,
  }).from(tenantBookingAttributions).where(eq(tenantBookingAttributions.tenantId, tenantId));
  return {
    leadCount: Number(leadMetrics?.leadCount || 0),
    qualifiedLeadCount: Number(leadMetrics?.qualifiedLeadCount || 0),
    bookingCount: Number(leadMetrics?.bookingCount || 0),
    responseSlaPct: leadMetrics?.responseSlaPct == null ? null : Number(leadMetrics.responseSlaPct),
    bookingProfitMarginUsd: Number(financial?.bookingProfitMarginUsd || 0),
    partnerShareUsd: Number(financial?.partnerShareUsd || 0),
    platformShareUsd: Number(financial?.platformShareUsd || 0),
    periodStart: asDate(leadMetrics?.periodStart),
    periodEnd: asDate(leadMetrics?.periodEnd),
  };
}

export function isPartnerPerformanceSnapshotCurrent(snapshot: any, metrics: PartnerPerformanceMetrics): boolean {
  const sameNumber = (a: unknown, b: unknown) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.005;
  return Boolean(
    snapshot?.dataStatus === 'verified' &&
    snapshot?.periodEnd && metrics.periodEnd &&
    (asDate(snapshot.periodEnd)?.getTime() ?? 0) >= metrics.periodEnd.getTime() &&
    Number(snapshot.leadCount) === metrics.leadCount &&
    Number(snapshot.qualifiedLeadCount) === metrics.qualifiedLeadCount &&
    Number(snapshot.bookingCount) === metrics.bookingCount &&
    sameNumber(snapshot.responseSlaPct, metrics.responseSlaPct) &&
    sameNumber(snapshot.bookingProfitMarginUsd, metrics.bookingProfitMarginUsd) &&
    sameNumber(snapshot.partnerShareUsd, metrics.partnerShareUsd) &&
    sameNumber(snapshot.platformShareUsd, metrics.platformShareUsd),
  );
}

/**
 * A platform-owner-reviewed snapshot. The response SLA includes operator
 * attestations, so the owner must review the evidence note before marking it
 * verified. The snapshot becomes stale as soon as underlying metrics change.
 */
export async function createVerifiedPartnerPerformanceSnapshot(input: {
  tenantId: string;
  actorEmail: string;
  verificationNote: string;
}) {
  return db.transaction(async (tx) => {
    const [partner] = await tx.select({ id: tenants.id, tenantType: tenants.tenantType, status: tenants.status })
      .from(tenants).where(eq(tenants.id, input.tenantId)).limit(1);
    if (!partner || partner.tenantType !== 'partner' || partner.status !== 'active') {
      throw new Error('PARTNER_NOT_ACTIVE');
    }
    const metrics = await loadPartnerPerformanceMetrics(tx, input.tenantId);
    if (!metrics.leadCount || !metrics.periodStart || !metrics.periodEnd || metrics.responseSlaPct === null) {
      throw new Error('PERFORMANCE_DATA_UNAVAILABLE');
    }
    const reviewedAt = new Date();
    const snapshotPeriodEnd = new Date(Math.max(reviewedAt.getTime(), metrics.periodStart.getTime() + 1));
    const dataHash = crypto.createHash('sha256').update(JSON.stringify({
      leadCount: metrics.leadCount, qualifiedLeadCount: metrics.qualifiedLeadCount,
      bookingCount: metrics.bookingCount, responseSlaPct: metrics.responseSlaPct,
      bookingProfitMarginUsd: metrics.bookingProfitMarginUsd,
      partnerShareUsd: metrics.partnerShareUsd, platformShareUsd: metrics.platformShareUsd,
      periodStart: metrics.periodStart.toISOString(), metricsPeriodEnd: metrics.periodEnd.toISOString(),
    })).digest('hex');
    const id = crypto.randomUUID();
    await tx.insert(tenantPerformanceSnapshots).values({
      id, tenantId: input.tenantId, periodStart: metrics.periodStart, periodEnd: snapshotPeriodEnd,
      dataStatus: 'verified', leadCount: metrics.leadCount, qualifiedLeadCount: metrics.qualifiedLeadCount,
      bookingCount: metrics.bookingCount, bookingProfitMarginUsd: metrics.bookingProfitMarginUsd,
      partnerShareUsd: metrics.partnerShareUsd, responseSlaPct: metrics.responseSlaPct,
      sourceReference: JSON.stringify({
        reviewType: 'platform_owner_manual_review', verifiedByEmail: input.actorEmail,
        verificationNote: input.verificationNote, responseSlaBasis: 'operator_attested_first_response',
        bookingBasis: 'finance_reconciled_attributions', dataHash,
      }),
      verifiedAt: reviewedAt,
    });
    await tx.insert(tenantAuditLog).values({
      id: crypto.randomUUID(), tenantId: input.tenantId, actorEmail: input.actorEmail,
      action: 'partner.performance_snapshot_verified', targetType: 'tenant_performance_snapshot', targetId: id,
      detailsJson: JSON.stringify({ ...metrics, dataHash, verificationNote: input.verificationNote }),
    });
    return { id, ...metrics, dataStatus: 'verified', periodEnd: snapshotPeriodEnd, dataHash, verifiedAt: reviewedAt };
  });
}
