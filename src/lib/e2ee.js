export const E2EE_VERSION = 1;
export const E2EE_ALG = 'P256-HKDF-AES256GCM';
export const PBKDF2_ITERATIONS = 210000;

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const isWebCryptoSupported = () => (
  typeof globalThis.crypto !== 'undefined'
  && Boolean(globalThis.crypto.subtle)
  && typeof globalThis.crypto.getRandomValues === 'function'
);

export const toBase64Url = (input) => {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

export const fromBase64Url = (value) => {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const formatHexGroups = (bytes, byteCount = 8) => {
  const hex = Array.from(bytes.slice(0, byteCount))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return hex.match(/.{1,4}/g)?.join(' ') || '';
};

export const computePublicKeyFingerprint = async (publicKeyB64) => {
  const raw = fromBase64Url(publicKeyB64);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', raw);
  return formatHexGroups(new Uint8Array(digest), 8);
};

export const computeSafetyNumber = async (pubA, pubB) => {
  if (!pubA || !pubB) return '';
  const sorted = [String(pubA), String(pubB)].sort();
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`hakoware-safety-v1:${sorted[0]}:${sorted[1]}`)
  );
  return formatHexGroups(new Uint8Array(digest), 12);
};

export const generateRecoveryKey = () => {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let chars = '';
  for (let i = 0; i < bytes.length; i += 1) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return `HKW-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}-${chars.slice(16, 20)}`;
};

export const normalizeRecoveryKey = (raw) => (
  String(raw || '').trim().toUpperCase().replace(/\s+/g, '')
);

export const generateIdentityKeyPair = async () => {
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const [rawPub, jwkPriv] = await Promise.all([
    globalThis.crypto.subtle.exportKey('raw', pair.publicKey),
    globalThis.crypto.subtle.exportKey('jwk', pair.privateKey)
  ]);
  const publicKey = toBase64Url(rawPub);
  const fingerprint = await computePublicKeyFingerprint(publicKey);
  const privateJwk = {
    kty: jwkPriv.kty,
    crv: jwkPriv.crv,
    x: jwkPriv.x,
    y: jwkPriv.y,
    d: jwkPriv.d
  };
  return { publicKey, fingerprint, privateJwk };
};

export const importPrivateKey = async (privateJwk) => (
  globalThis.crypto.subtle.importKey(
    'jwk',
    {
      kty: privateJwk.kty,
      crv: privateJwk.crv,
      x: privateJwk.x,
      y: privateJwk.y,
      d: privateJwk.d,
      ext: false
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  )
);

export const exportPublicKeyFromJwk = async (privateJwk) => {
  const pubKey = await globalThis.crypto.subtle.importKey(
    'jwk',
    {
      kty: privateJwk.kty,
      crv: privateJwk.crv,
      x: privateJwk.x,
      y: privateJwk.y,
      ext: true
    },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
  const raw = await globalThis.crypto.subtle.exportKey('raw', pubKey);
  return toBase64Url(raw);
};

const deriveWrappingKey = async (secret, saltBytes, iterations) => {
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(String(secret)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
};

export const wrapPrivateKeyWithSecret = async (privateJwk, secret, iterations = PBKDF2_ITERATIONS) => {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);
  const wrappingKey = await deriveWrappingKey(secret, salt, iterations);
  const payload = textEncoder.encode(JSON.stringify({
    kty: privateJwk.kty,
    crv: privateJwk.crv,
    x: privateJwk.x,
    y: privateJwk.y,
    d: privateJwk.d
  }));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    payload
  );
  return {
    v: 1,
    salt: toBase64Url(salt),
    iv: toBase64Url(iv),
    ct: toBase64Url(encrypted),
    iterations
  };
};

export const unwrapPrivateKeyWithSecret = async (blob, secret) => {
  if (!blob?.salt || !blob?.iv || !blob?.ct) {
    throw new Error('Missing encrypted key backup.');
  }
  const salt = fromBase64Url(blob.salt);
  const iv = fromBase64Url(blob.iv);
  const ct = fromBase64Url(blob.ct);
  const iterations = Number(blob.iterations) || PBKDF2_ITERATIONS;
  const wrappingKey = await deriveWrappingKey(secret, salt, iterations);
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    ct
  );
  const parsed = JSON.parse(textDecoder.decode(plainBuf));
  if (parsed?.kty !== 'EC' || parsed?.crv !== 'P-256' || !parsed?.d || !parsed?.x || !parsed?.y) {
    throw new Error('Corrupted encryption key backup.');
  }
  return {
    kty: parsed.kty,
    crv: parsed.crv,
    x: parsed.x,
    y: parsed.y,
    d: parsed.d
  };
};

