import type { Application, Response } from 'express';
import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import crypto from 'crypto';
import { resolveTxt } from 'node:dns/promises';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireAuth } from '../middleware/auth.ts';
import { requireTenantAccess } from '../middleware/tenantAccess.ts';
import { evaluateSubdomainReleaseEligibility, isValidProfitMarginSplit, normalizeRequestHostname } from './tenantPolicy.ts';
import { isCurrentEvidenceBackedSupplierRate } from './partnerEntitlementPolicy.ts';
import { createVerifiedPartnerPerformanceSnapshot, isPartnerPerformanceSnapshotCurrent, loadPartnerPerformanceMetrics } from './partnerPerformance.ts';
import { fetchGoogleAdsCampaignMetrics, fetchYandexDirectCampaignMetrics } from './adsProviderClients.ts';
import { decryptLeadContact, parseLeadContactKeyring } from './tenantLeadContactCrypto.ts';
import { db } from '../db/index.ts';
import { findTenantDomainByHostname } from '../db/tenantRepository.ts';
import {
  commercialProperties, rateRecords, tenantPropertyEntitlements, tenants, tenantDomains, tenantMemberships, tenantContacts,
  bookingFinanceLinks, journalEntries, bankFeedLines,
  tenantSubdomains, tenantSubdomainAllocations, tenantSubdomainRequests,
  tenantPerformanceSnapshots, tenantGrowthPolicies, tenantCommissionTerms, tenantAuditLog, tenantLeads, tenantBookingAttributions,
} from '../db/schema.ts';

async function partnerLeadMetrics(tenantId: string) {
  const [rows, shares] = await Promise.all([
    db.select({
      leadCount: count(),
      qualifiedLeadCount: sql<number>`count(*) filter (where ${tenantLeads.qualified} = true)`,
      bookingCount: sql<number>`count(*) filter (where ${tenantLeads.bookingStatus} = 'confirmed' and ${tenantLeads.verifiedBookingAt} is not null)`,
      bookingProfitMarginUsd: sql<number>`coalesce(sum(${tenantLeads.bookingProfitMarginUsd}) filter (where ${tenantLeads.bookingStatus} = 'confirmed' and ${tenantLeads.verifiedBookingAt} is not null), 0)`,
      conversionPct: sql<number | null>`case when count(*) = 0 then null else 100.0 * count(*) filter (where ${tenantLeads.bookingStatus} = 'confirmed' and ${tenantLeads.verifiedBookingAt} is not null) / count(*) end`,
      responseSlaPct: sql<number | null>`case when count(*) = 0 then null else 100.0 * count(*) filter (where ${tenantLeads.firstRespondedAt} is not null and ${tenantLeads.firstRespondedAt} <= ${tenantLeads.receivedAt} + interval '15 minutes') / count(*) end`,
      periodStart: sql<Date | null>`min(${tenantLeads.receivedAt})`,
      periodEnd: sql<Date | null>`max(${tenantLeads.receivedAt})`,
    }).from(tenantLeads).where(eq(tenantLeads.tenantId, tenantId)),
    db.select({
      partnerShareUsd: sql<number>`coalesce(sum(${tenantBookingAttributions.partnerShareUsd}), 0)`,
      platformShareUsd: sql<number>`coalesce(sum(${tenantBookingAttributions.platformShareUsd}), 0)`,
    }).from(tenantBookingAttributions).where(eq(tenantBookingAttributions.tenantId, tenantId)),
  ]);
  return {
    ...(rows[0] || { leadCount: 0, qualifiedLeadCount: 0, bookingCount: 0, bookingProfitMarginUsd: 0, conversionPct: null, responseSlaPct: null, periodStart: null, periodEnd: null }),
    partnerShareUsd: shares[0]?.partnerShareUsd ?? 0,
    platformShareUsd: shares[0]?.platformShareUsd ?? 0,
  };
}

function platformOwner(req: AuthRequest, res: Response): boolean {
  if (req.tenant?.type !== 'platform' || req.tenant.role !== 'platform_superuser') {
    res.status(403).json({ error: 'Platform owner access is required.' });
    return false;
  }
  return true;
}

async function createOrReinvitePartnerMembership(input: {
  tenantId: string; email: string; role: string; actorEmail: string;
}) {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(tenantMemberships).where(and(
      eq(tenantMemberships.tenantId, input.tenantId), eq(tenantMemberships.email, input.email),
    )).limit(1);
    let membershipId: string;
    let action: string;
    if (existing) {
      if (existing.status !== 'suspended') throw new Error('MEMBERSHIP_ALREADY_EXISTS');
      membershipId = existing.id;
      action = 'partner.member_reinvited';
      await tx.update(tenantMemberships).set({
        role: input.role, status: 'invited', userId: null, updatedAt: new Date(),
      }).where(eq(tenantMemberships.id, existing.id));
    } else {
      membershipId = crypto.randomUUID();
      action = 'partner.member_invited';
      await tx.insert(tenantMemberships).values({
        id: membershipId, tenantId: input.tenantId, email: input.email, role: input.role, status: 'invited',
      });
    }
    await tx.insert(tenantAuditLog).values({
      id: crypto.randomUUID(), tenantId: input.tenantId, actorEmail: input.actorEmail,
      action, targetType: 'tenant_membership', targetId: membershipId,
      detailsJson: JSON.stringify({ email: input.email, role: input.role }),
    });
    return { id: membershipId, email: input.email, role: input.role, status: 'invited' as const };
  });
}

async function suspendPartnerMembership(input: {
  tenantId: string; membershipId: string; actorEmail: string; preventSelfRemoval: boolean;
}) {
  return db.transaction(async (tx) => {
    const [membership] = await tx.select().from(tenantMemberships).where(and(
      eq(tenantMemberships.id, input.membershipId), eq(tenantMemberships.tenantId, input.tenantId),
    )).limit(1);
    if (!membership) throw new Error('MEMBERSHIP_NOT_FOUND');
    if (input.preventSelfRemoval && membership.email.toLowerCase() === input.actorEmail.toLowerCase()) {
      throw new Error('CANNOT_REMOVE_SELF');
    }
    if (membership.status === 'suspended') return { id: membership.id, status: 'suspended' as const };
    if (membership.role === 'partner_admin' && membership.status === 'active') {
      const admins = await tx.select({ id: tenantMemberships.id }).from(tenantMemberships).where(and(
        eq(tenantMemberships.tenantId, input.tenantId), eq(tenantMemberships.role, 'partner_admin'), eq(tenantMemberships.status, 'active'),
      ));
      if (admins.length <= 1) throw new Error('LAST_PARTNER_ADMIN');
    }
    await tx.update(tenantMemberships).set({ status: 'suspended', updatedAt: new Date() })
      .where(eq(tenantMemberships.id, membership.id));
    await tx.insert(tenantAuditLog).values({
      id: crypto.randomUUID(), tenantId: input.tenantId, actorEmail: input.actorEmail,
      action: 'partner.member_suspended', targetType: 'tenant_membership', targetId: membership.id,
      detailsJson: JSON.stringify({ email: membership.email, role: membership.role, previousStatus: membership.status }),
    });
    return { id: membership.id, status: 'suspended' as const };
  });
}



