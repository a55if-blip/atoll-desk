export type TenantType = 'platform' | 'partner';
export type TenantRole = 'platform_superuser' | 'partner_admin' | 'sales' | 'reservations' | 'finance' | 'auditor';

export interface TenantDomainRecord {
  hostname: string;
  tenantId: string;
  tenantStatus: 'active' | 'suspended' | 'pending' | 'pending_setup';
  tenantType: TenantType;
  domainVerified: boolean;
}
export interface TenantMembershipRecord {
  tenantId: string;
  email: string;
  role: TenantRole;
  status: 'active' | 'suspended' | 'invited';
}
export interface TenantAccessInput {
  host: string;
  platformTenantId?: string;
  email: string;
  emailVerified: boolean;
  domains: TenantDomainRecord[];
  memberships: TenantMembershipRecord[];
}
export type TenantAccessResult =
  | { allowed: true; tenantId: string; role: TenantRole; platformOverride: boolean }
  | { allowed: false; reason: 'invalid_host' | 'unknown_domain' | 'domain_unverified' | 'tenant_inactive' | 'email_unverified' | 'membership_missing' | 'membership_inactive' };

export function normalizeRequestHostname(host: string): string | null {
  const raw = host.trim().toLowerCase();
  if (!raw || raw.includes(',') || /[\\/\s@]/.test(raw)) return null;
  if (raw.startsWith('[')) return null;
  const candidate = raw.replace(/:\d+$/, '').replace(/\.$/, '');
  if (candidate.length > 253 || !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(candidate)) return null;
  return candidate;
}

/**
 * Resolve a tenant host normally from Host. A test-only override is accepted
 * only by the exact staging service, only when explicitly enabled, and only
 * for the configured synthetic partner host. Production never trusts it.
 */
export function resolveTenantRequestHostname(input: {
  hostHeader: string;
  stagingTestHostHeader?: string;
  serviceName?: string;
  stagingTestHostHeaderEnabled?: string;
  configuredPartnerHost?: string;
}): string | null {
  const primary = normalizeRequestHostname(input.hostHeader);
  if (input.serviceName !== 'atoll-desk-staging' || input.stagingTestHostHeaderEnabled !== 'true') {
    return primary;
  }
  const override = normalizeRequestHostname(input.stagingTestHostHeader || '');
  const configuredPartner = normalizeRequestHostname(input.configuredPartnerHost || '');
  return override && configuredPartner && override === configuredPartner ? override : primary;
}

export function isLocalhostApiBypassAllowed(
  hostname: string | null,
  nodeEnv: string | undefined,
  explicitProductionOptIn: string | undefined,
): boolean {
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  return isLoopback && (nodeEnv !== 'production' || explicitProductionOptIn === 'true');
}

/**
 * Exact-host compatibility allowlist for the platform workspace while the
 * tenant-domain schema is being bootstrapped. Never accepts wildcard domains.
 */
export function isConfiguredPlatformHostname(host: string, configuredHosts: string | undefined): boolean {
  if (!configuredHosts?.trim()) return false;
  const hostname = normalizeRequestHostname(host);
  if (!hostname) return false;
  const allowlist = configuredHosts.split(',').map((value) => normalizeRequestHostname(value)).filter(
    (value): value is string => value !== null,
  );
  return allowlist.includes(hostname);
}

/** Detect only PostgreSQL undefined-table errors, including Drizzle cause wrappers. */
export function isMissingTenantDomainSchemaError(error: unknown): boolean {
  const seen = new Set<object>();
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    if (seen.has(current)) break;
    seen.add(current);
    const record = current as Record<string, unknown>;
    if (record.code === '42P01') {
      const message = String(record.message || '');
      const table = String(record.table || '');
      // Never use this compatibility path for a different missing table.
      return /tenant_domains/i.test(message) || table === 'tenant_domains';
    }
    current = record.cause;
  }
  return false;
}

