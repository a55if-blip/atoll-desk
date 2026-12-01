import * as openpgp from 'openpgp';
import {
  BufferJSON,
  initAuthCreds,
  proto,
  type AuthenticationState,
  type SignalDataSet,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { isDatabaseConfigured, pool, withTransientDbRetry } from '../lib/db.ts';

const SESSION_ROW_ID = 'primary';
const SESSION_FORMAT = 'atoll-whatsapp-openpgp-auth-state';
const SESSION_FORMAT_VERSION = 1;

export interface EncryptedWhatsAppSessionRecord {
  encryptedPayload: string;
  keyFingerprint: string;
  formatVersion: number;
}

export interface WhatsAppSessionRepository {
  load(): Promise<EncryptedWhatsAppSessionRecord | null>;
  save(record: EncryptedWhatsAppSessionRecord): Promise<void>;
  clear(): Promise<void>;
}

interface SessionKeyring {
  publicKey: openpgp.PublicKey;
  currentFingerprint: string;
  privateKeysByFingerprint: Map<string, openpgp.PrivateKey>;
}

interface PersistedAuthState {
  format: string;
  version: number;
  savedAt: string;
  creds: AuthenticationState['creds'];
  keys: Record<string, Record<string, unknown>>;
}

export interface CreateOpenPgpWhatsAppAuthStateOptions {
  repository?: WhatsAppSessionRepository;
  env?: NodeJS.ProcessEnv;
  onPersistenceError?: (error: unknown) => void;
}

function normalizeArmoredKey(value: string): string {
  return value.replace(/\\n/g, '\n').trim();
}

function parsePrivateKeyArmors(raw: string): string[] {
  const normalized = raw.trim();
  try {
    const parsed: unknown = JSON.parse(normalized);
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string' && item.trim())) {
      return parsed.map((item) => normalizeArmoredKey(item));
    }
  } catch {
    // A single armored private key is also accepted for the initial deployment.
  }
  if (!normalized) return [];
  return [normalizeArmoredKey(normalized)];
}

async function loadSessionKeyring(env: NodeJS.ProcessEnv): Promise<SessionKeyring> {
  const publicKeyArmored = normalizeArmoredKey(env.WHATSAPP_SESSION_PGP_PUBLIC_KEY || '');
  const privateKeyArmors = parsePrivateKeyArmors(env.WHATSAPP_SESSION_PGP_PRIVATE_KEYS || '');
  const passphrase = env.WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE || '';

  if (!publicKeyArmored || privateKeyArmors.length === 0 || !passphrase) {
    throw new Error(
      'WHATSAPP_OPENPGP_REQUIRED: configure the session public key, private keyring, and private-key passphrase.',
    );
  }

  const publicKey = await openpgp.readKey({ armoredKey: publicKeyArmored });
  const privateKeysByFingerprint = new Map<string, openpgp.PrivateKey>();

  for (const armoredKey of privateKeyArmors) {
    const encryptedPrivateKey = await openpgp.readPrivateKey({ armoredKey });
    const privateKey = await openpgp.decryptKey({ privateKey: encryptedPrivateKey, passphrase });
    privateKeysByFingerprint.set(privateKey.getFingerprint().toLowerCase(), privateKey);
  }

  const currentFingerprint = publicKey.getFingerprint().toLowerCase();
  if (!privateKeysByFingerprint.has(currentFingerprint)) {
    throw new Error(
      'WHATSAPP_OPENPGP_REQUIRED: the private keyring must contain the private key matching the active public key.',
    );
  }

  return { publicKey, currentFingerprint, privateKeysByFingerprint };
}

export function createPostgresWhatsAppSessionRepository(): WhatsAppSessionRepository {
  return {
    async load() {
      if (!isDatabaseConfigured()) {
        throw new Error('PostgreSQL is required for persistent WhatsApp session storage.');
      }
      const result = await withTransientDbRetry(
        () => pool.query<{
          encrypted_payload: string;
          key_fingerprint: string;
          format_version: number;
        }>(
          'SELECT encrypted_payload, key_fingerprint, format_version FROM whatsapp_session_store WHERE id = $1',
          [SESSION_ROW_ID],
        ),
        { label: 'WhatsApp encrypted session load' },
      );
      const row = result.rows[0];
      if (!row) return null;
      return {
        encryptedPayload: row.encrypted_payload,
        keyFingerprint: row.key_fingerprint,
        formatVersion: Number(row.format_version),
      };
    },

    async save(record) {
      if (!isDatabaseConfigured()) {
        throw new Error('PostgreSQL is required for persistent WhatsApp session storage.');
      }
      await withTransientDbRetry(
        () => pool.query(
          'INSERT INTO whatsapp_session_store ' +
          '(id, encrypted_payload, key_fingerprint, format_version, updated_at) ' +
          'VALUES ($1, $2, $3, $4, now()) ' +
          'ON CONFLICT (id) DO UPDATE SET ' +
          'encrypted_payload = EXCLUDED.encrypted_payload, ' +
          'key_fingerprint = EXCLUDED.key_fingerprint, ' +
          'format_version = EXCLUDED.format_version, ' +
          'updated_at = now()',
          [SESSION_ROW_ID, record.encryptedPayload, record.keyFingerprint, record.formatVersion],
        ),
        { label: 'WhatsApp encrypted session save' },
      );
    },

    async clear() {
      if (!isDatabaseConfigured()) {
        throw new Error('PostgreSQL is required to clear the WhatsApp session store.');
      }
      await withTransientDbRetry(
        () => pool.query('DELETE FROM whatsapp_session_store WHERE id = $1', [SESSION_ROW_ID]),
        { label: 'WhatsApp encrypted session clear' },
      );
    },
  };
}

