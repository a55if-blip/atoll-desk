import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertWhatsAppOpenPgpSessionStoreReady,
  isWhatsAppOpenPgpSessionStoreConfigured,
  WHATSAPP_OPENPGP_SESSION_STORE_READY,
} from '../src/server/whatsappSecurityPolicy.ts';

test('WhatsApp OpenPGP session store remains fail-closed', () => {
  assert.equal(WHATSAPP_OPENPGP_SESSION_STORE_READY, false);
  assert.throws(
    () => assertWhatsAppOpenPgpSessionStoreReady(),
    /WHATSAPP_OPENPGP_REQUIRED.*No plaintext fallback is permitted/,
  );
});

test('live WhatsApp connection checks the OpenPGP gate before session work', async () => {
  const fs = await import('node:fs/promises');
  const source = await fs.readFile(new URL('../src/server/whatsappWebManager.ts', import.meta.url), 'utf8');
  const start = source.indexOf('async startSession(');
  const socket = source.indexOf('private async openSocketInternal()');
  assert.ok(start >= 0 && socket > start);
  const startBody = source.slice(start, socket);
  const socketBody = source.slice(socket, source.indexOf('const sock = makeWASocket', socket));
  assert.ok(startBody.indexOf('assertWhatsAppOpenPgpSessionStoreReady();') < startBody.indexOf('if (this.reconnectTimer)'));
  assert.ok(socketBody.includes('assertWhatsAppOpenPgpSessionStoreReady();'));
  assert.ok(socketBody.includes('createOpenPgpWhatsAppAuthState'));
  assert.equal(source.includes('useMultiFileAuthState'), false);
  assert.equal(source.includes('SESSION_DIR'), false);
});

test('OpenPGP WhatsApp gate requires PostgreSQL and all session key material', () => {
  const keys = [
    'SQL_HOST',
    'DATABASE_URL',
    'WHATSAPP_SESSION_PGP_PUBLIC_KEY',
    'WHATSAPP_SESSION_PGP_PRIVATE_KEYS',
    'WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE',
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    delete process.env.DATABASE_URL;
    process.env.SQL_HOST = '127.0.0.1';
    process.env.WHATSAPP_SESSION_PGP_PUBLIC_KEY = 'public-key-placeholder';
    process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEYS = 'private-keyring-placeholder';
    process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE = 'passphrase-placeholder';
    assert.equal(isWhatsAppOpenPgpSessionStoreConfigured(), true);
    assert.doesNotThrow(() => assertWhatsAppOpenPgpSessionStoreReady());

    delete process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE;
    assert.equal(isWhatsAppOpenPgpSessionStoreConfigured(), false);
    assert.throws(() => assertWhatsAppOpenPgpSessionStoreReady(), /WHATSAPP_OPENPGP_REQUIRED/);

    delete process.env.SQL_HOST;
    assert.equal(isWhatsAppOpenPgpSessionStoreConfigured(), false);
  } finally {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
