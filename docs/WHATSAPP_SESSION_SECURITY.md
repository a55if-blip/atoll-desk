# WhatsApp Web encrypted session storage

## Security design

Baileys authentication credentials and Signal keys are stored in a single
OpenPGP-encrypted payload in PostgreSQL table whatsapp_session_store. The table
contains only ciphertext, the recipient key fingerprint, a format version, and
timestamps. The application does not use Baileys useMultiFileAuthState or write
WhatsApp credentials to local files.

The connection gate remains closed unless all of the following are true:

- PostgreSQL is configured.
- WHATSAPP_SESSION_PGP_PUBLIC_KEY contains the active armored public key.
- WHATSAPP_SESSION_PGP_PRIVATE_KEYS contains a JSON array of armored private
  keys. The active private key must be first; previous private keys may follow
  for rotation/recovery.
- WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE contains the private-key
  passphrase.

The application encrypts every initial state, credential update, and Signal
key update before saving. If encrypted persistence fails, the socket is closed
and automatic reconnect is suppressed. There is no plaintext fallback.

## Provisioning a key pair

Generate a strong passphrase and keep it in Secret Manager. Generate a Curve25519
OpenPGP key pair using the openpgp package already installed with the server.
The private key must be passphrase-protected. Keep the armored public key as a
non-secret runtime value; store the private-key JSON array and passphrase as
Secret Manager secrets. Never commit either private key or passphrase.

Example generation from a secure local terminal:

1. Set WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE in the local shell to a
   securely generated passphrase.
2. Run a local Node/Bun script using openpgp.generateKey with type curve25519,
   user ID Atoll Desk WhatsApp Session, that passphrase, and armored output.
3. Store the publicKey output as WHATSAPP_SESSION_PGP_PUBLIC_KEY.
4. Store JSON.stringify([privateKey]) as WHATSAPP_SESSION_PGP_PRIVATE_KEYS.
5. Store the passphrase in WHATSAPP_SESSION_PGP_PRIVATE_KEY_PASSPHRASE.
6. Apply migration drizzle/0004_whatsapp_openpgp_session_store.sql before
   enabling the connection gate.

Do not paste private key material into chat, source control, build arguments, or
application logs.

## Key rotation and recovery

The encrypted database row records the public-key fingerprint used to encrypt
it. To rotate:

1. Generate a new passphrase-protected key pair.
2. Set the new public key as the active public key.
3. Set the private keyring to a JSON array containing the new private key first
   and the previous private key(s) after it. All retained keys must use the
   configured passphrase.
4. Deploy the new secret versions. On session load, the application decrypts
   with the previous fingerprint and immediately re-encrypts with the active
   public key.
5. Verify the stored fingerprint has changed to the new fingerprint before
   removing any previous private key from Secret Manager.

Back up the encrypted PostgreSQL row and the Secret Manager private-keyring
versions together. A database backup without the matching private keyring is
not recoverable. A private keyring without its passphrase is also not
recoverable. Restore both in a controlled recovery exercise.

## Runtime constraints

The WhatsApp Web manager is a single in-process socket. Its production runtime
must be limited to one application instance to prevent duplicate WhatsApp
sessions. A scale-to-zero runtime may disconnect the socket; a continuously
connected WhatsApp integration needs an always-on instance and therefore
incurs hosting cost.

The store is implemented and covered by tests for encrypted round-trip,
tamper rejection, key rotation, missing-old-key failure, and clear/logout.
Production pairing remains disabled until the PostgreSQL migration and all
three key settings are provisioned in the runtime.