export async function createOpenPgpWhatsAppAuthState(
  options: CreateOpenPgpWhatsAppAuthStateOptions = {},
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  const env = options.env || process.env;
  const repository = options.repository || createPostgresWhatsAppSessionRepository();
  const keyring = await loadSessionKeyring(env);

  const record = await repository.load();
  let creds = initAuthCreds();
  let keyData: Record<string, Record<string, unknown>> = {};

  if (record) {
    if (record.formatVersion !== SESSION_FORMAT_VERSION) {
      throw new Error('Unsupported encrypted WhatsApp session format version.');
    }
    const privateKey = keyring.privateKeysByFingerprint.get(record.keyFingerprint.toLowerCase());
    if (!privateKey) {
      throw new Error(
        'WHATSAPP_OPENPGP_KEY_ROTATION_REQUIRED: no configured private key can decrypt the stored WhatsApp session.',
      );
    }
    const message = await openpgp.readMessage({ armoredMessage: record.encryptedPayload });
    const decrypted = await openpgp.decrypt({
      message,
      decryptionKeys: privateKey,
      format: 'utf8',
    });
    if (typeof decrypted.data !== 'string') {
      throw new Error('OpenPGP WhatsApp session payload was not valid UTF-8 text.');
    }
    const parsed = JSON.parse(decrypted.data, BufferJSON.reviver) as PersistedAuthState;
    if (
      parsed.format !== SESSION_FORMAT ||
      parsed.version !== SESSION_FORMAT_VERSION ||
      !parsed.creds ||
      typeof parsed.creds !== 'object' ||
      !parsed.keys ||
      typeof parsed.keys !== 'object'
    ) {
      throw new Error('OpenPGP WhatsApp session payload failed format validation.');
    }
    creds = parsed.creds;
    keyData = parsed.keys;
  }

  let writeQueue: Promise<void> = Promise.resolve();

  const persist = (): Promise<void> => {
    const nextWrite = writeQueue.catch(() => undefined).then(async () => {
      const payload: PersistedAuthState = {
        format: SESSION_FORMAT,
        version: SESSION_FORMAT_VERSION,
        savedAt: new Date().toISOString(),
        creds,
        keys: keyData,
      };
      const message = await openpgp.createMessage({
        text: JSON.stringify(payload, BufferJSON.replacer),
      });
      const encrypted = await openpgp.encrypt({
        message,
        encryptionKeys: keyring.publicKey,
        format: 'armored',
      });
      await repository.save({
        encryptedPayload: encrypted,
        keyFingerprint: keyring.currentFingerprint,
        formatVersion: SESSION_FORMAT_VERSION,
      });
    });
    writeQueue = nextWrite;
    return nextWrite;
  };

  const persistOrNotify = async (): Promise<void> => {
    try {
      await persist();
    } catch (error) {
      options.onPersistenceError?.(error);
      throw error;
    }
  };

  const keys: AuthenticationState['keys'] = {
    async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
      const category = keyData[type] || {};
      const data: Record<string, SignalDataTypeMap[T]> = {};
      await Promise.all(ids.map(async (id) => {
        let value = category[id] as SignalDataTypeMap[T] | undefined;
        if (type === 'app-state-sync-key' && value) {
          value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>) as unknown as SignalDataTypeMap[T];
        }
        data[id] = (value ?? null) as SignalDataTypeMap[T];
      }));
      return data;
    },

    async set(data: SignalDataSet) {
      for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
        const values = data[category];
        if (!values) continue;
        const bucket = keyData[category] || (keyData[category] = {});
        for (const [id, value] of Object.entries(values)) {
          if (value) bucket[id] = value;
          else delete bucket[id];
        }
        if (Object.keys(bucket).length === 0) delete keyData[category];
      }
      await persistOrNotify();
    },
  };

  const state: AuthenticationState = { creds, keys };
  if (!record || record.keyFingerprint.toLowerCase() !== keyring.currentFingerprint) {
    await persistOrNotify();
  }

  return {
    state,
    saveCreds: persistOrNotify,
  };
}

export async function clearWhatsAppEncryptedSessionState(
  repository: WhatsAppSessionRepository = createPostgresWhatsAppSessionRepository(),
): Promise<void> {
  await repository.clear();
}