export const deriveConversationKey = async (myPrivateKey, peerPublicKeyB64, scopeId) => {
  const peerRaw = fromBase64Url(peerPublicKeyB64);
  const peerPublicKey = await globalThis.crypto.subtle.importKey(
    'raw',
    peerRaw,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await globalThis.crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    256
  );
  const hkdfBase = await globalThis.crypto.subtle.importKey(
    'raw',
    sharedBits,
    'HKDF',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: textEncoder.encode('hakoware-e2ee-v1'),
      info: textEncoder.encode(`conv:${String(scopeId)}`)
    },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
};

export const encryptMessageText = async ({
  myPrivateKey,
  myPublicKey,
  peerPublicKey,
  scopeId,
  senderId,
  plaintext,
  conversationKey = null
}) => {
  const convKey = conversationKey || await deriveConversationKey(myPrivateKey, peerPublicKey, scopeId);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const aad = textEncoder.encode(`${String(scopeId)}:${String(senderId)}`);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    convKey,
    textEncoder.encode(String(plaintext))
  );
  return {
    v: E2EE_VERSION,
    alg: E2EE_ALG,
    iv: toBase64Url(iv),
    ct: toBase64Url(encrypted),
    senderPub: myPublicKey,
    recipientPub: peerPublicKey
  };
};

export const decryptMessageText = async ({
  myPrivateKey,
  myPublicKey,
  envelope,
  scopeId,
  senderId,
  conversationKey = null
}) => {
  if (!envelope || envelope.v !== E2EE_VERSION || envelope.alg !== E2EE_ALG) {
    throw new Error('Unsupported encrypted message version.');
  }
  const otherPub = envelope.senderPub === myPublicKey
    ? envelope.recipientPub
    : envelope.recipientPub === myPublicKey
      ? envelope.senderPub
      : null;
  if (!otherPub) {
    throw Object.assign(new Error('Key mismatch for this encrypted message.'), { code: 'E2EE_KEY_MISMATCH' });
  }
  const convKey = conversationKey || await deriveConversationKey(myPrivateKey, otherPub, scopeId);
  const iv = fromBase64Url(envelope.iv);
  const ct = fromBase64Url(envelope.ct);
  const aad = textEncoder.encode(`${String(scopeId)}:${String(senderId)}`);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    convKey,
    ct
  );
  return textDecoder.decode(decrypted);
};

const SAFE_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac'
]);

const sanitizeMediaMime = (raw) => {
  const clean = String(raw || '').toLowerCase().split(';')[0].trim();
  return SAFE_MEDIA_MIMES.has(clean) ? clean : 'application/octet-stream';
};

export const encryptMediaBytes = async (inputBytes, mimeType = 'application/octet-stream') => {
  const plain = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  const rawKey = new Uint8Array(32);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(rawKey);
  globalThis.crypto.getRandomValues(iv);
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plain
  );
  return {
    ciphertext: new Uint8Array(encrypted),
    descriptor: {
      v: 1,
      key: toBase64Url(rawKey),
      iv: toBase64Url(iv),
      mime: sanitizeMediaMime(mimeType)
    }
  };
};

export const decryptMediaBytes = async (ciphertextBytes, descriptor) => {
  if (!descriptor || descriptor.v !== 1 || !descriptor.key || !descriptor.iv) {
    throw new Error('Invalid encrypted media metadata.');
  }
  const rawKey = fromBase64Url(descriptor.key);
  const iv = fromBase64Url(descriptor.iv);
  if (rawKey.length !== 32 || iv.length !== 12) {
    throw new Error('Invalid encrypted media key.');
  }
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const ct = ciphertextBytes instanceof Uint8Array ? ciphertextBytes : new Uint8Array(ciphertextBytes);
  const plain = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ct
  );
  return {
    bytes: new Uint8Array(plain),
    mime: sanitizeMediaMime(descriptor.mime)
  };
};
