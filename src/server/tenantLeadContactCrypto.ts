import crypto from 'node:crypto';

export type LeadContactKeyring = Record<string, Buffer>;
export interface EncryptedLeadContact {
  contactCiphertext: string;
  contactNonce: string;
  contactAuthTag: string;
  contactKeyId: string;
}

export function parseLeadContactKeyring(raw: string, activeKeyId: string): { keyring: LeadContactKeyring; activeKeyId: string } {
  if (!raw || !activeKeyId) throw new Error('LEAD_CONTACT_ENCRYPTION_KEYRING_REQUIRED');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error('LEAD_CONTACT_ENCRYPTION_KEYRING_INVALID'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('LEAD_CONTACT_ENCRYPTION_KEYRING_INVALID');
  const keyring: LeadContactKeyring = Object.create(null) as LeadContactKeyring;
  for (const [keyId, encoded] of Object.entries(parsed as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(keyId) || typeof encoded !== 'string') throw new Error('LEAD_CONTACT_ENCRYPTION_KEYRING_INVALID');
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('LEAD_CONTACT_ENCRYPTION_KEYRING_INVALID');
    keyring[keyId] = key;
  }
  if (!keyring[activeKeyId]) throw new Error('LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_MISSING');
  return { keyring, activeKeyId };
}

export function encryptLeadContact(
  contact: { phone: string; email: string },
  keyring: LeadContactKeyring,
  activeKeyId: string,
  aad: string,
): EncryptedLeadContact {
  const key = keyring[activeKeyId];
  if (!key || key.length !== 32) throw new Error('LEAD_CONTACT_ENCRYPTION_ACTIVE_KEY_MISSING');
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(contact), 'utf8'), cipher.final()]);
  return {
    contactCiphertext: ciphertext.toString('base64'),
    contactNonce: nonce.toString('base64'),
    contactAuthTag: cipher.getAuthTag().toString('base64'),
    contactKeyId: activeKeyId,
  };
}

export function decryptLeadContact(
  encrypted: EncryptedLeadContact,
  keyring: LeadContactKeyring,
  aad: string,
): { phone: string; email: string } {
  const key = keyring[encrypted.contactKeyId];
  if (!key || key.length !== 32) throw new Error('LEAD_CONTACT_DECRYPTION_KEY_MISSING');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(encrypted.contactNonce, 'base64'));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(encrypted.contactAuthTag, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encrypted.contactCiphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  const parsed = JSON.parse(plaintext) as Record<string, unknown>;
  if (typeof parsed.phone !== 'string' || typeof parsed.email !== 'string') throw new Error('LEAD_CONTACT_PAYLOAD_INVALID');
  return { phone: parsed.phone, email: parsed.email };
}
