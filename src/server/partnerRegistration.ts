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

  return {
    displayName,
    slug,
    hostname: `${slug}.${normalizedBaseDomain}`,
    whatsappE164,
  };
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
