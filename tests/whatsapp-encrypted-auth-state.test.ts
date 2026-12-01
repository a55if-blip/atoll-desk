import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as openpgp from 'openpgp';
import type { WhatsAppSessionRepository, EncryptedWhatsAppSessionRecord } from '../src/server/whatsappEncryptedAuthState.ts';
import { createOpenPgpWhatsAppAuthState } from '../src/server/whatsappEncryptedAuthState.ts';

class MemorySessionRepository implements WhatsAppSessionRepository {
  record: EncryptedWhatsAppSessionRecord | null = null;

  async load() {
    return this.record ? { ...this.record } : null;
  }

  async save(record: EncryptedWhatsAppSessionRecord) {
    this.record = { ...record };
  }

  async clear() {
    this.record = null;
  }
}

const passphrase = 'unit-test-session-key-passphrase';
const keyOne = await openpgp.generateKey({
  type: 'curve25519',
  userIDs: [{ name: 'Atoll Desk WhatsApp test key one' }],
  passphrase,
  format: 'armored',
});
const keyTwo = await openpgp.generateKey({
  type: 'curve25519',
  userIDs: [{ name: 'Atoll Desk WhatsApp test key two' }],
  passphrase,
  format: 'armored',
});

function envFor(publicKey: string, privateKeys: string[]): NodeJS.ProcessEnv {
  return {
    WHATSAPP_SESSION_PGP_PUBLIC_KEY: publicKey,
    WHATSAPP_SESSION_PGP_PRIVATE_KEYS: JSON.stringify(privateKeys),
    WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE: passphrase,
  };
}

test('Baileys auth credentials and Signal keys round-trip only as OpenPGP ciphertext', async () => {
  const repository = new MemorySessionRepository();
  const { state, saveCreds } = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyOne.publicKey, [keyOne.privateKey]),
  });

  state.creds.advSecretKey = 'SENSITIVE_WHATSAPP_SESSION_MARKER';
  await state.keys.set({
    'pre-key': {
      '42': {
        public: Buffer.from('public-key-bytes'),
        private: Buffer.from('private-key-bytes'),
      },
    },
  });
  await saveCreds();

  assert.ok(repository.record);
  assert.match(repository.record.encryptedPayload, /BEGIN PGP MESSAGE/);
  assert.equal(repository.record.encryptedPayload.includes('SENSITIVE_WHATSAPP_SESSION_MARKER'), false);
  assert.equal(repository.record.encryptedPayload.includes('private-key-bytes'), false);

  const restored = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyOne.publicKey, [keyOne.privateKey]),
  });
  assert.equal(restored.state.creds.advSecretKey, 'SENSITIVE_WHATSAPP_SESSION_MARKER');

  const keys = await restored.state.keys.get('pre-key', ['42', 'missing']);
  assert.deepEqual(Buffer.from(keys['42'].private), Buffer.from('private-key-bytes'));
  assert.equal(keys.missing, null);
});

test('OpenPGP session store rejects tampered ciphertext and unsupported formats', async () => {
  const repository = new MemorySessionRepository();
  const created = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyOne.publicKey, [keyOne.privateKey]),
  });
  await created.saveCreds();
  assert.ok(repository.record);

  const original = repository.record.encryptedPayload;
  repository.record.encryptedPayload = original.replace('A', 'B');
  await assert.rejects(
    () => createOpenPgpWhatsAppAuthState({
      repository,
      env: envFor(keyOne.publicKey, [keyOne.privateKey]),
    }),
  );

  repository.record = {
    encryptedPayload: original,
    keyFingerprint: repository.record.keyFingerprint,
    formatVersion: 99,
  };
  await assert.rejects(
    () => createOpenPgpWhatsAppAuthState({
      repository,
      env: envFor(keyOne.publicKey, [keyOne.privateKey]),
    }),
    /format version/,
  );
});

test('OpenPGP session key rotation decrypts with the previous key and re-encrypts with the active key', async () => {
  const repository = new MemorySessionRepository();
  const initial = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyOne.publicKey, [keyOne.privateKey]),
  });
  initial.state.creds.advSecretKey = 'ROTATION_MARKER';
  await initial.saveCreds();

  const rotated = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyTwo.publicKey, [keyTwo.privateKey, keyOne.privateKey]),
  });
  assert.equal(rotated.state.creds.advSecretKey, 'ROTATION_MARKER');

  const activePublicKey = await openpgp.readKey({ armoredKey: keyTwo.publicKey });
  assert.equal(repository.record?.keyFingerprint, activePublicKey.getFingerprint().toLowerCase());

  const restoredWithCurrentKeyOnly = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyTwo.publicKey, [keyTwo.privateKey]),
  });
  assert.equal(restoredWithCurrentKeyOnly.state.creds.advSecretKey, 'ROTATION_MARKER');
});

test('OpenPGP session store fails closed when the old decryption key is missing', async () => {
  const repository = new MemorySessionRepository();
  const initial = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyOne.publicKey, [keyOne.privateKey]),
  });
  await initial.saveCreds();

  await assert.rejects(
    () => createOpenPgpWhatsAppAuthState({
      repository,
      env: envFor(keyTwo.publicKey, [keyTwo.privateKey]),
    }),
    /WHATSAPP_OPENPGP_KEY_ROTATION_REQUIRED/,
  );
});

test('encrypted session repository clear removes the only persisted session record', async () => {
  const repository = new MemorySessionRepository();
  const created = await createOpenPgpWhatsAppAuthState({
    repository,
    env: envFor(keyOne.publicKey, [keyOne.privateKey]),
  });
  await created.saveCreds();
  assert.ok(repository.record);
  await repository.clear();
  assert.equal(await repository.load(), null);
});

test('WhatsApp session migration stores ciphertext and is registered after the catalogue migrations', () => {
  const migration = readFileSync('drizzle/0004_whatsapp_openpgp_session_store.sql', 'utf8');
  const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8'));
  assert.match(migration, /encrypted_payload text NOT NULL/);
  assert.match(migration, /key_fingerprint text NOT NULL/);
  assert.match(migration, /format_version smallint NOT NULL/);
  assert.doesNotMatch(migration, /creds_json|signal_keys_json|auth_state jsonb/i);
  assert.ok(journal.entries.some((entry: { tag: string }) => entry.tag === '0004_whatsapp_openpgp_session_store'));
});

test('OpenPGP auth state refuses to initialize without the complete key configuration', async () => {
  await assert.rejects(
    () => createOpenPgpWhatsAppAuthState({
      repository: new MemorySessionRepository(),
      env: {},
    }),
    /WHATSAPP_OPENPGP_REQUIRED/,
  );
});

test('session persistence errors invoke the fail-closed callback and reject the save', async () => {
  const repository = new MemorySessionRepository();
  repository.save = async () => {
    throw new Error('simulated PostgreSQL outage');
  };
  let persistenceFailureObserved = false;

  await assert.rejects(
    () => createOpenPgpWhatsAppAuthState({
      repository,
      env: envFor(keyOne.publicKey, [keyOne.privateKey]),
      onPersistenceError: () => {
        persistenceFailureObserved = true;
      },
    }),
    /simulated PostgreSQL outage/,
  );
  assert.equal(persistenceFailureObserved, true);
});