export function canUsePlatformSchemaBootstrapFallback(input: {
  host: string;
  configuredPlatformHosts: string | undefined;
  email: string;
  emailVerified: boolean;
  configuredAdminEmails: string | undefined;
  error: unknown;
}): boolean {
  if (!input.emailVerified || !isMissingTenantDomainSchemaError(input.error)) return false;
  if (!isConfiguredPlatformHostname(input.host, input.configuredPlatformHosts)) return false;
  const email = input.email.trim().toLowerCase();
  if (!email) return false;
  const admins = new Set((input.configuredAdminEmails || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean));
  return admins.has(email);
}

export interface TenantSlugAccessInput {
  host: string;
  configuredPlatformHosts: string | undefined;
  workspaceSlug: string;
  email: string;
  emailVerified: boolean;
  platformDomainVerified: boolean;
  tenant: {
    id: string;
    slug: string;
    tenantType: TenantType;
    status: 'active' | 'suspended' | 'pending' | 'pending_setup';
  } | null;
  membership: TenantMembershipRecord | null;
}

/**
 * Resolve a partner workspace selected from the platform host. The slug is
 * only a lookup hint: access requires an exact platform host, active partner
 * tenant, verified email and an active membership in that same tenant.
 */
const PARTNER_WORKSPACE_ROLES = new Set<TenantRole>(['partner_admin', 'sales', 'reservations', 'finance', 'auditor']);

export function resolveTenantSlugAccess(input: TenantSlugAccessInput): TenantAccessResult {
  if (!isConfiguredPlatformHostname(input.host, input.configuredPlatformHosts)) {
    return { allowed: false, reason: 'invalid_host' };
  }
  const rawSlug = input.workspaceSlug.trim();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(rawSlug)) {
    return { allowed: false, reason: 'unknown_domain' };
  }
  if (!input.emailVerified) return { allowed: false, reason: 'email_unverified' };
  if (!input.platformDomainVerified) return { allowed: false, reason: 'domain_unverified' };
  const email = input.email.trim().toLowerCase();
  if (!email || !input.tenant || input.tenant.slug !== rawSlug || input.tenant.tenantType !== 'partner') {
    return { allowed: false, reason: 'unknown_domain' };
  }
  if (input.tenant.status !== 'active') return { allowed: false, reason: 'tenant_inactive' };
  const membership = input.membership;
  if (
    !membership ||
    membership.email.trim().toLowerCase() !== email ||
    membership.tenantId !== input.tenant.id ||
    !PARTNER_WORKSPACE_ROLES.has(membership.role)
  ) {
    return { allowed: false, reason: 'membership_missing' };
  }
  if (membership.status !== 'active') return { allowed: false, reason: 'membership_inactive' };
  return { allowed: true, tenantId: input.tenant.id, role: membership.role, platformOverride: false };
}

export function resolveTenantAccess(input: TenantAccessInput): TenantAccessResult {
  const hostname = normalizeRequestHostname(input.host);
  if (!hostname) return { allowed: false, reason: 'invalid_host' };
  const domain = input.domains.find((item) => item.hostname.toLowerCase() === hostname);
  if (!domain) return { allowed: false, reason: 'unknown_domain' };
  if (domain.tenantStatus !== 'active') return { allowed: false, reason: 'tenant_inactive' };
  if (!input.emailVerified) return { allowed: false, reason: 'email_unverified' };
  const email = input.email.trim().toLowerCase();
  if (!email) return { allowed: false, reason: 'membership_missing' };
  const matchingMemberships = input.memberships.filter(
    (membership) => membership.email.trim().toLowerCase() === email,
  );
  const activeMemberships = matchingMemberships.filter((membership) => membership.status === 'active');
  const platformTenantId = input.platformTenantId ?? input.domains.find((item) => item.tenantType === 'platform')?.tenantId;
  // Platform override is valid only for a membership scoped to the platform tenant.
  const platformMembership = activeMemberships.find((membership) =>
    membership.tenantId === platformTenantId && membership.role === 'platform_superuser',
  );

  // A platform superuser may enter the platform's own unverified domain to
  // complete its DNS challenge. No partner domain receives this exception.
  if (platformMembership && domain.tenantType === 'platform' && !domain.domainVerified) {
    return { allowed: true, tenantId: domain.tenantId, role: 'platform_superuser', platformOverride: true };
  }
  if (!domain.domainVerified) return { allowed: false, reason: 'domain_unverified' };
  if (platformMembership) {
    return { allowed: true, tenantId: domain.tenantId, role: 'platform_superuser', platformOverride: true };
  }
  const membership = activeMemberships.find((item) => item.tenantId === domain.tenantId);
  if (!membership) {
    const inactive = matchingMemberships.some((item) => item.tenantId === domain.tenantId && item.status !== 'active');
    return { allowed: false, reason: inactive ? 'membership_inactive' : 'membership_missing' };
  }
  // Platform domains accept only platform-superuser memberships; partner domains
  // must never gain a platform override from a partner-scoped role string.
  if ((domain.tenantType === 'platform' && membership.role !== 'platform_superuser') ||
      (domain.tenantType === 'partner' && membership.role === 'platform_superuser')) {
    return { allowed: false, reason: 'membership_missing' };
  }
  return { allowed: true, tenantId: domain.tenantId, role: membership.role, platformOverride: false };
}

