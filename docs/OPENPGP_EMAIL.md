# OpenPGP email encryption — implementation and remaining work

## Local crypto implementation
`src/server/openPgpEmail.ts` now provides:
- PGP/MIME multipart encryption of an email body to a recipient public key.
- Sender signing using an encrypted private key unlocked only in memory with its passphrase.
- Recipient fingerprint pinning before encryption.
- Sender fingerprint pinning and signature verification during decryption.
- Fail-closed behavior when key material or trusted fingerprints are missing.
- No plaintext fallback path.

Tests cover encryption/decryption round-trip, signature verification, missing-key rejection, wrong recipient fingerprint rejection and mandatory fingerprint pinning.

## Not yet connected
- Gmail API ingestion/thread correlation is not wired into the Atoll Desk runtime.
- There is no verified recipient public-key registry or fingerprint approval workflow.
- There is no secure production key/passphrase provisioning or recovery procedure.
- The PGP/MIME helper is not yet connected to Gmail RFC822 message creation/delivery.
- Inbound Gmail MIME parsing and attachment decryption are not yet connected.

## Activation rules
1. Verify recipient public-key fingerprint out-of-band before adding it to a trusted key registry.
2. Provision sender private key, passphrase and public key through the secret manager.
3. Add explicit key revocation/rotation and recovery procedures.
4. Connect Gmail API only after OAuth and scopes are approved.
5. Send only PGP/MIME encrypted messages; if recipient key, fingerprint trust, signing key or encryption fails, do not send.
6. Verify round-trip with a controlled test mailbox before production.
