import { eq } from 'drizzle-orm';
import { db, withTransientDbRetry } from './index.ts';
import { tenantDomains, tenants } from './schema.ts';

export interface TenantDomainResolution {
  tenantId: string;
  slug: string;
  displayName: string;
  tenantType: string;
  tenantStatus: string;
  domainVerifiedAt: Date | null;
}

export interface TenantSlugResolution {
  id: string;
  slug: string;
  displayName: string;
  tenantType: string;
  status: string;
}

/**
 * The canonical database lookup for a Host-to-tenant mapping.
 * Authorization decisions belong in tenantPolicy; this repository only
 * resolves the persisted mapping and deliberately propagates schema failures.
 */
export async function findTenantDomainByHostname(hostname: string): Promise<TenantDomainResolution | null> {
  const rows = await withTransientDbRetry(() => db
    .select({
      tenantId: tenants.id,
      slug: tenants.slug,
      displayName: tenants.displayName,
      tenantType: tenants.tenantType,
      tenantStatus: tenants.status,
      domainVerifiedAt: tenantDomains.verifiedAt,
    })
    .from(tenantDomains)
    .innerJoin(tenants, eq(tenantDomains.tenantId, tenants.id))
    .where(eq(tenantDomains.hostname, hostname))
    .limit(1));
  return rows[0] ?? null;
}


/** Resolve a partner tenant by its stable slug; membership authorization is performed by tenantAccess. */
export async function findTenantBySlug(slug: string): Promise<TenantSlugResolution | null> {
  const rows = await withTransientDbRetry(() => db
    .select({
      id: tenants.id,
      slug: tenants.slug,
      displayName: tenants.displayName,
      tenantType: tenants.tenantType,
      status: tenants.status,
    })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1));
  return rows[0] ?? null;
}
