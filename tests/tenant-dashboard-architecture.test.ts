import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const routes = readFileSync(new URL('../src/server/tenantDashboardRoutes.ts', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../src/db/schema.ts', import.meta.url), 'utf8');
const intake = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
const migrations = [
  '0005_partner_tenancy_foundation.sql',
  '0006_partner_performance_subdomains.sql',
  '0007_partner_lead_performance.sql',
  '0008_unique_property_subdomains.sql',
  '0009_domain_verification.sql',
  '0010_tenant_booking_attributions.sql',
  '0011_tenant_lead_contact_hints.sql',
  '0012_tenant_provider_webhook_events.sql',
];

test('platform and partner dashboard endpoints require authenticated tenant context', () => {
  assert.match(routes, /api\/platform\/dashboard', requireAuth, requireTenantAccess/);
  assert.match(routes, /api\/partner\/dashboard', requireAuth, requireTenantAccess/);
  assert.match(routes, /function platformOwner/);
});

test('subdomain release requires configured performance criteria, tenant data and owner approval', () => {
  assert.match(routes, /PERFORMANCE_GATE_NOT_CONFIGURED/);
  assert.match(routes, /evaluateSubdomainReleaseEligibility/);
  assert.match(routes, /PROPERTY_NOT_ENTITLED/);
  assert.match(routes, /subdomain\.release_approved/);
  assert.match(routes, /eq\(tenantSubdomains\.status, 'available'\)/);
  assert.match(routes, /A decision note of 8–500 characters is required/);
  assert.match(routes, /requiresPlatformApproval: true/);
});

test('partner lead records are tenant-scoped and do not store raw contact details', () => {
  assert.match(schema, /export const tenantLeads = pgTable/);
  assert.match(schema, /tenantDedupeUniq: uniqueIndex\('tenant_leads_tenant_dedupe_uniq'\)/);
  assert.match(schema, /contactHash: text\('contact_hash'\)/);
  assert.doesNotMatch(schema.slice(schema.indexOf('export const tenantLeads'), schema.indexOf('export const tenantLeads') + 1800), /guestPhone|guestEmail|rawPhone/);
  assert.match(intake, /api\/whatsapp\/msra-enquiries\/ingest', requireAuth, requireTenantAccess/);
  assert.match(intake, /tenantId: req\.tenant!?\.id/);
});

test('domain verification uses a one-time hashed challenge and DNS TXT lookup', () => {
  assert.match(routes, /verificationTokenHash/);
  assert.match(routes, /resolveTxt/);
  assert.match(routes, /timingSafeEqual/);
  assert.match(routes, /domain\.verified/);
});

test('all tenant foundation migrations are registered', () => {
  const journal = readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8');
  for (const migration of migrations) {
    const tag = migration.replace('.sql', '');
    assert.ok(journal.includes(tag), tag + ' is registered');
  }
});


test('partner booking performance requires reconciled finance evidence and immutable margin-share attribution', () => {
  assert.ok(routes.includes('/api/platform/partners/:tenantId/leads/:leadId/verify-booking'));
  assert.match(routes, /booking\.arStatus !== 'Paid'/);
  assert.match(routes, /booking\.apStatus !== 'Settled'/);
  assert.match(routes, /BANK_RECONCILIATION_REQUIRED/);
  assert.match(routes, /guestReceiptUsd - Number\(booking\.guestInvoiceUsd\)/);
  assert.match(routes, /supplierPaymentUsd - Number\(booking\.supplierPayableUsd\)/);
  assert.match(routes, /SETTLEMENT_JOURNAL_INVALID/);
  assert.match(routes, /if \(!lead\.qualified\) throw new Error\('LEAD_NOT_QUALIFIED'\)/);
  assert.match(routes, /tenantBookingAttributions/);
  assert.match(routes, /platformSharePct\) > 60/);
  assert.match(schema, /export const tenantBookingAttributions = pgTable/);
  const migration = readFileSync(new URL('../drizzle/0010_tenant_booking_attributions.sql', import.meta.url), 'utf8');
  assert.match(migration, /UNIQUE \(lead_id\)/);
  assert.match(migration, /platform_share_pct <= 60/);
  assert.match(migration, /tenant_booking_attributions_margin_split_chk/);
});


test('partner invitations are claimed only by verified invited identities on verified partner domains', () => {
  assert.match(routes, /api\/tenant\/invitations\/accept/);
  assert.match(routes, /api\/tenant\/invitations\/status/);
  assert.match(routes, /req\.user\?\.email_verified !== true/);
  assert.match(routes, /eq\(tenantMemberships\.status, 'invited'\)/);
  assert.match(routes, /partner\.invitation_accepted/);
});

test('platform owner can version commission terms and revoke property or subdomain entitlements with audit', () => {
  assert.match(routes, /api\/platform\/partners\/:tenantId\/commission-terms/);
  assert.match(routes, /isValidProfitMarginSplit\(partnerSharePct, platformSharePct\)/);
  assert.match(readFileSync(new URL('../src/server/tenantPolicy.ts', import.meta.url), 'utf8'), /platformSharePct > 60/);
  assert.match(routes, /commission_terms\.updated/);
  assert.match(routes, /api\/platform\/partners\/:tenantId\/properties\/:propertyId\/revoke/);
  assert.match(routes, /partner\.property_entitlement_revoked/);
  assert.match(routes, /api\/platform\/subdomain-allocations\/:id\/revoke/);
  assert.match(routes, /subdomain\.allocation_revoked/);
  assert.ok(routes.includes('/api/platform/partners/:tenantId/leads/:leadId/verify-booking'));
  assert.ok(readFileSync(new URL('../src/components/PartnerPlatformModule.tsx', import.meta.url), 'utf8').includes('Verify & attribute'));
  assert.ok(readFileSync(new URL('../src/components/PartnerPlatformModule.tsx', import.meta.url), 'utf8').includes('Accept partner invitation'));
});


test('response SLA counts every lead, including unanswered leads, and manually recorded replies are audited', () => {
  const performance = readFileSync(new URL('../src/server/partnerPerformance.ts', import.meta.url), 'utf8');
  assert.match(routes, /responseSlaPct: sql<number \| null>`[\s\S]*?end`/);
  assert.match(performance, /responseSlaPct: sql<number \| null>`case when count\(\*\) = 0 then null else 100\.0 \* count\(\*\) filter \(where \$\{tenantLeads\.firstRespondedAt\} is not null and \$\{tenantLeads\.firstRespondedAt\} <= \$\{tenantLeads\.receivedAt\} \+ interval '15 minutes'\) \/ count\(\*\) end`/);
  assert.match(routes, /decryptLeadContact/);
  assert.match(routes, /mayViewContact = \['partner_admin', 'sales', 'reservations'\]/);
  assert.match(routes, /partner\.lead_response_manually_attested/);
  assert.match(routes, /human_operator_recorded_after_manual_reply/);
  assert.match(routes, /lead\.checkOut !== bookingCheckOut/);
});


test('partner membership suspension is tenant-scoped, audited and protects the last admin', () => {
  assert.match(routes, /api\/platform\/partners\/:tenantId\/memberships\/:membershipId\/revoke/);
  assert.match(routes, /api\/partner\/memberships\/:id\/revoke/);
  assert.match(routes, /LAST_PARTNER_ADMIN/);
  assert.match(routes, /CANNOT_REMOVE_SELF/);
  assert.match(routes, /partner\.member_suspended/);
  assert.match(routes, /eq\(tenantMemberships\.tenantId, input\.tenantId\)/);
});


test('partner WhatsApp intake writes only tenant-scoped records and never returns shared WhatsApp intelligence', () => {
  const start = intake.indexOf("app.post('/api/whatsapp/msra-enquiries/ingest'");
  const end = intake.indexOf("app.post('/api/whatsapp/drafts/stage'", start);
  const handler = intake.slice(start, end);
  assert.ok(handler.includes('tx.insert(tenantLeads)'));
  assert.ok(handler.includes('tenantId: req.tenant!.id'));
  assert.ok(handler.includes('maskedPhone: item.maskedPhone'));
  assert.ok(handler.includes('maskedEmail: item.maskedEmail'));
  assert.ok(handler.includes('onConflictDoNothing'));
  assert.ok(!handler.includes('ingestMsraEnquiryTx'));
  assert.ok(!handler.includes('getWhatsAppIntelState'));
  assert.ok(!handler.includes('intel,'));
  assert.match(schema, /maskedPhone: text\('masked_phone'\)/);
  assert.match(schema, /maskedEmail: text\('masked_email'\)/);
});


test('partner lead contact hashes use keyed HMAC and never fall back to weak client-side hashes', () => {
  const identity = readFileSync(new URL('../src/server/tenantLeadIdentity.ts', import.meta.url), 'utf8');
  assert.match(identity, /createHmac\('sha256'/);
  assert.match(identity, /secret\.length < 32/);
  assert.match(intake, /CONTACT_HASH_SECRET/);
  assert.match(intake, /createTenantLeadIdentityHashes/);
  assert.match(intake, /isPhoneCountryConsistent\(item\.rawPhone, item\.country\)/);
  assert.match(intake, /encryptLeadContact/);
  assert.match(intake, /LEAD_CONTACT_ENCRYPTION_KEYRING/);
  assert.match(intake, /const qualified = hasContact && phoneCountryMatch && hasKnownCountry && hasCompleteDates/);
  const start = intake.indexOf("app.post('/api/whatsapp/msra-enquiries/ingest'");
  const end = intake.indexOf("app.post('/api/whatsapp/drafts/stage'", start);
  assert.doesNotMatch(intake.slice(start, end), /contactHash: item\.contactHash/);
});


test('suspended partner members can be re-invited while active or pending duplicates are rejected', () => {
  assert.match(routes, /createOrReinvitePartnerMembership/);
  assert.match(routes, /existing\.status !== 'suspended'/);
  assert.match(routes, /partner\.member_reinvited/);
  assert.match(routes, /userId: null/);
});


test('TimelinesAI inbound events are chat-scoped, idempotent and do not persist raw message payloads', () => {
  const webhook = readFileSync(new URL('../src/server/timelinesAiWebhook.ts', import.meta.url), 'utf8');
  assert.match(webhook, /api\/webhooks\/timelinesai\/:secret/);
  assert.match(webhook, /TIMELINESAI_WEBHOOK_SECRET/);
  assert.match(webhook, /TIMELINESAI_MSRA_CHAT_ID/);
  assert.match(webhook, /TIMELINESAI_MSRA_WHATSAPP_ACCOUNT_ID/);
  assert.match(webhook, /matchesConfiguredTimelinesAiSource/);
  assert.match(webhook, /isWithinTimelinesAiMessageLimit\(messageText\)/);
  assert.match(webhook, /Buffer.byteLength\(messageText, 'utf8'\)/);
  assert.match(webhook, /data\.from_me === true/);
  assert.match(webhook, /message:received:new/);
  assert.match(webhook, /providerEventId/);
  assert.match(webhook, /onConflictDoNothing/);
  assert.match(webhook, /values\(leadValues\)/);
  assert.match(webhook, /parsedList.length > 100/);
  assert.match(webhook, /createHmac\('sha256'/);
  assert.match(webhook, /sourceEventId: event\.id/);
  assert.match(webhook, /tenantProviderEvents/);
  assert.doesNotMatch(webhook, /rawMessage:\s*messageText/);
  assert.doesNotMatch(webhook, /messageText:\s*messageText/);
  assert.match(schema, /export const tenantProviderEvents = pgTable/);
  assert.match(schema, /sourceEventId: text\('source_event_id'\)/);
  assert.match(schema, /providerReceivedAt: timestamp\('provider_received_at'/);
});


test('subdomain release requires a current platform-owner-reviewed performance snapshot', () => {
  assert.match(routes, /api\/platform\/partners\/:tenantId\/performance-snapshots\/review/);
  assert.match(routes, /createVerifiedPartnerPerformanceSnapshot/);
  assert.match(routes, /verificationNote\.length < 20/);
  assert.match(routes, /PERFORMANCE_SNAPSHOT_REQUIRED/);
  assert.match(routes, /PERFORMANCE_SNAPSHOT_STALE/);
  assert.match(routes, /isPartnerPerformanceSnapshotCurrent\(snapshot, metrics\)/);
  const ui = readFileSync(new URL('../src/components/PartnerPlatformModule.tsx', import.meta.url), 'utf8');
  assert.match(ui, /Create owner-reviewed snapshot/);
});


test('Google Ads and Yandex Direct reporting endpoints are platform-owner-only and read-only', () => {
  assert.match(routes, /api\/platform\/ads\/google\/campaigns/);
  assert.match(routes, /api\/platform\/ads\/yandex\/campaigns/);
  assert.match(routes, /if \(!platformOwner\(req, res\)\) return;/);
  const providers = readFileSync(new URL('../src/server/adsProviderClients.ts', import.meta.url), 'utf8');
  assert.match(providers, /googleAds:searchStream/);
  assert.match(providers, /CAMPAIGN_PERFORMANCE_REPORT/);
  assert.doesNotMatch(providers, /googleAds:mutate|campaigns:mutate/);
});


test('partner self-registration identity is immutable and protected by a partial unique index', () => {
  assert.match(schema, /registeredByUid: text\('registered_by_uid'\)/);
  assert.match(schema, /tenants_registered_by_uid_uniq/);
  const migration = readFileSync(new URL('../drizzle/0018_partner_self_registration.sql', import.meta.url), 'utf8');
  assert.match(migration, /ADD COLUMN IF NOT EXISTS \"registered_by_uid\" text/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS \"tenants_registered_by_uid_uniq\"/);
  assert.match(migration, /WHERE \"registered_by_uid\" IS NOT NULL/);
  const journal = readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8');
  assert.match(journal, /0018_partner_self_registration/);
});


test('partner self-registration routes are registered before the default-deny API guard and do not use tenant access middleware', () => {
  assert.match(intake, /import \{ registerPartnerRegistrationRoutes \} from '\.\/src\/server\/partnerRegistrationRoutes\.ts'/);
  const registerIndex = intake.indexOf('registerPartnerRegistrationRoutes(app)');
  const guardIndex = intake.indexOf("app.use('/api', (req: AuthRequest");
  assert.ok(registerIndex >= 0 && guardIndex > registerIndex);
  const registrationRoutes = readFileSync(new URL('../src/server/partnerRegistrationRoutes.ts', import.meta.url), 'utf8');
  assert.match(registrationRoutes, /app\.post\('\/api\/partners\/register', auth/);
  assert.match(registrationRoutes, /app\.get\('\/api\/partners\/onboarding', auth/);
  assert.match(registrationRoutes, /app\.patch\('\/api\/partners\/onboarding', auth/);
  assert.doesNotMatch(registrationRoutes, /requireTenantAccess/);
  assert.match(registrationRoutes, /email_verified !== true/);
  assert.match(registrationRoutes, /isRegistrationHost\(String\(req\.headers\.host/);
});


test('partner registration persistence is atomic and pending profile updates require the exact first-admin membership', () => {
  const service = readFileSync(new URL('../src/server/partnerRegistration.ts', import.meta.url), 'utf8');
  assert.match(service, /await db\.transaction\(async \(tx\) => \{/);
  for (const table of ['tenants', 'tenantDomains', 'tenantMemberships', 'tenantContacts', 'tenantAuditLog']) {
    assert.match(service, new RegExp('tx\\.insert\\(' + table + '\\)'));
  }
  assert.match(service, /eq\(tenantMemberships\.tenantId, ownerTenant\.id\)/);
  assert.match(service, /eq\(tenantMemberships\.userId, identity\.userId\)/);
  assert.match(service, /eq\(tenantMemberships\.role, 'partner_admin'\)/);
  assert.match(service, /eq\(tenantMemberships\.status, 'active'\)/);
  assert.match(service, /eq\(tenants\.status, 'pending_setup'\)/);
  assert.match(service, /partner\.registration_profile_updated/);
});


test('platform partner portfolio includes pending self-registered tenants for human review', () => {
  const routeSource = readFileSync(new URL('../src/server/tenantDashboardRoutes.ts', import.meta.url), 'utf8');
  const dashboardStart = routeSource.indexOf("app.get('/api/platform/dashboard'");
  const dashboardEnd = routeSource.indexOf("app.get('/api/partner/dashboard'", dashboardStart);
  assert.ok(dashboardStart >= 0 && dashboardEnd > dashboardStart);
  const dashboardRoute = routeSource.slice(dashboardStart, dashboardEnd);
  assert.match(dashboardRoute, /status: tenants\.status/);
  assert.match(dashboardRoute, /where\(eq\(tenants\.tenantType, 'partner'\)\)/);
  assert.doesNotMatch(dashboardRoute, /eq\(tenants\.status, 'active'\)/);
  assert.match(readFileSync(new URL('../src/components/PartnerPlatformModule.tsx', import.meta.url), 'utf8'), /partner\.status/);
});

test('platform-hosted workspace selector resolves tenant server-side and the default legacy boundary denies partner context', () => {
  const repository = readFileSync(new URL('../src/db/tenantRepository.ts', import.meta.url), 'utf8');
  const middleware = readFileSync(new URL('../src/middleware/tenantAccess.ts', import.meta.url), 'utf8');
  const intake = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  assert.match(repository, /findTenantBySlug/);
  assert.match(middleware, /X-Atoll-Workspace-Slug/i);
  assert.match(middleware, /findTenantBySlug/);
  assert.match(middleware, /resolveTenantSlugAccess/);
  assert.match(intake, /req\.headers\['x-atoll-workspace-slug'\]/);
  assert.match(intake, /req\.tenant\?\.type !== 'platform'/);
  assert.match(intake, /requireTenantAccess/);
  assert.match(intake, /api\/whatsapp\/msra-enquiries\/ingest/);
});


test('platform-hosted partner selector is resolved from a verified platform host and active database membership', () => {
  const tenantAccess = readFileSync(new URL('../src/middleware/tenantAccess.ts', import.meta.url), 'utf8');
  const tenantRepository = readFileSync(new URL('../src/db/tenantRepository.ts', import.meta.url), 'utf8');
  assert.match(tenantRepository, /findTenantBySlug/);
  assert.match(tenantAccess, /x-atoll-workspace-slug/i);
  assert.match(tenantAccess, /findTenantBySlug/);
  assert.match(tenantAccess, /resolveTenantSlugAccess/);
  assert.match(tenantAccess, /isConfiguredPlatformHostname/);
  assert.match(tenantAccess, /domain\.tenantType !== 'platform'/);
});

test('platform-hosted partner sessions are denied by the legacy shared-workspace API guard', () => {
  assert.match(intake, /x-atoll-workspace-slug/i);
  assert.match(intake, /Legacy shared-workspace APIs are disabled for platform-hosted partner sessions/);
});

test('partner workspace browser route propagates the slug only as an authorization lookup hint', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const partnerUi = readFileSync(new URL('../src/components/PartnerPlatformModule.tsx', import.meta.url), 'utf8');
  const publicPage = readFileSync(new URL('../src/components/PublicLandingPage.tsx', import.meta.url), 'utf8');
  assert.match(app, /partnerWorkspaceSlug = getPartnerWorkspaceSlug\(window\.location\.pathname\)/);
  assert.match(app, /if \(partnerWorkspaceSlug\) workspaceHeaders\['X-Atoll-Workspace-Slug'\] = partnerWorkspaceSlug/);
  assert.match(partnerUi, /getPartnerWorkspaceSlug\(window\.location\.pathname\)/);
  assert.match(partnerUi, /'X-Atoll-Workspace-Slug': workspaceSlug/);
  assert.match(publicPage, /\/app\/partner\/reservationsandsales/);
});
