/**
 * WhatsApp credentials and Signal keys are stored only as OpenPGP ciphertext
 * in the PostgreSQL whatsapp_session_store table. No environment flag can
 * bypass missing key material or missing persistent database configuration.
 */
import { isDatabaseConfigured } from '../lib/db.ts';

export function isWhatsAppOpenPgpSessionStoreConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    isDatabaseConfigured() &&
    env.WHATSAPP_SESSION_PGP_PUBLIC_KEY?.trim() &&
    env.WHATSAPP_SESSION_PGP_PRIVATE_KEYS?.trim() &&
    env.WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE?.trim(),
  );
}

export const WHATSAPP_OPENPGP_SESSION_STORE_READY =
  isWhatsAppOpenPgpSessionStoreConfigured();

export function assertWhatsAppOpenPgpSessionStoreReady(): void {
  if (!isWhatsAppOpenPgpSessionStoreConfigured()) {
    const error = new Error(
      'WHATSAPP_OPENPGP_REQUIRED: WhatsApp connection is disabled until PostgreSQL and the OpenPGP public key, private keyring, and private-key passphrase are configured. No plaintext fallback is permitted.',
    );
    error.name = 'WhatsAppEncryptionGateError';
    throw error;
  }
}
