import { randomUUID } from 'node:crypto';
import { normalizeRequestHostname } from './tenantPolicy.ts';

export interface PartnerRegistrationInput {
  displayName: string;
  slug: string;
  whatsappE164: string;
}

export interface PartnerRegistrationIdentity {
  uid: string;
  email: string;
  userId: number;
}

export interface ValidatedPartnerRegistration {
  displayName: string;
  slug: string;
  hostname: string;
  whatsappE164: string;
}

export interface PartnerRegistrationRows {
  tenant: {
    id: string;
    slug: string;
    displayName: string;
    tenantType: 'partner';
    status: 'pending_setup';
    registeredByUid: string;
    createdAt: Date;
    updatedAt: Date;
  };
  domain: {
    id: string;
    tenantId: string;
    hostname: string;
    domainType: 'partner_subdomain';
    isPrimary: true;
    verifiedAt: null;
  };
  membership: {
    id: string;
    tenantId: string;
    email: string;
    userId: number;
    role: 'partner_admin';
    status: 'active';
    createdAt: Date;
    updatedAt: Date;
  };
  contact: {
    id: string;
    tenantId: string;
    channel: 'whatsapp';
    identifier: string;
    isPrimary: true;
    verifiedAt: null;
  };
  audit: {
    id: string;
    tenantId: string;
    actorEmail: string;
    action: 'partner.self_registered';
    targetType: 'tenant';
    targetId: string;
    detailsJson: string;
    createdAt: Date;
  };
}

const RESERVED_PARTNER_SLUGS = new Set([
  'admin', 'api', 'app', 'auth', 'billing', 'cdn', 'docs', 'ftp', 'help', 'localhost',
  'mail', 'platform', 'root', 'status', 'support', 'www',
]);

function isIpAddress(hostname: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
}

export function validatePartnerRegistration(
  input: PartnerRegistrationInput,
  baseDomain: string,
): ValidatedPartnerRegistration {
  const displayName = typeof input?.displayName === 'string' ? input.displayName.trim() : '';
  const slug = typeof input?.slug === 'string' ? input.slug.trim() : '';
  const whatsappE164 = typeof input?.whatsappE164 === 'string' ? input.whatsappE164.trim() : '';

  if (displayName.length < 2 || displayName.length > 120) {
    throw new Error('INVALID_PARTNER_DISPLAY_NAME');
  }
  if (slug !== slug.toLowerCase() || !/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/.test(slug) || RESERVED_PARTNER_SLUGS.has(slug)) {
    throw new Error('INVALID_PARTNER_SLUG');
  }
  if (!/^\+[1-9]\d{7,14}$/.test(whatsappE164)) {
    throw new Error('INVALID_PARTNER_WHATSAPP');
  }

  const normalizedBaseDomain = normalizeRequestHostname(typeof baseDomain === 'string' ? baseDomain : '');
  if (!normalizedBaseDomain || normalizedBaseDomain !== baseDomain.trim().toLowerCase() ||
      !normalizedBaseDomain.includes('.') || isIpAddress(normalizedBaseDomain)) {
    throw new Error('INVALID_PARTNER_BASE_DOMAIN');
  }

  const hostname = `${slug}.${normalizedBaseDomain}`;
  if (hostname.length > 253 || !normalizeRequestHostname(hostname)) {
    throw new Error('INVALID_PARTNER_BASE_DOMAIN');
  }

  return { displayName, slug, hostname, whatsappE164 };
}

