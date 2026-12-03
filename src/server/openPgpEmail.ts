import crypto from 'node:crypto';
import * as openpgp from 'openpgp';

export interface OpenPgpEmailEncryptInput {
  plaintext: string;
  recipientPublicKeyArmored: string;
  expectedRecipientFingerprint?: string;
  senderPrivateKeyArmored: string;
  senderPrivateKeyPassphrase: string;
}

export interface OpenPgpEmailDecryptInput {
  armoredMessage: string;
  recipientPrivateKeyArmored: string;
  recipientPrivateKeyPassphrase: string;
  senderPublicKeyArmored: string;
  expectedSenderFingerprint?: string;
}

export interface OpenPgpEmailEnvelope {
  protocol: 'OpenPGP';
  contentType: string;
  mimeBody: string;
  armoredMessage: string;
  recipientFingerprint: string;
  senderFingerprint: string;
  signed: true;
}

function fingerprintMatches(actual: string, expected?: string): boolean {
  return !expected || actual.replace(/\s/g, '').toUpperCase() === expected.replace(/\s/g, '').toUpperCase();
}

/**
 * Encrypt and sign an email body. A recipient public key and sender signing
 * key are mandatory. This helper deliberately has no plaintext fallback.
 */
export async function encryptOpenPgpEmail(input: OpenPgpEmailEncryptInput): Promise<OpenPgpEmailEnvelope> {
  if (!input.plaintext.trim()) throw new Error('EMAIL_BODY_REQUIRED');
  if (!input.recipientPublicKeyArmored || !input.senderPrivateKeyArmored || !input.senderPrivateKeyPassphrase) {
    throw new Error('OPENPGP_EMAIL_KEYS_REQUIRED');
  }
  if (!input.expectedRecipientFingerprint) throw new Error('RECIPIENT_KEY_FINGERPRINT_REQUIRED');

  const recipientKey = await openpgp.readKey({ armoredKey: input.recipientPublicKeyArmored });
  const encryptedSenderKey = await openpgp.readPrivateKey({ armoredKey: input.senderPrivateKeyArmored });
  const senderKey = await openpgp.decryptKey({
    privateKey: encryptedSenderKey,
    passphrase: input.senderPrivateKeyPassphrase,
  });
  const recipientFingerprint = recipientKey.getFingerprint().toUpperCase();
  const senderFingerprint = senderKey.getFingerprint().toUpperCase();
  if (!fingerprintMatches(recipientFingerprint, input.expectedRecipientFingerprint)) {
    throw new Error('RECIPIENT_KEY_FINGERPRINT_MISMATCH');
  }

  const message = await openpgp.createMessage({ text: input.plaintext });
  const armoredMessage = await openpgp.encrypt({
    message,
    encryptionKeys: recipientKey,
    signingKeys: senderKey,
    format: 'armored',
  });
  const boundary = '----=_AtollDeskPGP_' + crypto.randomBytes(16).toString('hex');
  const mimeBody = [
    '--' + boundary,
    'Content-Type: application/pgp-encrypted',
    'Content-Description: PGP/MIME version identification',
    '',
    'Version: 1',
    '--' + boundary,
    'Content-Type: application/octet-stream; name="encrypted.asc"',
    'Content-Description: OpenPGP encrypted message',
    'Content-Disposition: inline; filename="encrypted.asc"',
    'Content-Transfer-Encoding: 7bit',
    '',
    armoredMessage,
    '--' + boundary + '--',
    '',
  ].join('\r\n');

  return {
    protocol: 'OpenPGP',
    contentType: 'multipart/encrypted; protocol="application/pgp-encrypted"; boundary="' + boundary + '"',
    mimeBody,
    armoredMessage,
    recipientFingerprint,
    senderFingerprint,
    signed: true,
  };
}

/**
 * Decrypt and verify an OpenPGP-signed email body. A valid sender signature is
 * mandatory; unverified or unsigned messages are rejected.
 */
export async function decryptOpenPgpEmail(input: OpenPgpEmailDecryptInput): Promise<{
  plaintext: string;
  senderFingerprint: string;
  recipientFingerprint: string;
  signatureVerified: true;
}> {
  if (!input.armoredMessage || !input.recipientPrivateKeyArmored ||
      !input.recipientPrivateKeyPassphrase || !input.senderPublicKeyArmored) {
    throw new Error('OPENPGP_EMAIL_KEYS_REQUIRED');
  }
  if (!input.expectedSenderFingerprint) throw new Error('SENDER_KEY_FINGERPRINT_REQUIRED');

  const encryptedMessage = await openpgp.readMessage({ armoredMessage: input.armoredMessage });
  const encryptedRecipientKey = await openpgp.readPrivateKey({ armoredKey: input.recipientPrivateKeyArmored });
  const recipientKey = await openpgp.decryptKey({
    privateKey: encryptedRecipientKey,
    passphrase: input.recipientPrivateKeyPassphrase,
  });
  const senderKey = await openpgp.readKey({ armoredKey: input.senderPublicKeyArmored });
  const senderFingerprint = senderKey.getFingerprint().toUpperCase();
  const recipientFingerprint = recipientKey.getFingerprint().toUpperCase();
  if (!fingerprintMatches(senderFingerprint, input.expectedSenderFingerprint)) {
    throw new Error('SENDER_KEY_FINGERPRINT_MISMATCH');
  }

  const decrypted = await openpgp.decrypt({
    message: encryptedMessage,
    decryptionKeys: recipientKey,
    verificationKeys: senderKey,
    format: 'utf8',
  });
  const signature = decrypted.signatures[0];
  if (!signature) throw new Error('OPENPGP_SIGNATURE_REQUIRED');
  await signature.verified;

  return {
    plaintext: decrypted.data,
    senderFingerprint,
    recipientFingerprint,
    signatureVerified: true,
  };
}
