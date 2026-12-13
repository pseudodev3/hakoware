const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isSafePushEndpoint,
  normalizeSubscription,
  buildPushPayload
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

test('builds safe clamped JSON push payload with relative URL fallback', () => {
  const json = JSON.parse(buildPushPayload({
    title: 'Maya Chen',
    body: 'See you for coffee!',
    url: '/circle/contract-abc?view=home',
    tag: 'duo-1'
  }));
  assert.equal(json.title, 'Maya Chen');
  assert.equal(json.body, 'See you for coffee!');
  assert.equal(json.url, '/circle/contract-abc?view=home');

  const unsafeUrl = JSON.parse(buildPushPayload({ url: 'https://evil.example/phish' }));
  assert.equal(unsafeUrl.url, '/');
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
