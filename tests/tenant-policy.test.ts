import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalhostApiBypassAllowed, isValidProfitMarginSplit } from '../src/server/tenantPolicy.ts';
import {
  INITIAL_TENANT_CONFIGURATION,
  normalizeRequestHostname,
  resolveTenantRequestHostname,
  resolveTenantAccess,
  resolveTenantSlugAccess,
  type TenantAccessResult,
  type TenantDomainRecord,
  type TenantMembershipRecord,
} from '../src/server/tenantPolicy.ts';

const deniedReason = (result: TenantAccessResult) => 'reason' in result ? result.reason : 'allowed';
const domains: TenantDomainRecord[] = [
  { hostname: 'atolldesk.xyz', tenantId: 'platform', tenantStatus: 'active', tenantType: 'platform', domainVerified: true },
  { hostname: 'reservationsandsales.com', tenantId: 'partner-a', tenantStatus: 'active', tenantType: 'partner', domainVerified: true },
  { hostname: 'reservationsandsales.atolldesk.xyz', tenantId: 'partner-a', tenantStatus: 'active', tenantType: 'partner', domainVerified: true },
  { hostname: 'other.atolldesk.xyz', tenantId: 'partner-b', tenantStatus: 'active', tenantType: 'partner', domainVerified: true },
];
const memberships: TenantMembershipRecord[] = [
  { tenantId: 'platform', email: 'abc@atolldesk.xyz', role: 'platform_superuser', status: 'active' },
  { tenantId: 'partner-a', email: 'asif@reservationsandsales.com', role: 'partner_admin', status: 'active' },
];

test('staging test host override is exact-service, flag, and partner-host scoped', () => {
  const input = {
    hostHeader: 'partner-release-candidate---atoll-desk-staging-rhiad5tcea-uw.a.run.app',
    stagingTestHostHeader: 'reservationsandsales.staging.atolldesk.xyz',
    serviceName: 'atoll-desk-staging',
    stagingTestHostHeaderEnabled: 'true',
    configuredPartnerHost: 'reservationsandsales.staging.atolldesk.xyz',
  };
  assert.equal(resolveTenantRequestHostname(input), 'reservationsandsales.staging.atolldesk.xyz');
  assert.equal(resolveTenantRequestHostname({ ...input, serviceName: 'atoll-desk' }), input.hostHeader);
  assert.equal(resolveTenantRequestHostname({ ...input, stagingTestHostHeaderEnabled: 'false' }), input.hostHeader);
  assert.equal(resolveTenantRequestHostname({ ...input, stagingTestHostHeader: 'evil.example' }), input.hostHeader);
  assert.equal(resolveTenantRequestHostname({ ...input, configuredPartnerHost: 'other.example' }), input.hostHeader);
});

test('normalizes safe host header forms and rejects ambiguous host values', () => {
  assert.equal(normalizeRequestHostname('ReservationsAndSales.com:443'), 'reservationsandsales.com');
  assert.equal(normalizeRequestHostname('reservationsandsales.com.'), 'reservationsandsales.com');
  assert.equal(normalizeRequestHostname('evil.com, reservationsandsales.com'), null);
  assert.equal(normalizeRequestHostname('https://reservationsandsales.com'), null);
});

test('partner admin can access only the matching partner tenant', () => {
  assert.deepEqual(resolveTenantAccess({
    host: 'reservationsandsales.com', email: 'Asif@ReservationsAndSales.com',
    emailVerified: true, domains, memberships,
  }), { allowed: true, tenantId: 'partner-a', role: 'partner_admin', platformOverride: false });
});

test('partner admin is denied on a different partner domain', () => {
  assert.deepEqual(resolveTenantAccess({
    host: 'other.atolldesk.xyz', email: 'asif@reservationsandsales.com',
    emailVerified: true, domains, memberships,
  }), { allowed: false, reason: 'membership_missing' });
});

test('platform override requires a platform-tenant membership, not a partner-scoped role string', () => {
  const partnerScopedPlatformRole: TenantMembershipRecord[] = [
    { tenantId: 'partner-a', email: 'intruder@example.com', role: 'platform_superuser', status: 'active' },
  ];
  assert.deepEqual(resolveTenantAccess({
    host: 'reservationsandsales.com', email: 'intruder@example.com',
    emailVerified: true, domains, memberships: partnerScopedPlatformRole,
  }), { allowed: false, reason: 'membership_missing' });
});

