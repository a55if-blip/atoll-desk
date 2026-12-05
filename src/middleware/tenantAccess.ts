import type { NextFunction, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import type { AuthRequest } from './auth.ts';
import { db, withTransientDbRetry } from '../db/index.ts';
import { tenantMemberships } from '../db/schema.ts';
import { findTenantDomainByHostname } from '../db/tenantRepository.ts';
import { canUsePlatformSchemaBootstrapFallback, normalizeRequestHostname, resolveTenantAccess, resolveTenantRequestHostname, type TenantRole } from '../server/tenantPolicy.ts';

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
