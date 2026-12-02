import { db } from '../db/index.ts';
import { tenantDomains, tenantMemberships, tenants } from '../db/schema.ts';

function cleanHost(value: string | undefined): string {
  return String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
}

/**
 * Creates only synthetic tenant fixtures in the isolated staging database.
 * Cloud Run's immutable K_SERVICE identity and an explicit feature flag are
 * both required; this routine cannot run on the production service.
 */
export async function seedStagingTenantFixtures(): Promise<void> {
  if (process.env.K_SERVICE !== 'atoll-desk-staging' || process.env.STAGING_TEST_FIXTURES_ENABLED !== 'true') return;

  const platformHost = cleanHost(process.env.STAGING_PLATFORM_HOST || process.env.ATOLL_PLATFORM_HOSTS?.split(',')[0]);
  const partnerHost = cleanHost(process.env.STAGING_PARTNER_HOST);
  if (!platformHost || !partnerHost || platformHost === partnerHost) {
    throw new Error('Staging tenant fixture hosts are missing or invalid.');
  }

  const now = new Date();
  const tenantRows = [
    { id: 'tenant-atolldesk-platform', slug: 'atolldesk', displayName: 'Atoll Desk', tenantType: 'platform' },
    { id: 'tenant-reservationsandsales-staging', slug: 'reservationsandsales-staging', displayName: 'Reservations & Sales (Staging)', tenantType: 'partner' },
  ];
  for (const tenant of tenantRows) {
    await db.insert(tenants).values({ ...tenant, status: 'active' }).onConflictDoUpdate({
      target: tenants.id,
      set: { slug: tenant.slug, displayName: tenant.displayName, tenantType: tenant.tenantType, status: 'active', updatedAt: now },
    });
  }

  const domainRows = [
    { id: 'domain-atoll-staging-platform', tenantId: 'tenant-atolldesk-platform', hostname: platformHost, domainType: 'platform' },
    { id: 'domain-atoll-staging-partner', tenantId: 'tenant-reservationsandsales-staging', hostname: partnerHost, domainType: 'partner_subdomain' },
  ];
  for (const domain of domainRows) {
    await db.insert(tenantDomains).values({ ...domain, isPrimary: true, verifiedAt: now }).onConflictDoUpdate({
      target: tenantDomains.id,
      set: { tenantId: domain.tenantId, hostname: domain.hostname, domainType: domain.domainType, isPrimary: true, verifiedAt: now },
    });
  }

  const membershipRows = [
    { id: 'membership-atoll-staging-platform-admin', tenantId: 'tenant-atolldesk-platform', email: 'atoll-staging-platform-admin@example.com', role: 'platform_superuser' },
    { id: 'membership-atoll-staging-partner-admin', tenantId: 'tenant-reservationsandsales-staging', email: 'atoll-staging-partner-admin@example.com', role: 'partner_admin' },
  ];
  for (const membership of membershipRows) {
    await db.insert(tenantMemberships).values({ ...membership, status: 'active', userId: null }).onConflictDoUpdate({
      target: [tenantMemberships.tenantId, tenantMemberships.email],
      set: { role: membership.role, status: 'active', userId: null, updatedAt: now },
    });
  }

  console.info('Isolated staging tenant fixtures are ready.');
}