test('platform domains reject partner-role memberships', () => {
  const partnerRoleOnPlatform: TenantMembershipRecord[] = [
    { tenantId: 'platform', email: 'intruder@example.com', role: 'partner_admin', status: 'active' },
  ];
  assert.deepEqual(resolveTenantAccess({
    host: 'atolldesk.xyz', email: 'intruder@example.com',
    emailVerified: true, domains, memberships: partnerRoleOnPlatform,
  }), { allowed: false, reason: 'membership_missing' });
});

test('platform superuser can administer a verified partner workspace', () => {
  assert.deepEqual(resolveTenantAccess({
    host: 'reservationsandsales.atolldesk.xyz', email: 'abc@atolldesk.xyz',
    emailVerified: true, domains, memberships,
  }), { allowed: true, tenantId: 'partner-a', role: 'platform_superuser', platformOverride: true });
});

test('platform superuser can enter only the platform own unverified domain during DNS setup', () => {
  const unverifiedPlatform = domains.map((domain) => domain.tenantId === 'platform'
    ? { ...domain, domainVerified: false } : domain);
  assert.deepEqual(resolveTenantAccess({
    host: 'atolldesk.xyz', email: 'abc@atolldesk.xyz',
    emailVerified: true, domains: unverifiedPlatform, memberships,
  }), { allowed: true, tenantId: 'platform', role: 'platform_superuser', platformOverride: true });

  const unverifiedPartner = domains.map((domain) => domain.tenantId === 'partner-a'
    ? { ...domain, domainVerified: false } : domain);
  assert.equal(deniedReason(resolveTenantAccess({
    host: 'reservationsandsales.atolldesk.xyz', email: 'abc@atolldesk.xyz',
    emailVerified: true, domains: unverifiedPartner, memberships,
  })), 'domain_unverified');
});

test('unknown, unverified and suspended domains fail closed', () => {
  assert.equal(deniedReason(resolveTenantAccess({
    host: 'unknown.example', email: 'asif@reservationsandsales.com',
    emailVerified: true, domains, memberships,
  })), 'unknown_domain');
  const unverified = domains.map((domain) => domain.hostname === 'reservationsandsales.com'
    ? { ...domain, domainVerified: false } : domain);
  assert.equal(deniedReason(resolveTenantAccess({
    host: 'reservationsandsales.com', email: 'asif@reservationsandsales.com',
    emailVerified: true, domains: unverified, memberships,
  })), 'domain_unverified');
  assert.equal(deniedReason(resolveTenantAccess({
    host: 'reservationsandsales.com', email: 'asif@reservationsandsales.com',
    emailVerified: false, domains, memberships,
  })), 'email_unverified');
  const suspended = domains.map((domain) => domain.hostname === 'reservationsandsales.com'
    ? { ...domain, tenantStatus: 'suspended' as const } : domain);
  assert.equal(deniedReason(resolveTenantAccess({
    host: 'reservationsandsales.com', email: 'asif@reservationsandsales.com',
    emailVerified: true, domains: suspended, memberships,
  })), 'tenant_inactive');
});

test('the canonical partner details and commercial cap remain explicit', () => {
  assert.equal(INITIAL_TENANT_CONFIGURATION.partner.whatsappE164, '+9609633388');
  assert.equal(INITIAL_TENANT_CONFIGURATION.partner.canonicalDomain, 'reservationsandsales.com');
  assert.equal(INITIAL_TENANT_CONFIGURATION.partner.platformSharePct, 50);
  assert.equal(INITIAL_TENANT_CONFIGURATION.partner.platformShareMaximumPct, 60);
  assert.equal(INITIAL_TENANT_CONFIGURATION.partner.marginBasis, 'booking_profit_margin');
});


