import type { NextFunction, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import type { AuthRequest } from './auth.ts';
import { db, withTransientDbRetry } from '../db/index.ts';
import { tenantMemberships } from '../db/schema.ts';
import { findTenantBySlug, findTenantDomainByHostname } from '../db/tenantRepository.ts';
import { canUsePlatformSchemaBootstrapFallback, isConfiguredPlatformHostname, normalizeRequestHostname, resolveTenantAccess, resolveTenantRequestHostname, resolveTenantSlugAccess, type TenantRole, type TenantType } from '../server/tenantPolicy.ts';

declare module './auth.ts' {
  interface AuthRequest {
    tenant?: {
      id: string;
      slug: string;
      displayName: string;
      type: 'platform' | 'partner';
      role: TenantRole;
      platformOverride: boolean;
    };
  }
}

/**
 * Resolves the tenant from the incoming Host header and the authenticated,
 * verified email. Unknown hosts, missing memberships, suspended tenants, and
 * database failures are denied. Never use query/body tenant IDs for routing.
 */
export async function requireTenantAccess(req: AuthRequest, res: Response, next: NextFunction) {
  const email = String(req.user?.email || '').trim().toLowerCase();
  const emailVerified = req.user?.email_verified === true;
  if (!email || !emailVerified) {
    return res.status(403).json({ error: 'A verified account is required for this workspace.' });
  }
  const hostname = resolveTenantRequestHostname({
    hostHeader: String(req.headers.host || ''),
    stagingTestHostHeader: String(req.headers['x-staging-test-host'] || ''),
    serviceName: process.env.K_SERVICE,
    stagingTestHostHeaderEnabled: process.env.STAGING_TEST_HOST_HEADER_ENABLED,
    configuredPartnerHost: process.env.STAGING_PARTNER_HOST,
  });
  if (!hostname) return res.status(404).json({ error: 'Workspace domain is not recognized.' });

  // A partner workspace may be selected on an Atoll Desk platform host without
  // partner DNS. The header is only a slug lookup hint; every request still
  // requires a fresh active tenant and same-email membership check.
  const rawWorkspaceSlug = req.headers['x-atoll-workspace-slug'];
  if (rawWorkspaceSlug !== undefined) {
    const workspaceSlug = typeof rawWorkspaceSlug === 'string' ? rawWorkspaceSlug.trim() : '';
    if (!workspaceSlug || !isConfiguredPlatformHostname(hostname, process.env.ATOLL_PLATFORM_HOSTS)) {
      return res.status(404).json({ error: 'Partner workspace is not available on this host.' });
    }
    try {
      const domain = await findTenantDomainByHostname(hostname);
      if (
        !domain ||
        domain.tenantId !== 'tenant-atolldesk-platform' ||
        domain.tenantType !== 'platform' ||
        domain.tenantStatus !== 'active'
      ) {
        return res.status(404).json({ error: 'Partner workspace is not available on this host.' });
      }

      const tenant = await findTenantBySlug(workspaceSlug);
      const membershipRows = tenant
        ? await withTransientDbRetry(() => db
          .select({
            tenantId: tenantMemberships.tenantId,
            email: tenantMemberships.email,
            role: tenantMemberships.role,
            status: tenantMemberships.status,
          })
          .from(tenantMemberships)
          .where(and(
            eq(tenantMemberships.tenantId, tenant.id),
            eq(tenantMemberships.email, email),
          ))
          .limit(1))
        : [];
      const membership = membershipRows[0]
        ? {
          tenantId: membershipRows[0].tenantId,
          email: membershipRows[0].email,
          role: membershipRows[0].role as TenantRole,
          status: membershipRows[0].status as 'active' | 'suspended' | 'invited',
        }
        : null;
      const access = resolveTenantSlugAccess({
        host: hostname,
        configuredPlatformHosts: process.env.ATOLL_PLATFORM_HOSTS,
        workspaceSlug,
        email,
        emailVerified,
        platformDomainVerified: domain.domainVerifiedAt !== null,
        tenant: tenant ? {
          id: tenant.id,
          slug: tenant.slug,
          tenantType: tenant.tenantType as TenantType,
          status: tenant.status as 'active' | 'suspended' | 'pending' | 'pending_setup',
        } : null,
        membership,
      });
      if (!access.allowed) {
        if (access.reason === 'email_unverified') {
          return res.status(403).json({ error: 'A verified account is required for this workspace.' });
        }
        if (access.reason === 'membership_missing' || access.reason === 'membership_inactive') {
          return res.status(403).json({ error: 'You are not an active member of this workspace.' });
        }
        if (access.reason === 'tenant_inactive') {
          return res.status(403).json({ error: 'This workspace is not active.' });
        }
        if (access.reason === 'domain_unverified') {
          return res.status(403).json({ error: 'Platform workspace domain ownership has not been verified.' });
        }
        return res.status(404).json({ error: 'Partner workspace is not recognized.' });
      }

      req.tenant = {
        id: access.tenantId,
        slug: tenant!.slug,
        displayName: tenant!.displayName,
        type: 'partner',
        role: access.role,
        platformOverride: false,
      };
      return next();
    } catch (error) {
      console.error('Platform-hosted partner workspace resolution failed:', error);
      return res.status(503).json({ error: 'Partner workspace authorization is temporarily unavailable.' });
    }
  }

  try {
    const domain = await findTenantDomainByHostname(hostname);
    if (!domain) return res.status(404).json({ error: 'Workspace domain is not recognized.' });

    // Load both possible memberships, then make the authorization decision in
    // the same pure policy function used by the unit tests. This prevents the
    // live middleware and its tested policy from drifting apart.
    const [platformRows, membershipRows] = await Promise.all([
      withTransientDbRetry(() => db
        .select({ role: tenantMemberships.role })
        .from(tenantMemberships)
        .where(and(
          eq(tenantMemberships.tenantId, 'tenant-atolldesk-platform'),
          eq(tenantMemberships.email, email),
          eq(tenantMemberships.role, 'platform_superuser'),
          eq(tenantMemberships.status, 'active'),
        ))
        .limit(1)),
      withTransientDbRetry(() => db
        .select({ role: tenantMemberships.role, status: tenantMemberships.status })
        .from(tenantMemberships)
        .where(and(
          eq(tenantMemberships.tenantId, domain.tenantId),
          eq(tenantMemberships.email, email),
        ))
        .limit(1)),
    ]);

    const access = resolveTenantAccess({
      host: hostname,
      platformTenantId: 'tenant-atolldesk-platform',
      email,
      emailVerified,
      domains: [{
        hostname,
        tenantId: domain.tenantId,
        tenantStatus: domain.tenantStatus as 'active' | 'suspended' | 'pending' | 'pending_setup',
        tenantType: domain.tenantType as 'platform' | 'partner',
        domainVerified: domain.domainVerifiedAt !== null,
      }],
      memberships: [
        ...platformRows.map((membership) => ({
          tenantId: 'tenant-atolldesk-platform',
          email,
          role: membership.role as TenantRole,
          status: 'active' as const,
        })),
        ...membershipRows.map((membership) => ({
          tenantId: domain.tenantId,
          email,
          role: membership.role as TenantRole,
          status: membership.status as 'active' | 'suspended' | 'invited',
        })),
      ],
    });
    if (!access.allowed) {
      if (access.reason === 'tenant_inactive') return res.status(403).json({ error: 'This workspace is not active.' });
      if (access.reason === 'domain_unverified') return res.status(403).json({ error: 'Workspace domain ownership has not been verified.' });
      if (access.reason === 'membership_missing' || access.reason === 'membership_inactive') {
        return res.status(403).json({ error: 'You are not a member of this workspace.' });
      }
      if (access.reason === 'email_unverified') {
        return res.status(403).json({ error: 'A verified account is required for this workspace.' });
      }
      return res.status(404).json({ error: 'Workspace domain is not recognized.' });
    }

    req.tenant = {
      id: access.tenantId,
      slug: domain.slug,
      displayName: domain.displayName,
      type: domain.tenantType as 'platform' | 'partner',
      role: access.role,
      platformOverride: access.platformOverride,
    };
    return next();
  } catch (error) {
    // The production tenant schema is not yet migrated. Permit only a verified
    // platform administrator on an exact configured platform host to continue
    // into the legacy platform workspace. Partner/custom hosts remain denied.
    if (canUsePlatformSchemaBootstrapFallback({
      host: String(req.headers.host || ''),
      configuredPlatformHosts: process.env.ATOLL_PLATFORM_HOSTS,
      email,
      emailVerified,
      configuredAdminEmails: process.env.ATOLL_ADMIN_EMAILS,
      error,
    })) {
      req.tenant = {
        id: 'tenant-atolldesk-platform',
        slug: 'atolldesk',
        displayName: 'Atoll Desk',
        type: 'platform',
        role: 'platform_superuser',
        platformOverride: true,
      };
      console.warn('Platform admin entered schema-bootstrap compatibility mode; partner domains remain blocked.');
      return next();
    }
    console.error('Tenant access resolution failed:', error);
    return res.status(503).json({ error: 'Workspace authorization is temporarily unavailable.' });
  }
}
