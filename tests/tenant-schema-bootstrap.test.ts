import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canUsePlatformSchemaBootstrapFallback,
  isConfiguredPlatformHostname,
  isMissingTenantDomainSchemaError,
} from '../src/server/tenantPolicy.ts';

test('bootstrap allowlist accepts only explicitly configured platform hosts', () => {
  const configured = 'atolldesk.xyz, atoll-desk-rhiad5tcea-uw.a.run.app';
  assert.equal(isConfiguredPlatformHostname('ATOLLDESK.XYZ:443', configured), true);
  assert.equal(isConfiguredPlatformHostname('atoll-desk-rhiad5tcea-uw.a.run.app', configured), true);
  assert.equal(isConfiguredPlatformHostname('reservationsandsales.com', configured), false);
  assert.equal(isConfiguredPlatformHostname('reservationsandsales.atolldesk.xyz', configured), false);
  assert.equal(isConfiguredPlatformHostname('evil.atolldesk.xyz', configured), false);
  assert.equal(isConfiguredPlatformHostname('unknown.example', configured), false);
  assert.equal(isConfiguredPlatformHostname('atolldesk.xyz', undefined), false);
  assert.equal(isConfiguredPlatformHostname('bad host', configured), false);
});

test('missing tenant-domain schema detection recognizes PostgreSQL undefined-table errors', () => {
  assert.equal(isMissingTenantDomainSchemaError({ code: '42P01', message: 'relation \"tenant_domains\" does not exist' }), true);
  assert.equal(isMissingTenantDomainSchemaError({ cause: { code: '42P01', message: 'relation \"tenant_domains\" does not exist' } }), true);
  assert.equal(isMissingTenantDomainSchemaError({ cause: { cause: { code: '42P01', message: 'relation \"tenant_domains\" does not exist' } } }), true);
  assert.equal(isMissingTenantDomainSchemaError({ code: '42P01', message: 'relation \"users\" does not exist' }), false);
  assert.equal(isMissingTenantDomainSchemaError({ code: '42P01', table: 'users' }), false);
  assert.equal(isMissingTenantDomainSchemaError({ code: '23505' }), false);
  assert.equal(isMissingTenantDomainSchemaError(new Error('database unavailable')), false);
  assert.equal(isMissingTenantDomainSchemaError(null), false);
});

test('schema bootstrap fallback is limited to a verified platform admin on an exact platform host', () => {
  const base = {
    host: 'atoll-desk-rhiad5tcea-uw.a.run.app',
    configuredPlatformHosts: 'atolldesk.xyz,atoll-desk-rhiad5tcea-uw.a.run.app',
    email: 'ABC@ATOLLDESK.XYZ',
    emailVerified: true,
    configuredAdminEmails: 'abc@atolldesk.xyz',
    error: { code: '42P01', message: 'relation "tenant_domains" does not exist' },
  };
  assert.equal(canUsePlatformSchemaBootstrapFallback(base), true);
  assert.equal(canUsePlatformSchemaBootstrapFallback({ ...base, host: 'reservationsandsales.com' }), false);
  assert.equal(canUsePlatformSchemaBootstrapFallback({ ...base, host: 'partner.atolldesk.xyz' }), false);
  assert.equal(canUsePlatformSchemaBootstrapFallback({ ...base, emailVerified: false }), false);
  assert.equal(canUsePlatformSchemaBootstrapFallback({ ...base, email: 'sales@example.com' }), false);
  assert.equal(canUsePlatformSchemaBootstrapFallback({ ...base, error: { code: '42P01', message: 'relation "users" does not exist' } }), false);
  assert.equal(canUsePlatformSchemaBootstrapFallback({ ...base, configuredAdminEmails: '' }), false);
});
