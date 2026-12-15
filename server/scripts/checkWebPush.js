const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const User = require('../models/User');
const {
  PUSH_TTL_SECONDS,
  isSafePushEndpoint,
  normalizeSubscription,
  buildPushPayload,
  buildNotificationPush,
  saveSubscription,
  rotateSubscription
} = require('../services/webPush');

test('accepts standard Apple, FCM, Mozilla, Windows, and Samsung push endpoints and rejects arbitrary or unsafe endpoints', () => {
  assert.equal(isSafePushEndpoint('https://web.push.apple.com/QF0a1b2c3d4e5f6'), true);
  assert.equal(isSafePushEndpoint('https://fcm.googleapis.com/fcm/send/abc123'), true);
  assert.equal(isSafePushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz'), true);
  assert.equal(isSafePushEndpoint('https://wns2-bl2p.notify.windows.com/w/?token=abc'), true);

  assert.equal(isSafePushEndpoint('http://fcm.googleapis.com/fcm/send/abc123'), false);
  assert.equal(isSafePushEndpoint('https://fcm.googleapis.com:8443/fcm/send/abc123'), false);
  assert.equal(isSafePushEndpoint('https://attacker.example/hook'), false);
  assert.equal(isSafePushEndpoint('https://web.push.apple.com.attacker.example/QF0'), false);
  assert.equal(isSafePushEndpoint('https://localhost:5001/hook'), false);
  assert.equal(isSafePushEndpoint('https://127.0.0.1/hook'), false);
  assert.equal(isSafePushEndpoint('https://10.0.0.5/hook'), false);
  assert.equal(isSafePushEndpoint('https://192.168.1.10/hook'), false);
  assert.equal(isSafePushEndpoint('javascript:alert(1)'), false);
});

test('normalizes valid subscriptions and rejects malformed keys', () => {
  const valid = normalizeSubscription({
    endpoint: 'https://web.push.apple.com/QF0a1b2c3d4e5f6',
    keys: {
      p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
      auth: '8e0e4f7a-abc_123456'
    }
  });
  assert.equal(valid.endpoint, 'https://web.push.apple.com/QF0a1b2c3d4e5f6');

  assert.throws(() => normalizeSubscription({
    endpoint: 'https://web.push.apple.com/QF0a1b2c3d4e5f6',
    keys: { p256dh: 'short', auth: 'bad' }
  }), /Invalid push subscription keys/);
});

test('builds safe clamped JSON push payload with relative URL fallback and badge count', () => {
  assert.equal(PUSH_TTL_SECONDS, 7 * 24 * 60 * 60);
  const json = JSON.parse(buildPushPayload({
    title: 'Maya Chen',
    body: 'See you for coffee!',
    url: '/circle/contract-abc?view=home',
    tag: 'duo-1',
    badgeCount: 4
  }));
  assert.equal(json.title, 'Maya Chen');
  assert.equal(json.body, 'See you for coffee!');
  assert.equal(json.url, '/circle/contract-abc?view=home');
  assert.equal(json.badgeCount, 4);

  const clamped = JSON.parse(buildPushPayload({ badgeCount: 250 }));
  assert.equal(clamped.badgeCount, 99);

  const unsafeUrl = JSON.parse(buildPushPayload({ url: 'https://evil.example/phish' }));
  assert.equal(unsafeUrl.url, '/');

  const duelPush = buildNotificationPush({ type: 'DUEL_TURN', title: 'Your turn', message: 'Play a card', duelId: 'd123' });
  assert.equal(duelPush.url, '/?view=arena');
  assert.equal(duelPush.tag, 'duel-d123');

  const connPush = buildNotificationPush({ type: 'CONNECTION_INVITE', title: 'Stay in touch?', message: 'Accept to reveal', connectionId: 'c456' });
  assert.equal(connPush.url, '/?view=contracts&section=connections&connection=c456');

  const e2eeJson = JSON.parse(buildPushPayload({
    title: 'Maya',
    body: 'Sent a message',
    url: '/circle/contract-abc?view=home',
    e2eePush: {
      envelope: { v: 1, alg: 'P256-HKDF-AES256GCM', iv: 'aaaaaaaaaaaaaaaa', ct: 'bbbbbbbbbbbbbbbbbbbbbbbb', senderPub: 'c'.repeat(87), recipientPub: 'd'.repeat(87) },
      scopeId: '65f000000000000000000011',
      senderId: '65f0000000000000000000aa',
      userId: '65f0000000000000000000bb',
      kind: 'TEXT'
    }
  }));
  assert.equal(e2eeJson.body, 'Sent a message');
  assert.equal(e2eeJson.e2ee.scopeId, '65f000000000000000000011');
  assert.equal(e2eeJson.e2ee.envelope.alg, 'P256-HKDF-AES256GCM');
});

test('rotates an existing device push subscription only when old endpoint and auth secret match', async () => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.0.12' } });
  try {
    await mongoose.connect(mongo.getUri());
    const user = await User.create({
      displayName: 'Maya',
      username: 'maya_push',
      email: 'maya-push@example.test',
      password: 'local-fixture'
    });
    const oldSub = {
      endpoint: 'https://web.push.apple.com/OLD_TOKEN_111111',
      keys: {
        p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
        auth: 'old_secret_auth_12345'
      }
    };
    const newSub = {
      endpoint: 'https://web.push.apple.com/NEW_TOKEN_222222',
      keys: {
        p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8V',
        auth: 'new_secret_auth_67890'
      }
    };
    await saveSubscription(user._id, { subscription: oldSub });

    const wrongAuth = await rotateSubscription({
      oldEndpoint: oldSub.endpoint,
      oldAuth: 'wrong_secret_auth_000',
      subscription: newSub
    });
    assert.equal(wrongAuth.rotated, false);

    const rotated = await rotateSubscription({
      oldEndpoint: oldSub.endpoint,
      oldAuth: oldSub.keys.auth,
      subscription: newSub
    });
    assert.equal(rotated.rotated, true);

    const reloaded = await User.findById(user._id).select('+pushSubscriptions').lean();
    assert.equal(reloaded.pushSubscriptions.length, 1);
    assert.equal(reloaded.pushSubscriptions[0].endpoint, newSub.endpoint);
    assert.equal(reloaded.pushSubscriptions[0].keys.auth, newSub.keys.auth);

    await assert.rejects(() => rotateSubscription({
      oldEndpoint: newSub.endpoint,
      oldAuth: newSub.keys.auth,
      subscription: { endpoint: 'https://evil.example/steal', keys: newSub.keys }
    }), /Invalid push subscription endpoint/);
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
});

test('web-push library loads and encrypts a VAPID-signed request payload', () => {
  const webpush = require('web-push');
  const keys = webpush.generateVAPIDKeys();
  assert.ok(keys.publicKey.length > 40);
  assert.ok(keys.privateKey.length > 20);
  const crypto = require('node:crypto');
  const clientEcdh = crypto.createECDH('prime256v1');
  clientEcdh.generateKeys();
  const sub = {
    endpoint: 'https://web.push.apple.com/QF0a1b2c3d4e5f6',
    keys: {
      p256dh: clientEcdh.getPublicKey().toString('base64url'),
      auth: crypto.randomBytes(16).toString('base64url')
    }
  };
  const details = webpush.generateRequestDetails(
    sub,
    buildPushPayload({ title: 'Hakoware', body: 'Hello from push', url: '/?view=you' }),
    {
      TTL: 86400,
      urgency: 'high',
      vapidDetails: {
        subject: 'mailto:hakoware265@gmail.com',
        publicKey: keys.publicKey,
        privateKey: keys.privateKey
      }
    }
  );
  assert.equal(details.method, 'POST');
  assert.ok(details.headers.Authorization.startsWith('vapid '));
  assert.ok(Buffer.isBuffer(details.body) && details.body.length > 0);
});
