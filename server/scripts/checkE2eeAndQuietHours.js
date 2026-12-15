const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  validateBackupBlob,
  validateE2eeEnvelope,
  validateFingerprint,
  validatePublicKey
} = require('../services/e2eeValidation');
const { isInQuietHours, normalizeQuietHours } = require('../services/webPush');

const fakePub = () => {
  const raw = Buffer.alloc(65);
  raw[0] = 0x04;
  crypto.randomBytes(64).copy(raw, 1);
  return raw.toString('base64url');
};
const b64u = (len) => crypto.randomBytes(len).toString('base64url');

// 1. Valid E2EE public key, fingerprint, backup, and envelope pass
const pubA = fakePub();
const pubB = fakePub();
assert.equal(validatePublicKey(pubA), pubA);
assert.equal(validateFingerprint('0123456789ABCDEF'), '0123456789ABCDEF');

const validBackup = validateBackupBlob({
  v: 1,
  kdf: 'PBKDF2-SHA256',
  iterations: 210000,
  salt: b64u(16),
  iv: b64u(12),
  ct: b64u(128)
});
assert.equal(validBackup.iterations, 210000);

const validEnv = validateE2eeEnvelope({
  v: 1,
  alg: 'P256-HKDF-AES256GCM',
  senderPub: pubA,
  recipientPub: pubB,
  iv: b64u(12),
  ct: b64u(64)
});
assert.equal(validEnv.senderPub, pubA);

// 2. Invalid E2EE payloads fail strictly
assert.throws(() => validatePublicKey('not-a-valid-pubkey'));
assert.throws(() => validatePublicKey(b64u(32))); // wrong byte length
assert.throws(() => validateBackupBlob({ v: 1, kdf: 'PBKDF2-SHA256', iterations: 10, salt: b64u(16), iv: b64u(12), ct: b64u(64) }));
assert.throws(() => validateE2eeEnvelope({ v: 1, alg: 'P256-HKDF-AES256GCM', senderPub: pubA, recipientPub: pubB, iv: b64u(8), ct: b64u(64) }));
assert.throws(() => validateE2eeEnvelope({ v: 1, alg: 'P256-HKDF-AES256GCM', senderPub: pubA, recipientPub: pubB, iv: b64u(12), ct: 'a'.repeat(5000) }));

// 3. Quiet Hours normalization & window matching (including overnight wrap and timezone offset)
const qh = normalizeQuietHours({ enabled: true, startHour: 22, endHour: 8, tzOffsetMinutes: -480 }); // UTC+8 (China)
assert.deepEqual(qh, { enabled: true, startHour: 22, endHour: 8, tzOffsetMinutes: -480 });

// 15:00 UTC == 23:00 UTC+8 -> inside 22..08 quiet hours
assert.equal(isInQuietHours(qh, new Date('2026-06-01T15:00:00Z')), true);
// 23:30 UTC == 07:30 UTC+8 -> inside 22..08 quiet hours
assert.equal(isInQuietHours(qh, new Date('2026-06-01T23:30:00Z')), true);
// 00:00 UTC == 08:00 UTC+8 -> outside 22..08 quiet hours (endHour is exclusive)
assert.equal(isInQuietHours(qh, new Date('2026-06-02T00:00:00Z')), false);
// 06:00 UTC == 14:00 UTC+8 -> outside
assert.equal(isInQuietHours(qh, new Date('2026-06-02T06:00:00Z')), false);

// Same-day window (13:00..17:00 UTC)
const daytime = normalizeQuietHours({ enabled: true, startHour: 13, endHour: 17, tzOffsetMinutes: 0 });
assert.equal(isInQuietHours(daytime, new Date('2026-06-01T14:00:00Z')), true);
assert.equal(isInQuietHours(daytime, new Date('2026-06-01T17:00:00Z')), false);
assert.equal(isInQuietHours({ ...daytime, enabled: false }, new Date('2026-06-01T14:00:00Z')), false);

console.log('E2EE validation and Quiet Hours checks passed.');
