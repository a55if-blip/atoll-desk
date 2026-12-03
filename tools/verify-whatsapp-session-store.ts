import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as openpgp from 'openpgp';
import { pool } from '../src/lib/db.ts';
import {
  clearWhatsAppEncryptedSessionState,
  createOpenPgpWhatsAppAuthState,
} from '../src/server/whatsappEncryptedAuthState.ts';

const databaseName = process.env.SQL_DB_NAME || '';
if (
  process.env.ATOLL_ALLOW_WHATSAPP_SESSION_STORE_TEST !== 'true' ||
  !/(ci|test)/i.test(databaseName) ||
  process.env.NODE_ENV === 'production'
) {
  throw new Error(
    'Refusing to run the destructive WhatsApp session-store verification outside an explicitly marked CI/test database.',
  );
}

const passphrase = 'ci-whatsapp-session-' + randomUUID();
const marker = 'ATOLL_WHATSAPP_SESSION_CIPHERTEXT_TEST_' + randomUUID();

async function generateTestKey(userName: string) {
  return openpgp.generateKey({
    type: 'curve25519',
    userIDs: [{ name: userName }],
    passphrase,
    format: 'armored',
  });
}

try {
  const firstKey = await generateTestKey('Atoll Desk CI WhatsApp session key one');
  process.env.WHATSAPP_SESSION_PGP_PUBLIC_KEY = firstKey.publicKey;
  process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEYS = JSON.stringify([firstKey.privateKey]);
  process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE = passphrase;

  const initial = await createOpenPgpWhatsAppAuthState();
  initial.state.creds.advSecretKey = marker;
  await initial.state.keys.set({
    'pre-key': {
      'ci-session-key': {
        public: Buffer.from('ci-public-key-bytes'),
        private: Buffer.from('ci-private-key-bytes'),
      },
    },
  });
  await initial.saveCreds();

  const stored = (await pool.query(
    "SELECT encrypted_payload, key_fingerprint FROM whatsapp_session_store WHERE id = 'primary'",
  )).rows[0];
  assert.ok(stored?.encrypted_payload.includes('BEGIN PGP MESSAGE'));
  assert.equal(stored.encrypted_payload.includes(marker), false);
  assert.equal(stored.encrypted_payload.includes('ci-private-key-bytes'), false);

  const restored = await createOpenPgpWhatsAppAuthState();
  assert.equal(restored.state.creds.advSecretKey, marker);
  const restoredKeys = await restored.state.keys.get('pre-key', ['ci-session-key']);
  assert.deepEqual(
    Buffer.from(restoredKeys['ci-session-key'].private),
    Buffer.from('ci-private-key-bytes'),
  );

  const secondKey = await generateTestKey('Atoll Desk CI WhatsApp session key two');
  process.env.WHATSAPP_SESSION_PGP_PUBLIC_KEY = secondKey.publicKey;
  process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEYS = JSON.stringify([
    secondKey.privateKey,
    firstKey.privateKey,
  ]);
  const rotated = await createOpenPgpWhatsAppAuthState();
  assert.equal(rotated.state.creds.advSecretKey, marker);
  const activePublicKey = await openpgp.readKey({ armoredKey: secondKey.publicKey });
  const rotatedRow = (await pool.query(
    "SELECT key_fingerprint FROM whatsapp_session_store WHERE id = 'primary'",
  )).rows[0];
  assert.equal(rotatedRow.key_fingerprint, activePublicKey.getFingerprint().toLowerCase());

  process.env.WHATSAPP_SESSION_PGP_PRIVATE_KEYS = JSON.stringify([secondKey.privateKey]);
  const currentKeyOnly = await createOpenPgpWhatsAppAuthState();
  assert.equal(currentKeyOnly.state.creds.advSecretKey, marker);

  console.log('OpenPGP WhatsApp session store PostgreSQL integration passed.');
} finally {
  try {
    await clearWhatsAppEncryptedSessionState();
  } finally {
    await pool.end();
  }
}
