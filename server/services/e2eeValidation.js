const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const FINGERPRINT_RE = /^[A-F0-9 ]{8,40}$/;

const E2EE_VERSION = 1;
const E2EE_ALG = 'P256-HKDF-AES256GCM';

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};

const isValidBase64Url = (value, minLen, maxLen) => (
  typeof value === 'string'
  && value.length >= minLen
  && value.length <= maxLen
  && BASE64URL_RE.test(value)
);

const validatePublicKey = (raw) => {
  if (!isValidBase64Url(raw, 80, 128)) {
    fail(400, 'Invalid encryption public key.');
  }
  const bytes = Buffer.from(raw, 'base64url');
  if (bytes.length !== 65 || bytes[0] !== 0x04) {
    fail(400, 'Encryption public key must be an uncompressed P-256 key.');
  }
  return raw;
};

const validateFingerprint = (raw) => {
  if (typeof raw !== 'string') fail(400, 'Invalid encryption fingerprint.');
  const clean = raw.trim().toUpperCase();
  if (!FINGERPRINT_RE.test(clean)) fail(400, 'Invalid encryption fingerprint.');
  return clean;
};

const validateBackupBlob = (raw, label = 'key backup') => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    fail(400, `Invalid ${label}.`);
  }
  const v = Number(raw.v);
  const salt = raw.salt;
  const iv = raw.iv;
  const ct = raw.ct;
  const iterations = Number(raw.iterations);
  if (v !== 1) fail(400, `Unsupported ${label} version.`);
  if (!isValidBase64Url(salt, 16, 64)) fail(400, `Invalid ${label} salt.`);
  if (!isValidBase64Url(iv, 14, 24)) fail(400, `Invalid ${label} IV.`);
  if (!isValidBase64Url(ct, 32, 2048)) fail(400, `Invalid ${label} payload.`);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 600000) {
    fail(400, `Invalid ${label} iteration count.`);
  }
  return { v: 1, salt, iv, ct, iterations };
};

const validateE2eeEnvelope = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    fail(400, 'Invalid encrypted message envelope.');
  }
  const v = Number(raw.v);
  const alg = String(raw.alg || '');
  const iv = raw.iv;
  const ct = raw.ct;
  const senderPub = raw.senderPub;
  const recipientPub = raw.recipientPub;
  if (v !== E2EE_VERSION || alg !== E2EE_ALG) {
    fail(400, 'Unsupported encrypted message format.');
  }
  if (!isValidBase64Url(iv, 14, 24)) fail(400, 'Invalid encryption IV.');
  const ivBytes = Buffer.from(iv, 'base64url');
  if (ivBytes.length !== 12) fail(400, 'Invalid encryption IV length.');
  if (!isValidBase64Url(ct, 20, 4096)) fail(400, 'Encrypted message is invalid or too long.');
  validatePublicKey(senderPub);
  validatePublicKey(recipientPub);
  return {
    v: E2EE_VERSION,
    alg: E2EE_ALG,
    iv,
    ct,
    senderPub,
    recipientPub
  };
};

module.exports = {
  E2EE_VERSION,
  E2EE_ALG,
  validatePublicKey,
  validateFingerprint,
  validateBackupBlob,
  validateE2eeEnvelope
};