export function buildPartnerRegistrationRows(input: {
  registration: ValidatedPartnerRegistration;
  identity: PartnerRegistrationIdentity;
  now: Date;
  idFactory?: () => string;
}): PartnerRegistrationRows {
  const uid = typeof input.identity?.uid === 'string' ? input.identity.uid.trim() : '';
  const email = typeof input.identity?.email === 'string' ? input.identity.email.trim().toLowerCase() : '';
  const userId = input.identity?.userId;
  if (!uid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !Number.isInteger(userId) || userId <= 0) {
    throw new Error('INVALID_PARTNER_IDENTITY');
  }
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    throw new Error('INVALID_PARTNER_REGISTRATION_DATE');
  }

  const nextId = input.idFactory ?? randomUUID;
  const tenantId = `tenant-${nextId()}`;
  const createdAt = new Date(input.now.getTime());
  const updatedAt = new Date(input.now.getTime());

  return {
    tenant: {
      id: tenantId,
      slug: input.registration.slug,
      displayName: input.registration.displayName,
      tenantType: 'partner',
      status: 'pending_setup',
      registeredByUid: uid,
      createdAt,
      updatedAt,
    },
    domain: {
      id: nextId(),
      tenantId,
      hostname: input.registration.hostname,
      domainType: 'partner_subdomain',
      isPrimary: true,
      verifiedAt: null,
    },
    membership: {
      id: nextId(),
      tenantId,
      email,
      userId,
      role: 'partner_admin',
      status: 'active',
      createdAt: new Date(createdAt.getTime()),
      updatedAt: new Date(updatedAt.getTime()),
    },
    contact: {
      id: nextId(),
      tenantId,
      channel: 'whatsapp',
      identifier: input.registration.whatsappE164,
      isPrimary: true,
      verifiedAt: null,
    },
    audit: {
      id: nextId(),
      tenantId,
      actorEmail: email,
      action: 'partner.self_registered',
      targetType: 'tenant',
      targetId: tenantId,
      detailsJson: JSON.stringify({
        displayName: input.registration.displayName,
        slug: input.registration.slug,
        hostname: input.registration.hostname,
        contactChannel: 'whatsapp',
      }),
      createdAt: new Date(createdAt.getTime()),
    },
  };
}

export interface PartnerProfileUpdateInput {
  displayName?: string;
  whatsappE164?: string;
}

export function validatePartnerProfileUpdate(input: unknown): PartnerProfileUpdateInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('INVALID_PARTNER_PROFILE_UPDATE');
  }
  const body = input as Record<string, unknown>;
  const update: PartnerProfileUpdateInput = {};
  if (Object.hasOwn(body, 'displayName')) {
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    if (displayName.length < 2 || displayName.length > 120) throw new Error('INVALID_PARTNER_DISPLAY_NAME');
    update.displayName = displayName;
  }
  if (Object.hasOwn(body, 'whatsappE164')) {
    const whatsappE164 = typeof body.whatsappE164 === 'string' ? body.whatsappE164.trim() : '';
    if (!/^\+[1-9]\d{7,14}$/.test(whatsappE164)) throw new Error('INVALID_PARTNER_WHATSAPP');
    update.whatsappE164 = whatsappE164;
  }
  if (!Object.keys(update).length) throw new Error('INVALID_PARTNER_PROFILE_UPDATE');
  return update;
}

export async function createPartnerRegistration(input: {
  registration: ValidatedPartnerRegistration;
  identity: PartnerRegistrationIdentity;
}) {
  const existing = await getPartnerRegistration(input.identity);
  if (existing) return existing;

  const rows = buildPartnerRegistrationRows({ ...input, now: new Date() });
  const { db } = await import('../db/index.ts');
  const { tenants, tenantDomains, tenantMemberships, tenantContacts, tenantAuditLog } = await import('../db/schema.ts');
  try {
    await db.transaction(async (tx) => {
      await tx.insert(tenants).values(rows.tenant);
      await tx.insert(tenantDomains).values(rows.domain);
      await tx.insert(tenantMemberships).values(rows.membership);
      await tx.insert(tenantContacts).values(rows.contact);
      await tx.insert(tenantAuditLog).values(rows.audit);
    });
  } catch (error) {
    // Concurrent retries by the same verified identity may race the unique
    // registered_by_uid index. Return the committed registration to that
    // identity; do not disclose a slug/domain/contact conflict owned by others.
    const seen = new Set<object>();
    let current: unknown = error;
    let uniqueViolation = false;
    for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
      if (seen.has(current)) break;
      seen.add(current);
      const record = current as Record<string, unknown>;
      if (record.code === '23505') { uniqueViolation = true; break; }
      current = record.cause;
    }
    if (!uniqueViolation) throw error;
    const racedRegistration = await getPartnerRegistration(input.identity);
    if (racedRegistration) return racedRegistration;
    throw error;
  }

  return {
    tenant: { id: rows.tenant.id, slug: rows.tenant.slug, displayName: rows.tenant.displayName, status: rows.tenant.status },
    workspace: { hostname: rows.domain.hostname, verifiedAt: null },
    contact: { whatsappE164: rows.contact.identifier },
    nextSteps: [
      { id: 'domain', status: 'pending' },
      { id: 'commercial', status: 'pending' },
      { id: 'inventory', status: 'pending' },
      { id: 'team', status: 'available_after_activation' },
      { id: 'whatsapp', status: 'available_after_activation' },
      { id: 'advertising', status: 'available_after_activation' },
    ],
  };
}

