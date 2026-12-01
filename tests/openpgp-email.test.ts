import test from 'node:test';
import assert from 'node:assert/strict';
import * as openpgp from 'openpgp';
import { decryptOpenPgpEmail, encryptOpenPgpEmail } from '../src/server/openPgpEmail.ts';

test('OpenPGP email encrypts to the recipient and verifies the sender signature', async () => {
  const sender = await openpgp.generateKey({
    type: 'curve25519', userIDs: [{ name: 'Atoll Desk', email: 'sender@example.test' }],
    passphrase: 'sender-passphrase-for-test',
  });
  const recipient = await openpgp.generateKey({
    type: 'curve25519', userIDs: [{ name: 'Guest', email: 'guest@example.test' }],
    passphrase: 'recipient-passphrase-for-test',
  });
  const encrypted = await encryptOpenPgpEmail({
    plaintext: 'Your Maldives quotation is attached.',
    recipientPublicKeyArmored: recipient.publicKey,
    expectedRecipientFingerprint: (await openpgp.readKey({ armoredKey: recipient.publicKey })).getFingerprint(),
    senderPrivateKeyArmored: sender.privateKey,
    senderPrivateKeyPassphrase: 'sender-passphrase-for-test',
  });
  assert.equal(encrypted.signed, true);
  assert.equal(encrypted.protocol, 'OpenPGP');
  assert.match(encrypted.contentType, /^multipart\/encrypted; protocol=\"application\/pgp-encrypted\"/);
  assert.match(encrypted.mimeBody, /Content-Type: application\/pgp-encrypted/);
  assert.match(encrypted.mimeBody, /Content-Type: application\/octet-stream/);

  const decrypted = await decryptOpenPgpEmail({
    armoredMessage: encrypted.armoredMessage,
    recipientPrivateKeyArmored: recipient.privateKey,
    recipientPrivateKeyPassphrase: 'recipient-passphrase-for-test',
    senderPublicKeyArmored: sender.publicKey,
    expectedSenderFingerprint: encrypted.senderFingerprint,
  });
  assert.equal(decrypted.plaintext, 'Your Maldives quotation is attached.');
  assert.equal(decrypted.signatureVerified, true);
});

test('OpenPGP email fails closed when recipient or sender key material is absent', async () => {
  await assert.rejects(() => encryptOpenPgpEmail({
    plaintext: 'Sensitive quotation',
    recipientPublicKeyArmored: '',
    senderPrivateKeyArmored: '',
    senderPrivateKeyPassphrase: '',
  }), /OPENPGP_EMAIL_KEYS_REQUIRED/);
  await assert.rejects(() => decryptOpenPgpEmail({
    armoredMessage: 'not encrypted',
    recipientPrivateKeyArmored: '',
    recipientPrivateKeyPassphrase: '',
    senderPublicKeyArmored: '',
  }), /OPENPGP_EMAIL_KEYS_REQUIRED/);
});

test('OpenPGP email rejects an untrusted recipient fingerprint', async () => {
  const sender = await openpgp.generateKey({
    type: 'curve25519', userIDs: [{ name: 'Atoll Desk', email: 'sender@example.test' }],
    passphrase: 'sender-passphrase-for-test',
  });
  const recipient = await openpgp.generateKey({
    type: 'curve25519', userIDs: [{ name: 'Guest', email: 'guest@example.test' }],
  });
  await assert.rejects(() => encryptOpenPgpEmail({
    plaintext: 'Sensitive quotation',
    recipientPublicKeyArmored: recipient.publicKey,
    expectedRecipientFingerprint: '0000000000000000000000000000000000000000',
    senderPrivateKeyArmored: sender.privateKey,
    senderPrivateKeyPassphrase: 'sender-passphrase-for-test',
  }), /RECIPIENT_KEY_FINGERPRINT_MISMATCH/);
});


test('OpenPGP email refuses keys without an explicitly trusted fingerprint', async () => {
  const sender = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Atoll Desk' }], passphrase: 'sender-passphrase-for-test' });
  const recipient = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Guest' }] });
  await assert.rejects(() => encryptOpenPgpEmail({
    plaintext: 'Sensitive quotation', recipientPublicKeyArmored: recipient.publicKey,
    senderPrivateKeyArmored: sender.privateKey, senderPrivateKeyPassphrase: 'sender-passphrase-for-test',
  }), /RECIPIENT_KEY_FINGERPRINT_REQUIRED/);
});