test('profit margin split is exactly 100%, limited to two decimal places and capped at 60% platform share', () => {
  assert.equal(isValidProfitMarginSplit(50, 50), true);
  assert.equal(isValidProfitMarginSplit(40, 60), true);
  assert.equal(isValidProfitMarginSplit(60, 40), true);
  assert.equal(isValidProfitMarginSplit(39.99, 60.01), false);
  assert.equal(isValidProfitMarginSplit(50.001, 49.999), false);
  assert.equal(isValidProfitMarginSplit(50, 49), false);
  assert.equal(isValidProfitMarginSplit(101, -1), false);
  assert.equal(isValidProfitMarginSplit(Number.NaN, 50), false);
});


test('production localhost API bypass is opt-in and never accepts arbitrary .localhost subdomains', () => {
  assert.equal(isLocalhostApiBypassAllowed('127.0.0.1', 'production', undefined), false);
  assert.equal(isLocalhostApiBypassAllowed('localhost', 'production', 'true'), true);
  assert.equal(isLocalhostApiBypassAllowed('::1', 'production', 'true'), true);
  assert.equal(isLocalhostApiBypassAllowed('localhost', 'test', undefined), true);
  assert.equal(isLocalhostApiBypassAllowed('evil.localhost', 'production', 'true'), false);
  assert.equal(isLocalhostApiBypassAllowed('partner.example', 'development', 'true'), false);
});


test('pending_setup partner tenants remain inaccessible even with a verified hostname and admin membership', () => {
  const result = resolveTenantAccess({
    host: 'new-partner.atolldesk.xyz',
    email: 'owner@new-partner.mv',
    emailVerified: true,
    domains: [{ hostname: 'new-partner.atolldesk.xyz', tenantId: 'tenant-new', tenantStatus: 'pending_setup', tenantType: 'partner', domainVerified: false }],
    memberships: [{ tenantId: 'tenant-new', email: 'owner@new-partner.mv', role: 'partner_admin', status: 'active' }],
  });
  assert.deepEqual(result, { allowed: false, reason: 'tenant_inactive' });
});

test('platform-hosted partner workspace requires exact platform host, active partner tenant and active same-email membership', () => {
  const base = {
    host: 'atolldesk.xyz',
    configuredPlatformHosts: 'atolldesk.xyz,app.atolldesk.xyz',
    workspaceSlug: 'reservationsandsales',
    email: 'ASIF@RESERVATIONSANDSALES.COM',
    emailVerified: true,
    platformDomainVerified: true,
    tenant: { id: 'partner-a', slug: 'reservationsandsales', tenantType: 'partner' as const, status: 'active' as const },
    membership: { tenantId: 'partner-a', email: 'asif@reservationsandsales.com', role: 'partner_admin' as const, status: 'active' as const },
  };
  assert.deepEqual(resolveTenantSlugAccess(base), {
    allowed: true, tenantId: 'partner-a', role: 'partner_admin', platformOverride: false,
  });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, platformDomainVerified: false }), { allowed: false, reason: 'domain_unverified' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, host: 'evil.example' }), { allowed: false, reason: 'invalid_host' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, workspaceSlug: '../reservationsandsales' }), { allowed: false, reason: 'unknown_domain' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, workspaceSlug: 'other-partner' }), { allowed: false, reason: 'unknown_domain' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, emailVerified: false }), { allowed: false, reason: 'email_unverified' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, membership: { ...base.membership, email: 'someone@example.com' } }), { allowed: false, reason: 'membership_missing' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, membership: { ...base.membership, status: 'invited' } }), { allowed: false, reason: 'membership_inactive' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, membership: { ...base.membership, status: 'suspended' } }), { allowed: false, reason: 'membership_inactive' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, membership: { ...base.membership, tenantId: 'partner-b' } }), { allowed: false, reason: 'membership_missing' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, tenant: { ...base.tenant, status: 'suspended' } }), { allowed: false, reason: 'tenant_inactive' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, tenant: { ...base.tenant, tenantType: 'platform' } }), { allowed: false, reason: 'unknown_domain' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, membership: { ...base.membership, role: 'platform_superuser' } }), { allowed: false, reason: 'membership_missing' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, membership: { ...base.membership, role: 'unknown_role' as typeof base.membership.role } }), { allowed: false, reason: 'membership_missing' });
  assert.deepEqual(resolveTenantSlugAccess({ ...base, workspaceSlug: 'ReservationsAndSales' }), { allowed: false, reason: 'unknown_domain' });
});