export async function getPartnerRegistration(identity: PartnerRegistrationIdentity) {
  const { db } = await import('../db/index.ts');
  const { and, eq } = await import('drizzle-orm');
  const { tenants, tenantDomains, tenantContacts, tenantMemberships } = await import('../db/schema.ts');
  const [row] = await db.select({
    id: tenants.id,
    slug: tenants.slug,
    displayName: tenants.displayName,
    status: tenants.status,
    hostname: tenantDomains.hostname,
    verifiedAt: tenantDomains.verifiedAt,
    whatsappE164: tenantContacts.identifier,
  }).from(tenants)
    .innerJoin(tenantMemberships, and(
      eq(tenantMemberships.tenantId, tenants.id),
      eq(tenantMemberships.userId, identity.userId),
      eq(tenantMemberships.email, identity.email),
      eq(tenantMemberships.role, 'partner_admin'),
      eq(tenantMemberships.status, 'active'),
    ))
    .leftJoin(tenantDomains, and(eq(tenantDomains.tenantId, tenants.id), eq(tenantDomains.isPrimary, true)))
    .leftJoin(tenantContacts, and(eq(tenantContacts.tenantId, tenants.id), eq(tenantContacts.channel, 'whatsapp'), eq(tenantContacts.isPrimary, true)))
    .where(eq(tenants.registeredByUid, identity.uid))
    .limit(1);
  if (!row) return null;
  return {
    tenant: { id: row.id, slug: row.slug, displayName: row.displayName, status: row.status },
    workspace: { hostname: row.hostname, verifiedAt: row.verifiedAt },
    contact: { whatsappE164: row.whatsappE164 },
    nextSteps: [
      { id: 'domain', status: row.verifiedAt ? 'complete' : 'pending' },
      { id: 'commercial', status: 'pending' },
      { id: 'inventory', status: 'pending' },
      { id: 'team', status: 'available_after_activation' },
      { id: 'whatsapp', status: 'available_after_activation' },
      { id: 'advertising', status: 'available_after_activation' },
    ],
  };
}

export async function updatePartnerRegistration(
  identity: PartnerRegistrationIdentity,
  update: PartnerProfileUpdateInput,
) {
  const { db } = await import('../db/index.ts');
  const { and, eq } = await import('drizzle-orm');
  const { tenants, tenantContacts, tenantMemberships, tenantAuditLog } = await import('../db/schema.ts');
  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [ownerTenant] = await tx.select({ id: tenants.id }).from(tenants).where(and(
      eq(tenants.registeredByUid, identity.uid),
      eq(tenants.status, 'pending_setup'),
    )).limit(1);
    if (!ownerTenant) return false;
    const [membership] = await tx.select({ id: tenantMemberships.id }).from(tenantMemberships).where(and(
      eq(tenantMemberships.tenantId, ownerTenant.id),
      eq(tenantMemberships.email, identity.email),
      eq(tenantMemberships.userId, identity.userId),
      eq(tenantMemberships.role, 'partner_admin'),
      eq(tenantMemberships.status, 'active'),
    )).limit(1);
    if (!membership) return false;
    const tenantChanges = update.displayName ? { displayName: update.displayName, updatedAt: now } : { updatedAt: now };
    const [tenant] = await tx.update(tenants).set(tenantChanges).where(and(
      eq(tenants.id, ownerTenant.id),
      eq(tenants.registeredByUid, identity.uid),
      eq(tenants.status, 'pending_setup'),
    )).returning({ id: tenants.id });
    if (!tenant) return false;

    if (update.whatsappE164) {
      const [contact] = await tx.update(tenantContacts).set({
        identifier: update.whatsappE164,
        verifiedAt: null,
      }).where(and(
        eq(tenantContacts.tenantId, tenant.id),
        eq(tenantContacts.channel, 'whatsapp'),
        eq(tenantContacts.isPrimary, true),
      )).returning({ id: tenantContacts.id });
      if (!contact) {
        await tx.insert(tenantContacts).values({
          id: randomUUID(), tenantId: tenant.id, channel: 'whatsapp', identifier: update.whatsappE164,
          isPrimary: true, verifiedAt: null,
        });
      }
    }

    await tx.insert(tenantAuditLog).values({
      id: randomUUID(), tenantId: tenant.id, actorEmail: identity.email.toLowerCase(),
      action: 'partner.registration_profile_updated', targetType: 'tenant', targetId: tenant.id,
      detailsJson: JSON.stringify({ changedFields: Object.keys(update).sort() }),
    });
    return true;
  });
  return updated ? getPartnerRegistration(identity) : null;
}