export function registerTenantDashboardRoutes(app: Application) {
  // Invitees claim a pending membership only after authenticating with the
  // exact invited, verified email on that tenant's already-verified domain.

  app.get('/api/tenant/invitations/status', requireAuth, async (req: AuthRequest, res) => {
    const email = String(req.user?.email || '').trim().toLowerCase();
    if (!email || req.user?.email_verified !== true) return res.status(403).json({ error: 'A verified invited email is required.' });
    const hostname = normalizeRequestHostname(String(req.headers.host || ''));
    if (!hostname) return res.status(404).json({ error: 'Workspace domain is not recognized.' });
    try {
      const domain = await findTenantDomainByHostname(hostname);
      if (!domain || domain.tenantType !== 'partner' || domain.tenantStatus !== 'active' || !domain.domainVerifiedAt) {
        return res.json({ pending: false });
      }
      const [membership] = await db.select({ role: tenantMemberships.role }).from(tenantMemberships).where(and(
        eq(tenantMemberships.tenantId, domain.tenantId), eq(tenantMemberships.email, email), eq(tenantMemberships.status, 'invited'),
      )).limit(1);
      return res.json({ pending: Boolean(membership), role: membership?.role || null, workspace: hostname });
    } catch (error) {
      console.error('Partner invitation status lookup failed:', error);
      return res.status(503).json({ error: 'Invitation status is temporarily unavailable.' });
    }
  });

  app.post('/api/tenant/invitations/accept', requireAuth, async (req: AuthRequest, res) => {
    const email = String(req.user?.email || '').trim().toLowerCase();
    if (!email || req.user?.email_verified !== true) return res.status(403).json({ error: 'A verified invited email is required.' });
    const hostname = normalizeRequestHostname(String(req.headers.host || ''));
    if (!hostname) return res.status(404).json({ error: 'Workspace domain is not recognized.' });
    try {
      const domain = await findTenantDomainByHostname(hostname);
      if (!domain || domain.tenantType !== 'partner' || domain.tenantStatus !== 'active' || !domain.domainVerifiedAt) {
        return res.status(403).json({ error: 'A verified active partner workspace is required.' });
      }
      const membership = await db.transaction(async (tx) => {
        const [accepted] = await tx.update(tenantMemberships).set({
          status: 'active', userId: req.dbUser?.id ?? null, updatedAt: new Date(),
        }).where(and(
          eq(tenantMemberships.tenantId, domain.tenantId),
          eq(tenantMemberships.email, email),
          eq(tenantMemberships.status, 'invited'),
        )).returning({ id: tenantMemberships.id, role: tenantMemberships.role });
        if (!accepted) return null;
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: domain.tenantId, actorEmail: email,
          action: 'partner.invitation_accepted', targetType: 'tenant_membership', targetId: accepted.id,
          detailsJson: JSON.stringify({ role: accepted.role, hostname }),
        });
        return accepted;
      });
      if (!membership) return res.status(404).json({ error: 'No pending invitation exists for this verified email on this workspace.' });
      return res.json({ accepted: true, role: membership.role, workspace: hostname });
    } catch (error) {
      console.error('Partner invitation acceptance failed:', error);
      return res.status(503).json({ error: 'Invitation acceptance is temporarily unavailable.' });
    }
  });

  app.post('/api/platform/partners/:tenantId/commission-terms', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const partnerSharePct = Number(req.body?.partnerSharePct);
    const platformSharePct = Number(req.body?.platformSharePct);
    const contractReference = String(req.body?.contractReference || '').trim();
    if (!Number.isFinite(partnerSharePct) || !Number.isFinite(platformSharePct) ||
        !isValidProfitMarginSplit(partnerSharePct, platformSharePct) || contractReference.length < 8 || contractReference.length > 240) {
      return res.status(400).json({ error: 'Provide a 100% booking-profit-margin split, platform share no greater than 60%, and a contract reference.' });
    }
    try {
      const [partner] = await db.select({ id: tenants.id }).from(tenants)
        .where(and(eq(tenants.id, req.params.tenantId), eq(tenants.tenantType, 'partner'))).limit(1);
      if (!partner) return res.status(404).json({ error: 'Partner tenant not found.' });
      // Apply new terms prospectively from this transaction; historical booking
      // attributions retain their immutable percentage and amount snapshots.
      const effectiveFrom = new Date();
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.update(tenantCommissionTerms).set({ effectiveTo: effectiveFrom })
          .where(and(eq(tenantCommissionTerms.tenantId, partner.id), isNull(tenantCommissionTerms.effectiveTo)));
        await tx.insert(tenantCommissionTerms).values({
          id, tenantId: partner.id, partnerSharePct, platformSharePct, effectiveFrom,
          contractReference, approvedByEmail: String(req.user?.email || '').toLowerCase(), approvedAt: new Date(),
        });
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: partner.id, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'commission_terms.updated', targetType: 'tenant_commission_terms', targetId: id,
          detailsJson: JSON.stringify({ partnerSharePct, platformSharePct, basis: 'booking_profit_margin', contractReference, effectiveFrom }),
        });
      });
      return res.status(201).json({ id, partnerSharePct, platformSharePct, effectiveFrom, contractReference });
    } catch (error) {
      console.error('Commission terms update failed:', error);
      return res.status(503).json({ error: 'Unable to update partner commission terms.' });
    }
  });

  app.post('/api/platform/partners/:tenantId/properties/:propertyId/revoke', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const note = String(req.body?.decisionNote || '').trim();
    if (note.length < 8 || note.length > 500) return res.status(400).json({ error: 'A revocation reason of 8–500 characters is required.' });
    try {
      await db.transaction(async (tx) => {
        const [entitlement] = await tx.select().from(tenantPropertyEntitlements).where(and(
          eq(tenantPropertyEntitlements.tenantId, req.params.tenantId),
          eq(tenantPropertyEntitlements.propertyId, req.params.propertyId),
          eq(tenantPropertyEntitlements.status, 'active'),
        )).limit(1);
        if (!entitlement) throw new Error('ENTITLEMENT_NOT_FOUND');
        const allocations = await tx.select({ allocationId: tenantSubdomainAllocations.id, subdomainId: tenantSubdomains.id, hostname: tenantSubdomains.hostname })
          .from(tenantSubdomainAllocations).innerJoin(tenantSubdomains, eq(tenantSubdomainAllocations.subdomainId, tenantSubdomains.id))
          .where(and(eq(tenantSubdomainAllocations.tenantId, req.params.tenantId),
            eq(tenantSubdomains.propertyId, req.params.propertyId), eq(tenantSubdomainAllocations.status, 'active')));
        for (const allocation of allocations) {
          await tx.update(tenantSubdomainAllocations).set({ status: 'revoked', revokedAt: new Date() })
            .where(eq(tenantSubdomainAllocations.id, allocation.allocationId));
          await tx.update(tenantSubdomains).set({ status: 'available' }).where(eq(tenantSubdomains.id, allocation.subdomainId));
          await tx.delete(tenantDomains).where(and(eq(tenantDomains.tenantId, req.params.tenantId), eq(tenantDomains.hostname, allocation.hostname)));
        }
        await tx.update(tenantPropertyEntitlements).set({ status: 'revoked' })
          .where(eq(tenantPropertyEntitlements.id, entitlement.id));
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: req.params.tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'partner.property_entitlement_revoked', targetType: 'commercial_property', targetId: req.params.propertyId,
          detailsJson: JSON.stringify({ reason: note, revokedSubdomains: allocations.map((item) => item.hostname) }),
        });
      });
      return res.json({ status: 'revoked' });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      return res.status(code === 'ENTITLEMENT_NOT_FOUND' ? 404 : 503).json({ error: code || 'Unable to revoke property entitlement.' });
    }
  });

  app.post('/api/platform/subdomain-allocations/:id/revoke', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const note = String(req.body?.decisionNote || '').trim();
    if (note.length < 8 || note.length > 500) return res.status(400).json({ error: 'A revocation reason of 8–500 characters is required.' });
    try {
      await db.transaction(async (tx) => {
        const [allocation] = await tx.select({
          id: tenantSubdomainAllocations.id, tenantId: tenantSubdomainAllocations.tenantId,
          subdomainId: tenantSubdomains.id, hostname: tenantSubdomains.hostname,
        }).from(tenantSubdomainAllocations).innerJoin(tenantSubdomains, eq(tenantSubdomainAllocations.subdomainId, tenantSubdomains.id))
          .where(and(eq(tenantSubdomainAllocations.id, req.params.id), eq(tenantSubdomainAllocations.status, 'active'))).limit(1);
        if (!allocation) throw new Error('ALLOCATION_NOT_FOUND');
        await tx.update(tenantSubdomainAllocations).set({ status: 'revoked', revokedAt: new Date() })
          .where(eq(tenantSubdomainAllocations.id, allocation.id));
        await tx.update(tenantSubdomains).set({ status: 'available' }).where(eq(tenantSubdomains.id, allocation.subdomainId));
        await tx.delete(tenantDomains).where(and(eq(tenantDomains.tenantId, allocation.tenantId), eq(tenantDomains.hostname, allocation.hostname)));
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: allocation.tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'subdomain.allocation_revoked', targetType: 'tenant_subdomain_allocation', targetId: allocation.id,
          detailsJson: JSON.stringify({ hostname: allocation.hostname, reason: note }),
        });
      });
      return res.json({ status: 'revoked' });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      return res.status(code === 'ALLOCATION_NOT_FOUND' ? 404 : 503).json({ error: code || 'Unable to revoke subdomain allocation.' });
    }
  });
  // Only the platform owner can attribute a booking. Require paid guest AR,
  // settled supplier AP, reconciled bank-feed entries on both sides, and a
  // balanced margin before it affects partner performance or profit sharing.
  app.post('/api/platform/partners/:tenantId/leads/:leadId/verify-booking', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const bookingRef = String(req.body?.bookingRef || '').trim();
    if (!/^[A-Z0-9-]{4,48}$/.test(bookingRef)) return res.status(400).json({ error: 'A valid booking reference is required.' });
    try {
      const result = await db.transaction(async (tx) => {
        const [partner] = await tx.select({ id: tenants.id }).from(tenants)
          .where(and(eq(tenants.id, req.params.tenantId), eq(tenants.tenantType, 'partner'))).limit(1);
        if (!partner) throw new Error('PARTNER_NOT_FOUND');
        const [lead] = await tx.select().from(tenantLeads)
          .where(and(eq(tenantLeads.id, req.params.leadId), eq(tenantLeads.tenantId, partner.id))).limit(1);
        if (!lead) throw new Error('LEAD_NOT_FOUND');
        if (!lead.qualified) throw new Error('LEAD_NOT_QUALIFIED');
        if (lead.bookingStatus === 'confirmed' || lead.bookingReference) throw new Error('LEAD_ALREADY_ATTRIBUTED');
        const [booking] = await tx.select().from(bookingFinanceLinks)
          .where(eq(bookingFinanceLinks.bookingRef, bookingRef)).limit(1);
        if (!booking) throw new Error('BOOKING_NOT_FOUND');
        if (booking.arStatus !== 'Paid' || booking.apStatus !== 'Settled' ||
            Math.abs(Number(booking.guestPaidUsd) - Number(booking.guestInvoiceUsd)) > 0.02 ||
            Math.abs(Number(booking.supplierPaidUsd) - Number(booking.supplierPayableUsd)) > 0.02) {
          throw new Error('BOOKING_NOT_FINALLY_SETTLED');
        }
        const expectedCheckOut = new Date(`${booking.checkIn}T00:00:00.000Z`);
        expectedCheckOut.setUTCDate(expectedCheckOut.getUTCDate() + Number(booking.nights));
        const bookingCheckOut = expectedCheckOut.toISOString().slice(0, 10);
        if (String(lead.resortName).trim().toLowerCase() !== String(booking.propertyName).trim().toLowerCase() ||
            lead.checkIn !== booking.checkIn || lead.checkOut !== bookingCheckOut) throw new Error('LEAD_BOOKING_MISMATCH');

        const margin = Math.round((Number(booking.guestInvoiceUsd) - Number(booking.supplierPayableUsd)) * 100) / 100;
        if (margin <= 0 || Math.abs(margin - Number(booking.commissionUsd)) > 0.02) throw new Error('MARGIN_RECONCILIATION_FAILED');

        const [arJournal] = await tx.select({ id: journalEntries.id, bookingRef: journalEntries.bookingRef,
          isReversal: journalEntries.isReversal, reversedByEntryId: journalEntries.reversedByEntryId }).from(journalEntries)
          .where(and(eq(journalEntries.bookingRef, bookingRef), eq(journalEntries.reference, bookingRef + '-AR-CLR'))).limit(1);
        const [apJournal] = await tx.select({ id: journalEntries.id, bookingRef: journalEntries.bookingRef,
          isReversal: journalEntries.isReversal, reversedByEntryId: journalEntries.reversedByEntryId }).from(journalEntries)
          .where(and(eq(journalEntries.bookingRef, bookingRef), eq(journalEntries.reference, bookingRef + '-AP-SET'))).limit(1);
        if (!arJournal || !apJournal) throw new Error('SETTLEMENT_JOURNALS_MISSING');
        if ([arJournal, apJournal].some((journal) => journal.bookingRef !== bookingRef || journal.isReversal || journal.reversedByEntryId)) {
          throw new Error('SETTLEMENT_JOURNAL_INVALID');
        }
        const reconciled = await tx.select({ matchedJournalId: bankFeedLines.matchedJournalId,
          direction: bankFeedLines.direction, amountUsd: bankFeedLines.amountUsd })
          .from(bankFeedLines).where(and(
            inArray(bankFeedLines.matchedJournalId, [arJournal.id, apJournal.id]),
            eq(bankFeedLines.status, 'Reconciled'),
          ));
        const guestReceiptUsd = reconciled.filter((line) => line.matchedJournalId === arJournal.id && line.direction === 'Inflow')
          .reduce((sum, line) => sum + Number(line.amountUsd), 0);
        const supplierPaymentUsd = reconciled.filter((line) => line.matchedJournalId === apJournal.id && line.direction === 'Outflow')
          .reduce((sum, line) => sum + Number(line.amountUsd), 0);
        if (Math.abs(guestReceiptUsd - Number(booking.guestInvoiceUsd)) > 0.02 ||
            Math.abs(supplierPaymentUsd - Number(booking.supplierPayableUsd)) > 0.02) {
          throw new Error('BANK_RECONCILIATION_REQUIRED');
        }

        const termRows = await tx.select().from(tenantCommissionTerms)
          .where(eq(tenantCommissionTerms.tenantId, partner.id))
          .orderBy(desc(tenantCommissionTerms.effectiveFrom));
        const now = Date.now();
        const terms = termRows.find((term) => term.effectiveFrom.getTime() <= now &&
          (!term.effectiveTo || term.effectiveTo.getTime() > now));
        if (!terms || Number(terms.platformSharePct) > 60 || Number(terms.partnerSharePct) + Number(terms.platformSharePct) !== 100) {
          throw new Error('COMMISSION_TERMS_INVALID');
        }
        const partnerShare = Math.round(margin * Number(terms.partnerSharePct)) / 100;
        const platformShare = Math.round((margin - partnerShare) * 100) / 100;
        const verifiedAt = new Date();
        const attributionId = crypto.randomUUID();
        await tx.insert(tenantBookingAttributions).values({
          id: attributionId, tenantId: partner.id, leadId: lead.id, bookingRef,
          guestInvoiceUsd: Number(booking.guestInvoiceUsd), supplierPayableUsd: Number(booking.supplierPayableUsd),
          profitMarginUsd: margin, partnerSharePct: Number(terms.partnerSharePct), platformSharePct: Number(terms.platformSharePct),
          partnerShareUsd: partnerShare, platformShareUsd: platformShare,
          verificationBasis: 'Guest AR paid + supplier AP settled + reconciled bank-feed inflow/outflow + balanced booking margin',
          verifiedByEmail: String(req.user?.email || '').toLowerCase(), verifiedAt,
        });
        await tx.update(tenantLeads).set({
          bookingStatus: 'confirmed', bookingReference: bookingRef,
          bookingProfitMarginUsd: margin, verifiedBookingAt: verifiedAt, updatedAt: verifiedAt,
        }).where(and(eq(tenantLeads.id, lead.id), eq(tenantLeads.tenantId, partner.id)));
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: partner.id, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'partner.booking_verified', targetType: 'tenant_booking_attribution', targetId: attributionId,
          detailsJson: JSON.stringify({ leadId: lead.id, bookingRef, profitMarginUsd: margin,
            partnerSharePct: terms.partnerSharePct, platformSharePct: terms.platformSharePct,
            partnerShareUsd: partnerShare, platformShareUsd: platformShare, verificationBasis: 'reconciled_bank_feed' }),
        });
        return { bookingRef, profitMarginUsd: margin, partnerShareUsd: partnerShare, platformShareUsd: platformShare, verifiedAt };
      });
      return res.status(201).json({ ok: true, ...result });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const status = ['PARTNER_NOT_FOUND', 'LEAD_NOT_FOUND', 'BOOKING_NOT_FOUND'].includes(code) ? 404 :
        ['LEAD_ALREADY_ATTRIBUTED', 'LEAD_NOT_QUALIFIED', 'BOOKING_NOT_FINALLY_SETTLED', 'LEAD_BOOKING_MISMATCH', 'MARGIN_RECONCILIATION_FAILED',
         'SETTLEMENT_JOURNALS_MISSING', 'SETTLEMENT_JOURNAL_INVALID', 'BANK_RECONCILIATION_REQUIRED', 'COMMISSION_TERMS_INVALID'].includes(code) ? 409 : 503;
      if (status === 503) console.error('Partner booking verification failed:', error);
      return res.status(status).json({ error: status === 503 ? 'Booking verification could not be completed.' : code });
    }
  });
  app.post('/api/platform/domains/:id/challenge', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      const domain = await db.select({ id: tenantDomains.id, tenantId: tenantDomains.tenantId, hostname: tenantDomains.hostname, verifiedAt: tenantDomains.verifiedAt })
        .from(tenantDomains).where(eq(tenantDomains.id, req.params.id)).limit(1);
      if (!domain.length) return res.status(404).json({ error: 'Domain mapping not found.' });
      if (domain[0].verifiedAt) return res.status(409).json({ error: 'Domain is already verified.' });
      const token = crypto.randomBytes(32).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const requestedAt = new Date();
      await db.transaction(async (tx) => {
        await tx.update(tenantDomains).set({ verificationTokenHash: tokenHash, verificationRequestedAt: requestedAt })
          .where(eq(tenantDomains.id, req.params.id));
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: domain[0].tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'domain.verification_challenge_created', targetType: 'tenant_domain', targetId: domain[0].id,
          detailsJson: JSON.stringify({ hostname: domain[0].hostname, expiresAt: new Date(requestedAt.getTime() + 24 * 60 * 60 * 1000) }),
        });
      });
      return res.json({ hostname: domain[0].hostname, txtName: '_atolldesk-verification.' + domain[0].hostname,
        txtValue: 'atoll-desk-verification=' + token, expiresInHours: 24 });
    } catch (error) {
      console.error('Domain verification challenge failed:', error);
      return res.status(503).json({ error: 'Unable to create domain verification challenge.' });
    }
  });

  app.post('/api/platform/domains/:id/verify', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      const domain = await db.select().from(tenantDomains).where(eq(tenantDomains.id, req.params.id)).limit(1);
      if (!domain.length) return res.status(404).json({ error: 'Domain mapping not found.' });
      if (domain[0].verifiedAt) return res.json({ status: 'verified', verifiedAt: domain[0].verifiedAt });
      if (!domain[0].verificationTokenHash || !domain[0].verificationRequestedAt || Date.now() - domain[0].verificationRequestedAt.getTime() > 24 * 60 * 60 * 1000) {
        return res.status(409).json({ error: 'Create a fresh DNS verification challenge first.' });
      }
      const records = await resolveTxt('_atolldesk-verification.' + domain[0].hostname);
      const expected = domain[0].verificationTokenHash;
      const valid = records.some((parts) => {
        const value = parts.join('');
        if (!value.startsWith('atoll-desk-verification=')) return false;
        const candidate = crypto.createHash('sha256').update(value.slice('atoll-desk-verification='.length)).digest('hex');
        return crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(expected, 'hex'));
      });
      if (!valid) return res.status(409).json({ error: 'The required DNS TXT record was not found or did not match.' });
      const verifiedAt = new Date();
      const marked = await db.transaction(async (tx) => {
        const updated = await tx.update(tenantDomains).set({ verifiedAt, verificationTokenHash: null })
          .where(and(eq(tenantDomains.id, req.params.id), eq(tenantDomains.verificationTokenHash, expected)))
          .returning({ id: tenantDomains.id });
        if (!updated.length) return false;
        await tx.insert(tenantAuditLog).values({ id: crypto.randomUUID(), tenantId: domain[0].tenantId,
          actorEmail: String(req.user?.email || '').toLowerCase(), action: 'domain.verified',
          targetType: 'tenant_domain', targetId: domain[0].id, detailsJson: JSON.stringify({ hostname: domain[0].hostname }) });
        return true;
      });
      if (!marked) return res.status(409).json({ error: 'The DNS challenge changed while verification was in progress. Create a fresh challenge.' });
      return res.json({ status: 'verified', verifiedAt });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === 'ENOTFOUND' || code === 'ENODATA') return res.status(409).json({ error: 'DNS TXT verification record is not published yet.' });
      console.error('Domain DNS verification failed:', error);
      return res.status(503).json({ error: 'DNS verification could not be completed.' });
    }
  });

  app.post('/api/platform/partners', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const slug = String(req.body?.slug || '').trim().toLowerCase();
    const displayName = String(req.body?.displayName || '').trim();
    const hostname = String(req.body?.hostname || '').trim().toLowerCase();
    const adminEmail = String(req.body?.adminEmail || '').trim().toLowerCase();
    const whatsapp = String(req.body?.whatsappE164 || '').trim();
    const partnerSharePct = Number(req.body?.partnerSharePct);
    const platformSharePct = Number(req.body?.platformSharePct);
    const contractReference = String(req.body?.contractReference || '').trim();
    if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])?$/.test(slug) || displayName.length < 2 || displayName.length > 120 ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9.-]+$/.test(hostname) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || !/^\+[1-9]\d{7,14}$/.test(whatsapp) || normalizeRequestHostname(hostname) !== hostname ||
      !isValidProfitMarginSplit(partnerSharePct, platformSharePct) || contractReference.length < 8 || contractReference.length > 240) {
      return res.status(400).json({ error: 'Provide a valid partner slug, display name, domain, admin email, E.164 WhatsApp number, 100% profit-margin split (platform maximum 60%) and contract reference.' });
    }
    const tenantId = 'tenant-' + slug;
    try {
      await db.transaction(async (tx) => {
        await tx.insert(tenants).values({ id: tenantId, slug, displayName, tenantType: 'partner', status: 'active' });
        await tx.insert(tenantDomains).values({ id: crypto.randomUUID(), tenantId, hostname, domainType: 'partner_custom', isPrimary: true });
        await tx.insert(tenantMemberships).values({ id: crypto.randomUUID(), tenantId, email: adminEmail, role: 'partner_admin', status: 'invited' });
        await tx.insert(tenantContacts).values({ id: crypto.randomUUID(), tenantId, channel: 'whatsapp', identifier: whatsapp, isPrimary: true });
        await tx.insert(tenantCommissionTerms).values({
          id: crypto.randomUUID(), tenantId, partnerSharePct, platformSharePct,
          effectiveFrom: new Date(), contractReference, approvedByEmail: String(req.user?.email || '').toLowerCase(), approvedAt: new Date(),
        });
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'partner.created', targetType: 'tenant', targetId: tenantId,
          detailsJson: JSON.stringify({ slug, hostname, adminEmail, whatsapp, partnerSharePct, platformSharePct }),
        });
      });
      return res.status(201).json({ tenantId, slug, hostname, status: 'active', domainVerificationRequired: true, adminInvitationStatus: 'invited' });
    } catch (error) {
      console.error('Partner creation failed:', error);
      return res.status(409).json({ error: 'Partner slug, domain, email or WhatsApp identifier already exists, or the partner could not be created.' });
    }
  });

  app.post('/api/platform/partners/:tenantId/memberships', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const role = String(req.body?.role || 'sales');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['partner_admin', 'sales', 'reservations', 'finance', 'auditor'].includes(role)) {
      return res.status(400).json({ error: 'Provide a valid email and partner workspace role.' });
    }
    try {
      const partner = await db.select({ id: tenants.id }).from(tenants)
        .where(and(eq(tenants.id, req.params.tenantId), eq(tenants.tenantType, 'partner'))).limit(1);
      if (!partner.length) return res.status(404).json({ error: 'Partner tenant not found.' });
      const membership = await createOrReinvitePartnerMembership({
        tenantId: req.params.tenantId, email, role, actorEmail: String(req.user?.email || '').toLowerCase(),
      });
      return res.status(201).json(membership);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      return res.status(409).json({ error: code === 'MEMBERSHIP_ALREADY_EXISTS' ? 'This email already has an active or pending membership.' : 'Membership could not be created.' });
    }
  });


  app.post('/api/platform/partners/:tenantId/memberships/:membershipId/revoke', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      const [partner] = await db.select({ id: tenants.id }).from(tenants).where(and(
        eq(tenants.id, req.params.tenantId), eq(tenants.tenantType, 'partner'),
      )).limit(1);
      if (!partner) return res.status(404).json({ error: 'Partner tenant not found.' });
      const result = await suspendPartnerMembership({
        tenantId: partner.id, membershipId: req.params.membershipId,
        actorEmail: String(req.user?.email || '').toLowerCase(), preventSelfRemoval: false,
      });
      return res.json(result);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const status = code === 'MEMBERSHIP_NOT_FOUND' ? 404 : code === 'LAST_PARTNER_ADMIN' ? 409 : 503;
      return res.status(status).json({ error: status === 503 ? 'Unable to suspend partner membership.' : code });
    }
  });


  app.post('/api/platform/partners/:tenantId/performance-snapshots/review', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const verificationNote = String(req.body?.verificationNote || '').trim();
    if (verificationNote.length < 20 || verificationNote.length > 1000) {
      return res.status(400).json({ error: 'A performance review note of 20–1000 characters is required.' });
    }
    try {
      const snapshot = await createVerifiedPartnerPerformanceSnapshot({
        tenantId: req.params.tenantId,
        actorEmail: String(req.user?.email || '').toLowerCase(),
        verificationNote,
      });
      return res.status(201).json({ ok: true, snapshot });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (code === 'PARTNER_NOT_ACTIVE') return res.status(404).json({ error: 'Active partner not found.' });
      if (code === 'PERFORMANCE_DATA_UNAVAILABLE') return res.status(409).json({ error: 'No complete tenant-scoped lead performance data is available to review yet.' });
      console.error('Partner performance snapshot review failed:', error);
      return res.status(503).json({ error: 'Unable to create the reviewed performance snapshot.' });
    }
  });


  app.get('/api/platform/ads/google/campaigns', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      return res.json(await fetchGoogleAdsCampaignMetrics());
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.startsWith('ADS_PROVIDER_NOT_CONFIGURED:')) return res.status(503).json({ status: 'not_configured', provider: 'google_ads' });
      if (message.startsWith('GOOGLE_ADS_OAUTH_FAILED:')) return res.status(502).json({ status: 'auth_failed', provider: 'google_ads' });
      console.error('Google Ads read-only reporting failed:', message.split(':')[0]);
      return res.status(502).json({ status: 'unavailable', provider: 'google_ads' });
    }
  });

  app.get('/api/platform/ads/yandex/campaigns', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      return res.json(await fetchYandexDirectCampaignMetrics());
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.startsWith('ADS_PROVIDER_NOT_CONFIGURED:')) return res.status(503).json({ status: 'not_configured', provider: 'yandex_direct' });
      if (message.startsWith('YANDEX_REPORT_PENDING:')) return res.status(202).json({ status: 'pending', provider: 'yandex_direct', retryAfter: message.split(':')[1] || null });
      console.error('Yandex Direct read-only reporting failed:', message.split(':')[0]);
      return res.status(502).json({ status: 'unavailable', provider: 'yandex_direct' });
    }
  });

  app.get('/api/platform/dashboard', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      const partners = await db.select({
        id: tenants.id, slug: tenants.slug, displayName: tenants.displayName, status: tenants.status,
      }).from(tenants).where(eq(tenants.tenantType, 'partner'));
      const rows = await Promise.all(partners.map(async (partner) => {
        const [domains, memberships, allocations, snapshots, requests, terms, liveMetrics, selectedProperties, verificationLeads, financeBookings, contacts] = await Promise.all([
          db.select({ id: tenantDomains.id, hostname: tenantDomains.hostname, verifiedAt: tenantDomains.verifiedAt, isPrimary: tenantDomains.isPrimary })
            .from(tenantDomains).where(eq(tenantDomains.tenantId, partner.id)),
          db.select({ id: tenantMemberships.id, email: tenantMemberships.email, role: tenantMemberships.role, status: tenantMemberships.status })
            .from(tenantMemberships).where(eq(tenantMemberships.tenantId, partner.id)),
          db.select({ id: tenantSubdomainAllocations.id, hostname: tenantSubdomains.hostname })
            .from(tenantSubdomainAllocations).innerJoin(tenantSubdomains, eq(tenantSubdomainAllocations.subdomainId, tenantSubdomains.id))
            .where(and(eq(tenantSubdomainAllocations.tenantId, partner.id), eq(tenantSubdomainAllocations.status, 'active'))),
          db.select().from(tenantPerformanceSnapshots)
            .where(and(eq(tenantPerformanceSnapshots.tenantId, partner.id), eq(tenantPerformanceSnapshots.dataStatus, 'verified')))
            .orderBy(desc(tenantPerformanceSnapshots.periodEnd)).limit(1),
          db.select({ id: tenantSubdomainRequests.id, requestedCount: tenantSubdomainRequests.requestedCount, createdAt: tenantSubdomainRequests.createdAt })
            .from(tenantSubdomainRequests).where(and(eq(tenantSubdomainRequests.tenantId, partner.id), eq(tenantSubdomainRequests.status, 'pending'))),
          db.select({ partnerSharePct: tenantCommissionTerms.partnerSharePct, platformSharePct: tenantCommissionTerms.platformSharePct, contractReference: tenantCommissionTerms.contractReference })
            .from(tenantCommissionTerms).where(eq(tenantCommissionTerms.tenantId, partner.id))
            .orderBy(desc(tenantCommissionTerms.effectiveFrom)).limit(1),
          partnerLeadMetrics(partner.id),
          db.select({ propertyId: commercialProperties.id, propertyName: commercialProperties.name, status: tenantPropertyEntitlements.status })
            .from(tenantPropertyEntitlements).innerJoin(commercialProperties, eq(tenantPropertyEntitlements.propertyId, commercialProperties.id))
            .where(eq(tenantPropertyEntitlements.tenantId, partner.id)),
          db.select({ id: tenantLeads.id, resortName: tenantLeads.resortName, villaType: tenantLeads.villaType, checkIn: tenantLeads.checkIn, checkOut: tenantLeads.checkOut })
            .from(tenantLeads).where(and(eq(tenantLeads.tenantId, partner.id), eq(tenantLeads.bookingStatus, 'unconfirmed')))
            .orderBy(desc(tenantLeads.receivedAt)).limit(100),
          db.select({ bookingRef: bookingFinanceLinks.bookingRef, propertyName: bookingFinanceLinks.propertyName, checkIn: bookingFinanceLinks.checkIn,
            arStatus: bookingFinanceLinks.arStatus, apStatus: bookingFinanceLinks.apStatus })
            .from(bookingFinanceLinks).where(and(eq(bookingFinanceLinks.arStatus, 'Paid'), eq(bookingFinanceLinks.apStatus, 'Settled')))
            .orderBy(desc(bookingFinanceLinks.createdAt)).limit(100),
          db.select({ channel: tenantContacts.channel, identifier: tenantContacts.identifier, isPrimary: tenantContacts.isPrimary, verifiedAt: tenantContacts.verifiedAt })
            .from(tenantContacts).where(eq(tenantContacts.tenantId, partner.id)),
        ]);
        return {
          ...partner, domains, memberships, activeSubdomains: allocations, liveMetrics, selectedProperties,
          verificationLeads, financeBookings,
          pendingSubdomainRequests: requests, latestVerifiedPerformance: snapshots[0] || null,
          performanceStatus: snapshots[0]?.dataStatus === 'verified' ? (isPartnerPerformanceSnapshotCurrent(snapshots[0], liveMetrics) ? 'verified' : 'stale') : Number(liveMetrics.leadCount || 0) > 0 ? 'live' : 'unavailable', commissionTerms: terms[0] || null,
        };
      }));
      const [inventory, policies, propertyCatalog, platformDomains] = await Promise.all([
        db.select({ id: tenantSubdomains.id, hostname: tenantSubdomains.hostname, status: tenantSubdomains.status,
          propertyId: tenantSubdomains.propertyId, propertyName: commercialProperties.name })
          .from(tenantSubdomains).leftJoin(commercialProperties, eq(tenantSubdomains.propertyId, commercialProperties.id))
          .orderBy(asc(tenantSubdomains.hostname)),
        db.select({ tenantId: tenantGrowthPolicies.tenantId, policyVersion: tenantGrowthPolicies.policyVersion,
          criteriaJson: tenantGrowthPolicies.criteriaJson, additionalDomainsPerReview: tenantGrowthPolicies.additionalDomainsPerReview,
          requiresPlatformApproval: tenantGrowthPolicies.requiresPlatformApproval })
          .from(tenantGrowthPolicies).where(eq(tenantGrowthPolicies.active, true)),
        db.select({ id: commercialProperties.id, name: commercialProperties.name, atoll: commercialProperties.atoll, kind: commercialProperties.kind })
          .from(commercialProperties).orderBy(asc(commercialProperties.name)),
        db.select({ id: tenantDomains.id, hostname: tenantDomains.hostname, verifiedAt: tenantDomains.verifiedAt })
          .from(tenantDomains).where(eq(tenantDomains.tenantId, 'tenant-atolldesk-platform')),
      ]);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.json({ partners: rows, subdomainInventory: inventory, growthPolicies: policies, propertyCatalog, platformDomains });
    } catch (error) {
      console.error('Platform dashboard failed:', error);
      res.status(503).json({ error: 'Platform dashboard data is temporarily unavailable.' });
    }
  });

  app.get('/api/partner/dashboard', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (req.tenant?.type !== 'partner' || req.tenant.platformOverride) {
      return res.status(403).json({ error: 'Partner workspace access is required.' });
    }
    try {
      const tenantId = req.tenant.id;
      const [domains, allocations, requests, performance, terms, policies, properties, liveMetrics, leads, memberships, bookingAttributions] = await Promise.all([
        db.select({ id: tenantDomains.id, hostname: tenantDomains.hostname, verifiedAt: tenantDomains.verifiedAt, isPrimary: tenantDomains.isPrimary })
          .from(tenantDomains).where(eq(tenantDomains.tenantId, tenantId)),
        db.select({ hostname: tenantSubdomains.hostname, approvedAt: tenantSubdomainAllocations.approvedAt, releaseBasisJson: tenantSubdomainAllocations.releaseBasisJson })
          .from(tenantSubdomainAllocations).innerJoin(tenantSubdomains, eq(tenantSubdomainAllocations.subdomainId, tenantSubdomains.id))
          .where(and(eq(tenantSubdomainAllocations.tenantId, tenantId), eq(tenantSubdomainAllocations.status, 'active'))),
        db.select({ id: tenantSubdomainRequests.id, requestedCount: tenantSubdomainRequests.requestedCount, businessReason: tenantSubdomainRequests.businessReason,
          status: tenantSubdomainRequests.status, createdAt: tenantSubdomainRequests.createdAt, decisionNote: tenantSubdomainRequests.decisionNote })
          .from(tenantSubdomainRequests).where(eq(tenantSubdomainRequests.tenantId, tenantId))
          .orderBy(desc(tenantSubdomainRequests.createdAt)).limit(20),
        db.select().from(tenantPerformanceSnapshots).where(eq(tenantPerformanceSnapshots.tenantId, tenantId))
          .orderBy(desc(tenantPerformanceSnapshots.periodEnd)).limit(12),
        db.select({ partnerSharePct: tenantCommissionTerms.partnerSharePct, platformSharePct: tenantCommissionTerms.platformSharePct,
          contractReference: tenantCommissionTerms.contractReference, effectiveFrom: tenantCommissionTerms.effectiveFrom })
          .from(tenantCommissionTerms).where(eq(tenantCommissionTerms.tenantId, tenantId))
          .orderBy(desc(tenantCommissionTerms.effectiveFrom)).limit(1),
        db.select({ criteriaJson: tenantGrowthPolicies.criteriaJson, policyVersion: tenantGrowthPolicies.policyVersion,
          additionalDomainsPerReview: tenantGrowthPolicies.additionalDomainsPerReview, requiresPlatformApproval: tenantGrowthPolicies.requiresPlatformApproval })
          .from(tenantGrowthPolicies).where(and(eq(tenantGrowthPolicies.tenantId, tenantId), eq(tenantGrowthPolicies.active, true))).limit(1),
        db.select({ propertyId: commercialProperties.id, propertyName: commercialProperties.name, atoll: commercialProperties.atoll, kind: commercialProperties.kind })
          .from(tenantPropertyEntitlements).innerJoin(commercialProperties, eq(tenantPropertyEntitlements.propertyId, commercialProperties.id))
          .where(and(eq(tenantPropertyEntitlements.tenantId, tenantId), eq(tenantPropertyEntitlements.status, 'active'))),
        partnerLeadMetrics(tenantId),
        db.select({ id: tenantLeads.id, source: tenantLeads.source, resortName: tenantLeads.resortName,
          villaType: tenantLeads.villaType, checkIn: tenantLeads.checkIn, checkOut: tenantLeads.checkOut,
          qualified: tenantLeads.qualified, missingFieldsJson: tenantLeads.missingFieldsJson, receivedAt: tenantLeads.receivedAt,
          maskedPhone: tenantLeads.maskedPhone, maskedEmail: tenantLeads.maskedEmail, country: tenantLeads.country,
          contactCiphertext: tenantLeads.contactCiphertext, contactNonce: tenantLeads.contactNonce,
          contactAuthTag: tenantLeads.contactAuthTag, contactKeyId: tenantLeads.contactKeyId,
          providerReceivedAt: tenantLeads.providerReceivedAt, firstRespondedAt: tenantLeads.firstRespondedAt, bookingStatus: tenantLeads.bookingStatus })
          .from(tenantLeads).where(eq(tenantLeads.tenantId, tenantId))
          .orderBy(desc(tenantLeads.receivedAt)).limit(100),
        db.select({ id: tenantMemberships.id, email: tenantMemberships.email, role: tenantMemberships.role, status: tenantMemberships.status })
          .from(tenantMemberships).where(eq(tenantMemberships.tenantId, tenantId)),
        db.select({ bookingRef: tenantBookingAttributions.bookingRef, profitMarginUsd: tenantBookingAttributions.profitMarginUsd,
          partnerSharePct: tenantBookingAttributions.partnerSharePct, platformSharePct: tenantBookingAttributions.platformSharePct,
          partnerShareUsd: tenantBookingAttributions.partnerShareUsd, platformShareUsd: tenantBookingAttributions.platformShareUsd,
          verifiedAt: tenantBookingAttributions.verifiedAt })
          .from(tenantBookingAttributions).where(eq(tenantBookingAttributions.tenantId, tenantId))
          .orderBy(desc(tenantBookingAttributions.verifiedAt)).limit(100),
      ]);
      const mayViewContact = ['partner_admin', 'sales', 'reservations'].includes(req.tenant.role);
      let contactKeyring: ReturnType<typeof parseLeadContactKeyring> | null = null;
      if (mayViewContact && leads.some((lead) => lead.contactCiphertext && lead.contactNonce && lead.contactAuthTag && lead.contactKeyId)) {
        try {
          contactKeyring = parseLeadContactKeyring(process.env.LEAD_CONTACT_ENCRYPTION_KEYRING || '', process.env.LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_ID || '');
        } catch {
          // Keep the operational dashboard available but do not reveal PII if
          // the secret manager/keyring is unavailable or misconfigured.
          contactKeyring = null;
        }
      }
      const safeLeads = leads.map((lead) => {
        let contactPhone: string | null = null;
        let contactEmail: string | null = null;
        if (mayViewContact && contactKeyring && lead.contactCiphertext && lead.contactNonce && lead.contactAuthTag && lead.contactKeyId) {
          try {
            const contact = decryptLeadContact({
              contactCiphertext: lead.contactCiphertext, contactNonce: lead.contactNonce,
              contactAuthTag: lead.contactAuthTag, contactKeyId: lead.contactKeyId,
            }, contactKeyring.keyring, `${tenantId}:${lead.id}`);
            contactPhone = contact.phone || null;
            contactEmail = contact.email || null;
          } catch {
            // A corrupt or unauthenticated ciphertext is never returned.
          }
        }
        const { contactCiphertext: _ciphertext, contactNonce: _nonce, contactAuthTag: _tag, contactKeyId: _keyId, ...safeLead } = lead;
        return { ...safeLead, contactPhone, contactEmail };
      });
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.json({
        tenant: req.tenant, currentUserEmail: String(req.user?.email || '').toLowerCase(), domains, allocatedSubdomains: allocations, subdomainRequests: requests,
        contactAccessAvailable: !mayViewContact || !leads.some((lead) => lead.contactCiphertext) || Boolean(contactKeyring),
        performance, latestVerifiedPerformance: performance.find((item) => item.dataStatus === 'verified') || null,
        performanceStatus: performance[0]?.dataStatus === 'verified' ? (isPartnerPerformanceSnapshotCurrent(performance[0], liveMetrics) ? 'verified' : 'stale') : Number(liveMetrics.leadCount || 0) > 0 ? 'live' : 'unavailable',
        commissionTerms: terms[0] || null, growthPolicy: policies[0] || null, approvedProperties: properties, liveMetrics, leads: safeLeads, memberships, bookingAttributions,
      });
    } catch (error) {
      console.error('Partner dashboard failed:', error);
      res.status(503).json({ error: 'Partner dashboard data is temporarily unavailable.' });
    }
  });

  app.post('/api/partner/memberships', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (req.tenant?.type !== 'partner' || req.tenant.platformOverride || req.tenant.role !== 'partner_admin') {
      return res.status(403).json({ error: 'Partner administrator access is required.' });
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const role = String(req.body?.role || 'sales');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['sales', 'reservations', 'auditor'].includes(role)) {
      return res.status(400).json({ error: 'Partner admins may invite sales, reservations or auditor roles only.' });
    }
    try {
      const membership = await createOrReinvitePartnerMembership({
        tenantId: req.tenant.id, email, role, actorEmail: String(req.user?.email || '').toLowerCase(),
      });
      return res.status(201).json(membership);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      return res.status(409).json({ error: code === 'MEMBERSHIP_ALREADY_EXISTS' ? 'This email already has an active or pending membership.' : 'Membership could not be created.' });
    }
  });


  app.post('/api/partner/memberships/:id/revoke', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (req.tenant?.type !== 'partner' || req.tenant.platformOverride || req.tenant.role !== 'partner_admin') {
      return res.status(403).json({ error: 'Partner administrator access is required.' });
    }
    try {
      const result = await suspendPartnerMembership({
        tenantId: req.tenant.id, membershipId: req.params.id,
        actorEmail: String(req.user?.email || '').toLowerCase(), preventSelfRemoval: true,
      });
      return res.json(result);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const status = code === 'MEMBERSHIP_NOT_FOUND' ? 404 : ['LAST_PARTNER_ADMIN', 'CANNOT_REMOVE_SELF'].includes(code) ? 409 : 503;
      return res.status(status).json({ error: status === 503 ? 'Unable to suspend workspace membership.' : code });
    }
  });

  app.post('/api/partner/leads/:id/responded', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (req.tenant?.type !== 'partner' || req.tenant.platformOverride || !['partner_admin', 'sales', 'reservations'].includes(req.tenant.role)) return res.status(403).json({ error: 'Sales or reservations workspace access is required.' });
    try {
      const updated = await db.transaction(async (tx) => {
        const rows = await tx.update(tenantLeads).set({
          firstRespondedAt: new Date(), responseActorEmail: String(req.user?.email || '').toLowerCase(), updatedAt: new Date(),
        }).where(and(eq(tenantLeads.id, req.params.id), eq(tenantLeads.tenantId, req.tenant!.id), isNull(tenantLeads.firstRespondedAt)))
          .returning({ id: tenantLeads.id, firstRespondedAt: tenantLeads.firstRespondedAt });
        if (rows[0]) {
          await tx.insert(tenantAuditLog).values({
            id: crypto.randomUUID(), tenantId: req.tenant!.id, actorEmail: String(req.user?.email || '').toLowerCase(),
            action: 'partner.lead_response_manually_attested', targetType: 'tenant_lead', targetId: rows[0].id,
            detailsJson: JSON.stringify({ firstRespondedAt: rows[0].firstRespondedAt, attestation: 'human_operator_recorded_after_manual_reply' }),
          });
        }
        return rows;
      });
      if (!updated.length) {
        const existing = await db.select({ id: tenantLeads.id, firstRespondedAt: tenantLeads.firstRespondedAt })
          .from(tenantLeads).where(and(eq(tenantLeads.id, req.params.id), eq(tenantLeads.tenantId, req.tenant.id))).limit(1);
        if (!existing.length) return res.status(404).json({ error: 'Lead not found in this partner workspace.' });
        return res.json({ lead: existing[0], alreadyResponded: true });
      }
      return res.json({ lead: updated[0] });
    } catch (error) {
      console.error('Lead response timestamp update failed:', error);
      return res.status(503).json({ error: 'Unable to record lead response.' });
    }
  });

  app.post('/api/partner/subdomain-requests', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (req.tenant?.type !== 'partner' || req.tenant.platformOverride || req.tenant.role !== 'partner_admin') return res.status(403).json({ error: 'Partner administrator access is required.' });
    const count = Number(req.body?.requestedCount);
    const reason = String(req.body?.businessReason || '').trim();
    if (!Number.isInteger(count) || count < 1 || count > 20 || reason.length < 12 || reason.length > 1000) {
      return res.status(400).json({ error: 'Request 1–20 subdomains and provide a business reason of at least 12 characters.' });
    }
    try {
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(tenantSubdomainRequests).values({ id, tenantId: req.tenant!.id, requestedCount: count, businessReason: reason, status: 'pending' });
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: req.tenant!.id, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'subdomain.release_requested', targetType: 'tenant_subdomain_request', targetId: id,
          detailsJson: JSON.stringify({ requestedCount: count }),
        });
      });
      res.status(201).json({ requestId: id, status: 'pending' });
    } catch (error) {
      console.error('Subdomain request failed:', error);
      res.status(503).json({ error: 'Unable to submit the request right now.' });
    }
  });

  app.post('/api/platform/partners/:tenantId/properties/:propertyId/entitle', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    try {
      const partner = await db.select({ id: tenants.id }).from(tenants)
        .where(and(eq(tenants.id, req.params.tenantId), eq(tenants.tenantType, 'partner'))).limit(1);
      const property = await db.select({ id: commercialProperties.id }).from(commercialProperties)
        .where(eq(commercialProperties.id, req.params.propertyId)).limit(1);
      if (!partner.length || !property.length) return res.status(404).json({ error: 'Partner or property was not found.' });
      await db.transaction(async (tx) => {
        const candidateRates = await tx.select({
          status: rateRecords.status,
          sourceTier: rateRecords.sourceTier,
          validFrom: rateRecords.validFrom,
          validTo: rateRecords.validTo,
          collectedAt: rateRecords.collectedAt,
          taxRuleVersion: rateRecords.taxRuleVersion,
          supplierAgreementReference: rateRecords.supplierAgreementReference,
          evidenceJson: rateRecords.evidenceJson,
          verifiedAt: rateRecords.verifiedAt,
          verifiedByEmail: rateRecords.verifiedByEmail,
        }).from(rateRecords).where(eq(rateRecords.propertyId, req.params.propertyId));
        if (!candidateRates.some((rate) => isCurrentEvidenceBackedSupplierRate(rate))) {
          throw new Error('CURRENT_EVIDENCE_BACKED_RATE_REQUIRED');
        }
        await tx.insert(tenantPropertyEntitlements).values({
          id: crypto.randomUUID(), tenantId: req.params.tenantId, propertyId: req.params.propertyId,
          status: 'active', approvedByEmail: String(req.user?.email || '').toLowerCase(), approvedAt: new Date(),
        }).onConflictDoUpdate({ target: [tenantPropertyEntitlements.tenantId, tenantPropertyEntitlements.propertyId], set: { status: 'active', approvedByEmail: String(req.user?.email || '').toLowerCase(), approvedAt: new Date() } });
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: req.params.tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'partner.property_entitled', targetType: 'commercial_property', targetId: req.params.propertyId, detailsJson: JSON.stringify({ status: 'active' }),
        });
      });
      res.status(201).json({ status: 'active' });
    } catch (error) {
      if (error instanceof Error && error.message === 'CURRENT_EVIDENCE_BACKED_RATE_REQUIRED') {
        return res.status(409).json({ error: 'A current evidence-backed supplier rate is required before partner access can be approved.' });
      }
      console.error('Property entitlement update failed:', error);
      res.status(503).json({ error: 'Unable to assign property to partner.' });
    }
  });

  app.post('/api/platform/growth-policies/:tenantId', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const criteria = req.body?.criteria;
    const minLeadCount = Number(criteria?.minLeadCount);
    const minQualifiedLeadCount = Number(criteria?.minQualifiedLeadCount);
    const minBookingCount = Number(criteria?.minBookingCount);
    const minConversionPct = Number(criteria?.minConversionPct);
    const minResponseSlaPct = Number(criteria?.minResponseSlaPct);
    const additionalDomainsPerReview = Number(req.body?.additionalDomainsPerReview);
    if (![minLeadCount, minQualifiedLeadCount, minBookingCount, minConversionPct, minResponseSlaPct].every(Number.isFinite) ||
      minLeadCount < 1 || minQualifiedLeadCount < 0 || minQualifiedLeadCount > minLeadCount || minBookingCount < 0 || minConversionPct < 0 || minConversionPct > 100 ||
      minResponseSlaPct < 0 || minResponseSlaPct > 100 || !Number.isInteger(additionalDomainsPerReview) || additionalDomainsPerReview < 1 || additionalDomainsPerReview > 20) {
      return res.status(400).json({ error: 'Provide valid minimum lead, booking, conversion, response-SLA and release-count thresholds.' });
    }
    try {
      const partner = await db.select({ id: tenants.id }).from(tenants)
        .where(and(eq(tenants.id, req.params.tenantId), eq(tenants.tenantType, 'partner'))).limit(1);
      if (!partner.length) return res.status(404).json({ error: 'Partner tenant not found.' });
      const existing = await db.select({ policyVersion: tenantGrowthPolicies.policyVersion }).from(tenantGrowthPolicies)
        .where(eq(tenantGrowthPolicies.tenantId, req.params.tenantId)).orderBy(desc(tenantGrowthPolicies.policyVersion)).limit(1);
      const version = (existing[0]?.policyVersion || 0) + 1;
      await db.transaction(async (tx) => {
        await tx.update(tenantGrowthPolicies).set({ active: false }).where(eq(tenantGrowthPolicies.tenantId, req.params.tenantId));
        await tx.insert(tenantGrowthPolicies).values({
          id: crypto.randomUUID(), tenantId: req.params.tenantId, policyVersion: version,
          criteriaJson: JSON.stringify({ minLeadCount, minQualifiedLeadCount, minBookingCount, minConversionPct, minResponseSlaPct }),
          additionalDomainsPerReview, requiresPlatformApproval: true, active: true,
          approvedByEmail: String(req.user?.email || '').toLowerCase(), approvedAt: new Date(),
        });
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: req.params.tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'partner_growth_policy.updated', targetType: 'tenant_growth_policy', targetId: req.params.tenantId,
          detailsJson: JSON.stringify({ policyVersion: version, criteria: { minLeadCount, minQualifiedLeadCount, minBookingCount, minConversionPct, minResponseSlaPct }, additionalDomainsPerReview }),
        });
      });
      res.status(201).json({ policyVersion: version, criteria: { minLeadCount, minQualifiedLeadCount, minBookingCount, minConversionPct, minResponseSlaPct }, additionalDomainsPerReview, requiresPlatformApproval: true });
    } catch (error) {
      console.error('Growth policy update failed:', error);
      res.status(503).json({ error: 'Unable to save growth policy.' });
    }
  });

  app.post('/api/platform/subdomains', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const hostname = String(req.body?.hostname || '').trim().toLowerCase();
    const propertyId = String(req.body?.propertyId || '').trim();
    if (!propertyId || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atolldesk\.xyz$/.test(hostname)) {
      return res.status(400).json({ error: 'Only valid subdomains under atolldesk.xyz can be added.' });
    }
    try {
      const property = await db.select({ id: commercialProperties.id }).from(commercialProperties).where(eq(commercialProperties.id, propertyId)).limit(1);
      if (!property.length) return res.status(404).json({ error: 'Property was not found.' });
      const id = crypto.randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(tenantSubdomains).values({ id, hostname, propertyId, status: 'available' });
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: 'tenant-atolldesk-platform', actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'subdomain.inventory_added', targetType: 'tenant_subdomain', targetId: id,
          detailsJson: JSON.stringify({ hostname, propertyId }),
        });
      });
      res.status(201).json({ id, hostname, status: 'available' });
    } catch {
      res.status(409).json({ error: 'That subdomain already exists or could not be added.' });
    }
  });

  app.post('/api/platform/subdomain-requests/:id/approve', requireAuth, requireTenantAccess, async (req: AuthRequest, res) => {
    if (!platformOwner(req, res)) return;
    const ids = Array.isArray(req.body?.subdomainIds) ? req.body.subdomainIds.filter((v: unknown): v is string => typeof v === 'string') : [];
    const note = String(req.body?.decisionNote || '').trim();
    if (note.length < 8 || note.length > 500) return res.status(400).json({ error: 'A decision note of 8–500 characters is required.' });
    try {
      const result = await db.transaction(async (tx) => {
        const found = await tx.select().from(tenantSubdomainRequests)
          .where(and(eq(tenantSubdomainRequests.id, req.params.id), eq(tenantSubdomainRequests.status, 'pending'))).limit(1);
        const request = found[0];
        if (!request) throw new Error('REQUEST_NOT_PENDING');
        if (!ids.length || ids.length > request.requestedCount || new Set(ids).size !== ids.length) throw new Error('INVALID_SELECTION');
        const policyRows = await tx.select().from(tenantGrowthPolicies).where(and(
          eq(tenantGrowthPolicies.tenantId, request.tenantId), eq(tenantGrowthPolicies.active, true),
        )).limit(1);
        if (!policyRows[0]) throw new Error('PERFORMANCE_GATE_NOT_CONFIGURED');
        const criteria = JSON.parse(policyRows[0].criteriaJson) as { minLeadCount: number; minQualifiedLeadCount: number; minBookingCount: number; minConversionPct: number; minResponseSlaPct: number };
        const metrics = await loadPartnerPerformanceMetrics(tx, request.tenantId);
        const [snapshot] = await tx.select().from(tenantPerformanceSnapshots).where(and(
          eq(tenantPerformanceSnapshots.tenantId, request.tenantId),
          eq(tenantPerformanceSnapshots.dataStatus, 'verified'),
        )).orderBy(desc(tenantPerformanceSnapshots.periodEnd)).limit(1);
        if (!snapshot) throw new Error('PERFORMANCE_SNAPSHOT_REQUIRED');
        if (!isPartnerPerformanceSnapshotCurrent(snapshot, metrics)) throw new Error('PERFORMANCE_SNAPSHOT_STALE');
        const eligibility = evaluateSubdomainReleaseEligibility({
          leadCount: Number(snapshot.leadCount || 0),
          qualifiedLeadCount: Number(snapshot.qualifiedLeadCount || 0),
          bookingCount: Number(snapshot.bookingCount || 0),
          responseSlaPct: snapshot.responseSlaPct == null ? null : Number(snapshot.responseSlaPct),
        }, criteria);
        if (!eligibility.eligible) throw new Error(metrics.leadCount === 0 || metrics.responseSlaPct === null ? 'PERFORMANCE_GATE_NOT_MET' : 'PERFORMANCE_GATE_NOT_MET');
        if (ids.length > policyRows[0].additionalDomainsPerReview) throw new Error('RELEASE_LIMIT_EXCEEDED');
        const available = await tx.select().from(tenantSubdomains)
          .where(and(inArray(tenantSubdomains.id, ids), eq(tenantSubdomains.status, 'available')));
        if (available.length !== ids.length || available.some((domain) => !domain.propertyId)) throw new Error('SUBDOMAIN_UNAVAILABLE');
        const propertyIds = available.map((domain) => domain.propertyId as string);
        const entitlements = await tx.select({ propertyId: tenantPropertyEntitlements.propertyId }).from(tenantPropertyEntitlements)
          .where(and(eq(tenantPropertyEntitlements.tenantId, request.tenantId), eq(tenantPropertyEntitlements.status, 'active'), inArray(tenantPropertyEntitlements.propertyId, propertyIds)));
        if (entitlements.length !== propertyIds.length) throw new Error('PROPERTY_NOT_ENTITLED');
        for (const domain of available) {
          const claimed = await tx.update(tenantSubdomains).set({ status: 'allocated' })
            .where(and(eq(tenantSubdomains.id, domain.id), eq(tenantSubdomains.status, 'available')))
            .returning({ id: tenantSubdomains.id });
          if (!claimed.length) throw new Error('SUBDOMAIN_UNAVAILABLE');
          await tx.insert(tenantSubdomainAllocations).values({
            id: crypto.randomUUID(), tenantId: request.tenantId, subdomainId: domain.id, status: 'active',
            approvedByEmail: String(req.user?.email || '').toLowerCase(), approvedAt: new Date(),
            releaseBasisJson: JSON.stringify({ requestId: request.id, decisionNote: note }),
          });
          await tx.insert(tenantDomains).values({
            id: crypto.randomUUID(), tenantId: request.tenantId, hostname: domain.hostname,
            domainType: 'partner_subdomain', isPrimary: false,
          });
        }
        await tx.update(tenantSubdomainRequests).set({
          status: 'approved', reviewedByEmail: String(req.user?.email || '').toLowerCase(),
          reviewedAt: new Date(), decisionNote: note,
        }).where(eq(tenantSubdomainRequests.id, request.id));
        await tx.insert(tenantAuditLog).values({
          id: crypto.randomUUID(), tenantId: request.tenantId, actorEmail: String(req.user?.email || '').toLowerCase(),
          action: 'subdomain.release_approved', targetType: 'tenant_subdomain_request', targetId: request.id,
          detailsJson: JSON.stringify({ allocatedSubdomainIds: ids, decisionNote: note, performanceSnapshotId: snapshot.id }),
        });
        return { performanceSnapshotId: snapshot.id, eligibility };
      });
      res.json({ status: 'approved', allocatedCount: ids.length, ...result });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = message === 'REQUEST_NOT_PENDING' ? 404 : ['INVALID_SELECTION', 'SUBDOMAIN_UNAVAILABLE', 'PROPERTY_NOT_ENTITLED', 'PERFORMANCE_GATE_NOT_CONFIGURED', 'PERFORMANCE_GATE_NOT_MET', 'PERFORMANCE_SNAPSHOT_REQUIRED', 'PERFORMANCE_SNAPSHOT_STALE', 'RELEASE_LIMIT_EXCEEDED'].includes(message) ? 409 : 503;
      res.status(status).json({ error: status === 503 ? 'Unable to approve subdomain request.' : message });
    }
  });
}
