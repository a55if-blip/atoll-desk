import { createHmac } from 'node:crypto';
import { normalizeEmailForMatch, normalizePhoneForMatch } from '../utils/contactIdentity.ts';

export interface LeadIdentitySource {
  rawPhone: string;
  rawEmail: string;
  country: string;
  firstName: string;
  resortCode: string;
  checkIn: string;
  checkOut: string;
  villaType: string;
}

function keyedHash(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

/**
 * Stable lead identity keys. Raw contact data is used only in memory;
 * only HMAC digests are persisted. Weak, unkeyed hashes are never accepted.
 */
export function createTenantLeadIdentityHashes(source: LeadIdentitySource, secret: string) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('CONTACT_HASH_SECRET_REQUIRED');
  }
  const normalizedPhone = normalizePhoneForMatch(source.rawPhone);
  const phone = normalizedPhone ? normalizedPhone.replace(/\D/g, '') : '';
  const email = normalizeEmailForMatch(source.rawEmail) || '';
  const contactSeed = phone
    ? 'phone:' + source.country.trim().toLowerCase() + ':' + phone
    : email
      ? 'email:' + email
      : 'no-contact:' + source.firstName.trim().toLowerCase() + ':' + source.resortCode + ':' + source.checkIn + ':' + source.checkOut;
  const dedupeSeed = [
    'msra_enquiries', source.resortCode, source.firstName.trim().toLowerCase(),
    source.checkIn, source.checkOut, phone || email, source.villaType.trim().toLowerCase(),
  ].join('|');
  return {
    contactHash: keyedHash(secret, contactSeed),
    dedupeKey: keyedHash(secret, dedupeSeed),
  };
}