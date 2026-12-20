/* global URL, atob, TextEncoder, TextDecoder, Response, queueMicrotask */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {
  computeSafetyNumber,
  decryptMediaBytes,
  decryptMessageText,
  encryptMediaBytes,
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

test('Media AES-256-GCM encryption roundtrips photo/voice bytes, rejects tampering, and sanitizes unsafe MIME types', async () => {
  const sampleJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const { ciphertext, descriptor } = await encryptMediaBytes(sampleJpeg, 'image/jpeg');

  assert.equal(descriptor.v, 1);
  assert.equal(descriptor.mime, 'image/jpeg');
  assert.notDeepEqual(ciphertext.slice(0, 4), sampleJpeg.slice(0, 4));

  const decoded = await decryptMediaBytes(ciphertext, descriptor);
  assert.equal(decoded.mime, 'image/jpeg');
  assert.deepEqual(decoded.bytes, sampleJpeg);

  // Tampering with ciphertext must fail GCM verification
  const tampered = new Uint8Array(ciphertext);
  tampered[0] ^= 0xff;
  await assert.rejects(() => decryptMediaBytes(tampered, descriptor));

  // Unsafe MIME (like SVG/HTML) must be downgraded to application/octet-stream
  const unsafe = await encryptMediaBytes(sampleJpeg, 'image/svg+xml');
  assert.equal(unsafe.descriptor.mime, 'application/octet-stream');
  const unsafeDec = await decryptMediaBytes(unsafe.ciphertext, { ...unsafe.descriptor, mime: 'text/html' });
  assert.equal(unsafeDec.mime, 'application/octet-stream');
});

test('Service Worker public/sw.js decrypts E2EE lock-screen push payloads on-device using IndexedDB identity', async () => {
  const alice = await generateIdentityKeyPair();
  const bob = await generateIdentityKeyPair();
  const alicePriv = await importPrivateKey(alice.privateJwk);

  const scopeId = '65f000000000000000000011';
  const aliceId = '65f0000000000000000000aa';
  const bobId = '65f0000000000000000000bb';
  const plaintext = 'Coffee at 7? ☕️';

  const envelope = await encryptMessageText({
    myPrivateKey: alicePriv,
    myPublicKey: alice.publicKey,
    peerPublicKey: bob.publicKey,
    scopeId,
    senderId: aliceId,
    plaintext
  });

  const swSource = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const idbStore = new Map([[bobId, { userId: bobId, publicKey: bob.publicKey, privateJwk: bob.privateJwk }]]);
  const listeners = new Map();
  const shown = [];

  const mockIndexedDb = {
    open() {
      const req = {};
      queueMicrotask(() => {
        req.result = {
          objectStoreNames: { contains: (name) => name === 'identities' },
          close() {},
          transaction() {
            return {
              objectStore() {
                return {
                  get(key) {
                    const g = {};
                    queueMicrotask(() => {
                      g.result = idbStore.get(String(key)) || null;
                      g.onsuccess?.();
                    });
                    return g;
                  }
                };
              }
            };
          }
        };
        req.onsuccess?.();
      });
      return req;
    }
  };

  const sandbox = {
    URL,
    atob,
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    indexedDB: mockIndexedDb,
    caches: { open: async () => ({ match: async () => null, put: async () => {} }) },
    Response,
    fetch: async () => ({ ok: true }),
    self: {
      location: { origin: 'https://hakoware.xyz' },
      navigator: {},
      clients: { claim: async () => {}, matchAll: async () => [] },
      skipWaiting() {},
      registration: {
        showNotification: async (title, options) => {
          shown.push({ title, body: options?.body, url: options?.data?.url });
        }
      },
      addEventListener(name, fn) {
        listeners.set(name, fn);
      }
    }
  };

  vm.runInNewContext(swSource, sandbox);
  const pushHandler = listeners.get('push');
  assert.equal(typeof pushHandler, 'function');

  // 1. Unlocked device (Bob's key in IndexedDB) decrypts the real message on lock screen
  let waitPromise = null;
  pushHandler({
    data: {
      json: () => ({
        title: 'Alice',
        body: 'Sent a message',
        url: '/circle/abc',
        tag: 'duo-1',
        e2ee: { envelope, scopeId, senderId: aliceId, userId: bobId, kind: 'TEXT' }
      })
    },
    waitUntil(p) { waitPromise = p; }
  });
  await waitPromise;
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'Alice');
  assert.equal(shown[0].body, plaintext);

  // 2. Locked device (key missing) falls back gracefully without throwing
  idbStore.clear();
  waitPromise = null;
  pushHandler({
    data: {
      json: () => ({
        title: 'Alice',
        body: 'Sent a message',
        url: '/circle/abc',
        tag: 'duo-2',
        e2ee: { envelope, scopeId, senderId: aliceId, userId: bobId, kind: 'TEXT' }
      })
    },
    waitUntil(p) { waitPromise = p; }
  });
  await waitPromise;
  assert.equal(shown.length, 2);
  assert.equal(shown[1].body, 'Sent a message');
});

test('initE2eeWithPassword shares pendingInit lock with restoreE2eeSession to prevent false locked flash', () => {
  const serviceCode = fs.readFileSync(new URL('../src/services/e2eeService.js', import.meta.url), 'utf8');
  const initStart = serviceCode.indexOf('export const initE2eeWithPassword');
  const restoreStart = serviceCode.indexOf('export const restoreE2eeSession');
  assert.ok(initStart > 0 && restoreStart > initStart, 'e2eeService exports both init and restore');
  const initBody = serviceCode.slice(initStart, restoreStart);
  assert.ok(initBody.includes('pendingInit.set(uid, task)'), 'initE2eeWithPassword registers in pendingInit');
  assert.ok(initBody.includes('pendingInit.delete(uid)'), 'initE2eeWithPassword cleans up pendingInit');

  const authCode = fs.readFileSync(new URL('../src/contexts/AuthContext.jsx', import.meta.url), 'utf8');
  const initCallIdx = authCode.indexOf('void initE2eeWithPassword(');
  const setUserAfterAuthIdx = authCode.indexOf('setUser(nextUser);', initCallIdx);
  assert.ok(initCallIdx > 0 && setUserAfterAuthIdx > initCallIdx, 'initE2eeWithPassword starts before setUser triggers restoreE2eeSession');
});
