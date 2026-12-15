import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSafetyNumber,
  decryptMessageText,
  encryptMessageText,
  exportPublicKeyFromJwk,
  generateIdentityKeyPair,
  generateRecoveryKey,
  importPrivateKey,
  normalizeRecoveryKey,
  unwrapPrivateKeyWithSecret,
  wrapPrivateKeyWithSecret
} from '../src/lib/e2ee.js';

test('ECDH P-256 + HKDF + AES-GCM encrypt/decrypt roundtrip for both sender and recipient', async () => {
  const alice = await generateIdentityKeyPair();
  const bob = await generateIdentityKeyPair();
  const alicePriv = await importPrivateKey(alice.privateJwk);
  const bobPriv = await importPrivateKey(bob.privateJwk);

  const scopeId = '65f000000000000000000001';
  const aliceId = '65f0000000000000000000aa';
  const plaintext = 'Hey! Meet at the coffee shop at 6pm? ☕️ 你好';

  const envelope = await encryptMessageText({
    myPrivateKey: alicePriv,
    myPublicKey: alice.publicKey,
    peerPublicKey: bob.publicKey,
    scopeId,
    senderId: aliceId,
    plaintext
  });

  assert.equal(envelope.v, 1);
  assert.equal(envelope.alg, 'P256-HKDF-AES256GCM');
  assert.equal(envelope.senderPub, alice.publicKey);
  assert.equal(envelope.recipientPub, bob.publicKey);
  assert.notEqual(envelope.ct, plaintext);

  // Bob decrypts
  const bobDecoded = await decryptMessageText({
    myPrivateKey: bobPriv,
    myPublicKey: bob.publicKey,
    envelope,
    scopeId,
    senderId: aliceId
  });
  assert.equal(bobDecoded, plaintext);

  // Alice also decrypts her own sent message across devices
  const aliceDecoded = await decryptMessageText({
    myPrivateKey: alicePriv,
    myPublicKey: alice.publicKey,
    envelope,
    scopeId,
    senderId: aliceId
  });
  assert.equal(aliceDecoded, plaintext);

  // Tampering with AAD (wrong scopeId or wrong senderId) must fail authentication
  await assert.rejects(() => decryptMessageText({
    myPrivateKey: bobPriv,
    myPublicKey: bob.publicKey,
    envelope,
    scopeId: '65f000000000000000000099',
    senderId: aliceId
  }));
  await assert.rejects(() => decryptMessageText({
    myPrivateKey: bobPriv,
    myPublicKey: bob.publicKey,
    envelope,
    scopeId,
    senderId: '65f0000000000000000000bb'
  }));
});

test('Password and recovery key backup wrap/unwrap preserves identity and rejects wrong secret', async () => {
  const identity = await generateIdentityKeyPair();
  const recovery = generateRecoveryKey();
  assert.match(recovery, /^HKW-[A-Z0-9]{4}(-[A-Z0-9]{4}){4}$/);

  const passwordBlob = await wrapPrivateKeyWithSecret(identity.privateJwk, 'MyStrongPass123!');
  const recoveryBlob = await wrapPrivateKeyWithSecret(identity.privateJwk, normalizeRecoveryKey(recovery));

  const fromPass = await unwrapPrivateKeyWithSecret(passwordBlob, 'MyStrongPass123!');
  assert.equal(await exportPublicKeyFromJwk(fromPass), identity.publicKey);

  const fromRecovery = await unwrapPrivateKeyWithSecret(recoveryBlob, normalizeRecoveryKey(recovery.toLowerCase()));
  assert.equal(await exportPublicKeyFromJwk(fromRecovery), identity.publicKey);

  await assert.rejects(() => unwrapPrivateKeyWithSecret(passwordBlob, 'WrongPass123!'));
});

test('Safety number is symmetric regardless of party ordering', async () => {
  const alice = await generateIdentityKeyPair();
  const bob = await generateIdentityKeyPair();
  const numAB = await computeSafetyNumber(alice.publicKey, bob.publicKey);
  const numBA = await computeSafetyNumber(bob.publicKey, alice.publicKey);
  assert.equal(numAB, numBA);
  assert.match(numAB, /^[A-F0-9]{4}( [A-F0-9]{4}){5}$/);
});