export function isValidProfitMarginSplit(partnerSharePct: number, platformSharePct: number): boolean {
  if (!Number.isFinite(partnerSharePct) || !Number.isFinite(platformSharePct)) return false;
  if (partnerSharePct < 0 || partnerSharePct > 100 || platformSharePct < 0 || platformSharePct > 60) return false;
  const partnerCents = partnerSharePct * 100;
  const platformCents = platformSharePct * 100;
  return Math.abs(partnerCents - Math.round(partnerCents)) < 1e-7 &&
    Math.abs(platformCents - Math.round(platformCents)) < 1e-7 &&
    Math.round(partnerCents + platformCents) === 10000;
}

export const INITIAL_TENANT_CONFIGURATION = Object.freeze({
  platform: { id: 'tenant-atolldesk-platform', hostname: 'atolldesk.xyz', superuserEmail: 'abc@atolldesk.xyz' },
  partner: {
    id: 'tenant-reservationsandsales',
    slug: 'reservationsandsales',
    canonicalDomain: 'reservationsandsales.com',
    platformSubdomain: 'reservationsandsales.atolldesk.xyz',
    adminEmail: 'asif@reservationsandsales.com',
    whatsappE164: '+9609633388',
    partnerSharePct: 50,
    platformSharePct: 50,
    platformShareMaximumPct: 60,
    marginBasis: 'booking_profit_margin',
  },
});


export interface SubdomainGrowthCriteria {
  minLeadCount: number;
  minQualifiedLeadCount: number;
  minBookingCount: number;
  minConversionPct: number;
  minResponseSlaPct: number;
}
export interface VerifiedPartnerPerformance {
  leadCount: number | null;
  qualifiedLeadCount: number | null;
  bookingCount: number | null;
  responseSlaPct: number | null;
}
export function evaluateSubdomainReleaseEligibility(
  performance: VerifiedPartnerPerformance | null,
  criteria: SubdomainGrowthCriteria | null,
): { eligible: boolean; reason: string; conversionPct: number | null } {
  if (!criteria) return { eligible: false, reason: 'growth_policy_not_configured', conversionPct: null };
  if (!performance) return { eligible: false, reason: 'verified_performance_unavailable', conversionPct: null };
  if (performance.leadCount === null || performance.qualifiedLeadCount === null || performance.bookingCount === null || performance.responseSlaPct === null) {
    return { eligible: false, reason: 'performance_snapshot_incomplete', conversionPct: null };
  }
  const conversionPct = performance.leadCount > 0 ? performance.bookingCount / performance.leadCount * 100 : 0;
  const met = performance.leadCount >= criteria.minLeadCount &&
    performance.qualifiedLeadCount >= criteria.minQualifiedLeadCount &&
    performance.bookingCount >= criteria.minBookingCount &&
    conversionPct >= criteria.minConversionPct &&
    performance.responseSlaPct >= criteria.minResponseSlaPct;
  return { eligible: met, reason: met ? 'all_verified_thresholds_met' : 'performance_thresholds_not_met', conversionPct };
}
