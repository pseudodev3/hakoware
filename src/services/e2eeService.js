import { api } from '../lib/api';
import {
  computePublicKeyFingerprint,
  computeSafetyNumber,
  decryptMediaBytes,
  decryptMessageText,
  deriveConversationKey,
  encryptMediaBytes,
  encryptMessageText,
  exportPublicKeyFromJwk,
  generateIdentityKeyPair,
  generateRecoveryKey,
  importPrivateKey,
  isWebCryptoSupported,
  normalizeRecoveryKey,
  unwrapPrivateKeyWithSecret,
  wrapPrivateKeyWithSecret
} from '../lib/e2ee';

const IDB_NAME = 'hakoware_e2ee_v1';
const IDB_STORE = 'identities';
const PEER_TTL_MS = 2 * 60 * 1000;

const memory = {
  userId: null,
  status: 'idle', // 'idle' | 'ready' | 'locked' | 'unsupported'
  publicKey: null,
  fingerprint: null,
  privateJwk: null,
  privateKey: null,
  recoveryKey: null,
  hasBackup: false,
  hasRecoveryBackup: false,
  serverBackup: null,
  serverRecoveryBackup: null
};

const convKeyCache = new Map();
const peerKeyCache = new Map();
const pendingInit = new Map();
const plaintextCache = new Map();
const MAX_PLAINTEXT_CACHE = 400;

const plaintextKey = (scopeId, senderId, envelope) => (
  envelope?.iv && envelope?.ct && memory.publicKey
    ? `${memory.publicKey}:${String(scopeId)}:${String(senderId)}:${envelope.iv}:${envelope.ct}`
    : null
);

const cachePlaintext = (key, text) => {
  if (!key) return;
  if (plaintextCache.has(key)) plaintextCache.delete(key);
  plaintextCache.set(key, text);
  if (plaintextCache.size > MAX_PLAINTEXT_CACHE) {
    const oldest = plaintextCache.keys().next().value;
    if (oldest !== undefined) plaintextCache.delete(oldest);
  }
};

export const peekDecryptedEnvelope = ({ scopeId, senderId, envelope }) => {
  if (memory.status !== 'ready' || !memory.publicKey) return null;
  const key = plaintextKey(scopeId, senderId, envelope);
  if (!key || !plaintextCache.has(key)) return null;
  return plaintextCache.get(key);
};

const emitChange = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hakoware-e2ee-change', { detail: getE2eeSnapshot() }));
  }
};

const openDb = () => new Promise((resolve, reject) => {
  if (typeof indexedDB === 'undefined') {
    resolve(null);
    return;
  }
  const request = indexedDB.open(IDB_NAME, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(IDB_STORE)) {
      db.createObjectStore(IDB_STORE, { keyPath: 'userId' });
    }
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const readLocalIdentity = async (userId) => {
  try {
    const db = await openDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(String(userId));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

const writeLocalIdentity = async (record) => {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* Private browsing may block IndexedDB; memory still works for active tab. */
  }
};

const deleteLocalIdentity = async (userId) => {
  try {
    const db = await openDb();
    if (!db || !userId) return;
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(String(userId));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* Ignore IDB deletion errors. */
  }
};

const activateLocalIdentity = async (userId, { publicKey, fingerprint, privateJwk, recoveryKey = null, hasBackup = false, hasRecoveryBackup = false }) => {
  const privateKey = await importPrivateKey(privateJwk);
  memory.userId = String(userId);
  memory.status = 'ready';
  memory.publicKey = publicKey;
  memory.fingerprint = fingerprint;
  memory.privateJwk = privateJwk;
  memory.privateKey = privateKey;
  memory.recoveryKey = recoveryKey || memory.recoveryKey;
  memory.hasBackup = Boolean(hasBackup);
  memory.hasRecoveryBackup = Boolean(hasRecoveryBackup);
  memory.serverBackup = null;
  memory.serverRecoveryBackup = null;
  convKeyCache.clear();
  plaintextCache.clear();
  await writeLocalIdentity({
    userId: String(userId),
    publicKey,
    fingerprint,
    privateJwk,
    recoveryKey: memory.recoveryKey || null,
    updatedAt: Date.now()
  });
  emitChange();
};

export const getE2eeSnapshot = () => ({
  userId: memory.userId,
  status: memory.status,
  publicKey: memory.publicKey,
  fingerprint: memory.fingerprint,
  hasBackup: memory.hasBackup,
  hasRecoveryBackup: memory.hasRecoveryBackup,
  recoveryKey: memory.recoveryKey
});

export const clearE2eeSession = async (userId = memory.userId) => {
  const target = userId || memory.userId;
  memory.userId = null;
  memory.status = 'idle';
  memory.publicKey = null;
  memory.fingerprint = null;
  memory.privateJwk = null;
  memory.privateKey = null;
  memory.recoveryKey = null;
  memory.hasBackup = false;
  memory.hasRecoveryBackup = false;
  memory.serverBackup = null;
  memory.serverRecoveryBackup = null;
  convKeyCache.clear();
  peerKeyCache.clear();
  pendingInit.clear();
  plaintextCache.clear();
  if (target) await deleteLocalIdentity(target);
  emitChange();
};

const createAndPublishFreshIdentity = async (userId, password = null) => {
  const generated = await generateIdentityKeyPair();
  const recoveryKey = generateRecoveryKey();
  const recoveryBackup = await wrapPrivateKeyWithSecret(generated.privateJwk, normalizeRecoveryKey(recoveryKey));
  const backup = password ? await wrapPrivateKeyWithSecret(generated.privateJwk, password) : null;

  const saved = await api.put('/e2ee/keys', {
    publicKey: generated.publicKey,
    fingerprint: generated.fingerprint,
    ...(backup ? { backup } : {}),
    recoveryBackup
  });

  await activateLocalIdentity(userId, {
    publicKey: generated.publicKey,
    fingerprint: generated.fingerprint,
    privateJwk: generated.privateJwk,
    recoveryKey,
    hasBackup: Boolean(saved?.hasBackup || backup),
    hasRecoveryBackup: Boolean(saved?.hasRecoveryBackup || recoveryBackup)
  });
  return getE2eeSnapshot();
};

export const initE2eeWithPassword = async (userId, password) => {
  const uid = String(userId || '');
  if (!uid || !password) return getE2eeSnapshot();
  if (!isWebCryptoSupported()) {
    memory.status = 'unsupported';
    emitChange();
    return getE2eeSnapshot();
  }

  const priorTask = pendingInit.get(uid) || null;
  const task = (async () => {
    if (priorTask) {
      await priorTask.catch(() => null);
      if (memory.userId === uid && memory.status === 'ready' && memory.privateKey) {
        return getE2eeSnapshot();
      }
    }
    try {
      const remote = await api.get('/e2ee/me');
      if (remote?.publicKey && remote?.backup) {
        try {
          const privateJwk = await unwrapPrivateKeyWithSecret(remote.backup, password);
          const derivedPub = await exportPublicKeyFromJwk(privateJwk);
          if (derivedPub === remote.publicKey) {
            const fingerprint = remote.fingerprint || await computePublicKeyFingerprint(derivedPub);
            const local = await readLocalIdentity(uid);
            await activateLocalIdentity(uid, {
              publicKey: derivedPub,
              fingerprint,
              privateJwk,
              recoveryKey: local?.publicKey === derivedPub ? local.recoveryKey : null,
              hasBackup: true,
              hasRecoveryBackup: Boolean(remote.hasRecoveryBackup)
            });
            return getE2eeSnapshot();
          }
        } catch {
          // Password changed previously via forgot-password reset; keep locked for recovery key.
        }
        memory.userId = uid;
        memory.status = 'locked';
        memory.publicKey = remote.publicKey;
        memory.fingerprint = remote.fingerprint || null;
        memory.hasBackup = Boolean(remote.hasBackup);
        memory.hasRecoveryBackup = Boolean(remote.hasRecoveryBackup);
        memory.serverBackup = remote.backup || null;
        memory.serverRecoveryBackup = remote.recoveryBackup || null;
        emitChange();
        return getE2eeSnapshot();
      }

      const local = await readLocalIdentity(uid);
      if (local?.privateJwk && (!remote?.publicKey || local.publicKey === remote.publicKey)) {
        const backup = await wrapPrivateKeyWithSecret(local.privateJwk, password);
        const recoveryKey = local.recoveryKey || (!remote?.hasRecoveryBackup ? generateRecoveryKey() : null);
        const recoveryBackup = !remote?.hasRecoveryBackup && recoveryKey
          ? await wrapPrivateKeyWithSecret(local.privateJwk, normalizeRecoveryKey(recoveryKey))
          : undefined;
        const saved = await api.put('/e2ee/keys', {
          publicKey: local.publicKey,
          fingerprint: local.fingerprint || await computePublicKeyFingerprint(local.publicKey),
          backup,
          ...(recoveryBackup ? { recoveryBackup } : {})
        });
        await activateLocalIdentity(uid, {
          publicKey: local.publicKey,
          fingerprint: local.fingerprint || await computePublicKeyFingerprint(local.publicKey),
          privateJwk: local.privateJwk,
          recoveryKey,
          hasBackup: Boolean(saved?.hasBackup || backup),
          hasRecoveryBackup: Boolean(saved?.hasRecoveryBackup || remote?.hasRecoveryBackup)
        });
        return getE2eeSnapshot();
      }

      if (!remote?.publicKey) {
        return await createAndPublishFreshIdentity(uid, password);
      }

      // Remote publicKey exists without a matching local key or password backup.
      memory.userId = uid;
      memory.status = 'locked';
      memory.publicKey = remote.publicKey;
      memory.fingerprint = remote.fingerprint || null;
      memory.hasBackup = Boolean(remote.hasBackup);
      memory.hasRecoveryBackup = Boolean(remote.hasRecoveryBackup);
      memory.serverBackup = remote.backup || null;
      memory.serverRecoveryBackup = remote.recoveryBackup || null;
      emitChange();
      return getE2eeSnapshot();
    } catch (error) {
      console.warn('E2EE initialization skipped:', error.message);
      return getE2eeSnapshot();
    } finally {
      if (pendingInit.get(uid) === task) pendingInit.delete(uid);
    }
  })();

  pendingInit.set(uid, task);
  return task;
};

export const restoreE2eeSession = async (userId) => {
  const uid = String(userId || '');
  if (!uid) return getE2eeSnapshot();
  if (!isWebCryptoSupported()) {
    memory.status = 'unsupported';
    emitChange();
    return getE2eeSnapshot();
  }
  if (memory.userId === uid && memory.status === 'ready' && memory.privateKey) {
    return getE2eeSnapshot();
  }
  if (pendingInit.has(uid)) return pendingInit.get(uid);

  const task = (async () => {
    try {
      const [local, remote] = await Promise.all([
        readLocalIdentity(uid),
        api.get('/e2ee/me').catch(() => null)
      ]);
      if (local?.privateJwk && local?.publicKey && (!remote?.publicKey || remote.publicKey === local.publicKey)) {
        const fingerprint = local.fingerprint || await computePublicKeyFingerprint(local.publicKey);
        if (remote && !remote.publicKey) {
          const recoveryKey = local.recoveryKey || generateRecoveryKey();
          const recoveryBackup = await wrapPrivateKeyWithSecret(local.privateJwk, normalizeRecoveryKey(recoveryKey));
          const saved = await api.put('/e2ee/keys', {
            publicKey: local.publicKey,
            fingerprint,
            recoveryBackup
          }).catch(() => null);
          await activateLocalIdentity(uid, {
            publicKey: local.publicKey,
            fingerprint,
            privateJwk: local.privateJwk,
            recoveryKey,
            hasBackup: Boolean(saved?.hasBackup),
            hasRecoveryBackup: Boolean(saved?.hasRecoveryBackup || recoveryBackup)
          });
          return getE2eeSnapshot();
        }
        await activateLocalIdentity(uid, {
          publicKey: local.publicKey,
          fingerprint,
          privateJwk: local.privateJwk,
          recoveryKey: local.recoveryKey || null,
          hasBackup: Boolean(remote?.hasBackup),
          hasRecoveryBackup: Boolean(remote?.hasRecoveryBackup)
        });
        return getE2eeSnapshot();
      }

      if (remote && !remote.publicKey) {
        return await createAndPublishFreshIdentity(uid, null);
      }

      if (remote?.publicKey) {
        memory.userId = uid;
        memory.status = 'locked';
        memory.publicKey = remote.publicKey;
        memory.fingerprint = remote.fingerprint || null;
        memory.hasBackup = Boolean(remote.hasBackup);
        memory.hasRecoveryBackup = Boolean(remote.hasRecoveryBackup);
        memory.serverBackup = remote.backup || null;
        memory.serverRecoveryBackup = remote.recoveryBackup || null;
        emitChange();
      }
      return getE2eeSnapshot();
    } catch (error) {
      console.warn('E2EE restore skipped:', error.message);
      return getE2eeSnapshot();
    } finally {
      pendingInit.delete(uid);
    }
  })();

  pendingInit.set(uid, task);
  return task;
};

export const unlockE2eeWithSecret = async (userId, secret, kind = 'password') => {
  const uid = String(userId || memory.userId || '');
  if (!uid || !secret) throw new Error('Enter your password or recovery key.');
  const remote = await api.get('/e2ee/me');
  const blob = kind === 'recovery' ? remote?.recoveryBackup : remote?.backup;
  if (!blob) {
    throw new Error(kind === 'recovery' ? 'No recovery key backup found for this account.' : 'No password key backup found. Use your recovery key instead.');
  }
  const normalizedSecret = kind === 'recovery' ? normalizeRecoveryKey(secret) : String(secret);
  let privateJwk;
  try {
    privateJwk = await unwrapPrivateKeyWithSecret(blob, normalizedSecret);
  } catch {
    throw new Error(kind === 'recovery' ? 'That recovery key did not unlock your messages.' : 'That password did not unlock your encryption key.');
  }
  const derivedPub = await exportPublicKeyFromJwk(privateJwk);
  const fingerprint = remote.fingerprint || await computePublicKeyFingerprint(derivedPub);
  await activateLocalIdentity(uid, {
    publicKey: derivedPub,
    fingerprint,
    privateJwk,
    recoveryKey: kind === 'recovery' ? normalizeRecoveryKey(secret) : null,
    hasBackup: Boolean(remote.hasBackup),
    hasRecoveryBackup: Boolean(remote.hasRecoveryBackup)
  });
  return getE2eeSnapshot();
};

export const syncE2eePasswordBackup = async (userId, password) => {
  const uid = String(userId || memory.userId || '');
  if (!uid || !password) return false;
  if (!memory.privateJwk || memory.userId !== uid) {
    await restoreE2eeSession(uid);
  }
  if (!memory.privateJwk || !memory.publicKey) return false;
  const backup = await wrapPrivateKeyWithSecret(memory.privateJwk, password);
  const saved = await api.put('/e2ee/keys', {
    publicKey: memory.publicKey,
    fingerprint: memory.fingerprint || await computePublicKeyFingerprint(memory.publicKey),
    backup
  });
  memory.hasBackup = Boolean(saved?.hasBackup || true);
  emitChange();
  return true;
};

export const resetE2eeIdentity = async (userId, password = null) => {
  const uid = String(userId || memory.userId || '');
  if (!uid) throw new Error('Sign in first.');
  return createAndPublishFreshIdentity(uid, password);
};

export const getPeerE2eeKey = async (peerId, { force = false } = {}) => {
  const key = String(peerId || '');
  if (!key) return null;
  const cached = peerKeyCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < PEER_TTL_MS) {
    return cached;
  }
  try {
    const res = await api.get(`/e2ee/peer/${encodeURIComponent(key)}`);
    const entry = {
      userId: key,
      publicKey: res?.publicKey || null,
      fingerprint: res?.fingerprint || null,
      fetchedAt: Date.now()
    };
    peerKeyCache.set(key, entry);
    return entry;
  } catch {
    return cached || null;
  }
};

const getConversationKeyCached = async (peerPublicKey, scopeId) => {
  const cacheId = `${memory.publicKey}:${peerPublicKey}:${scopeId}`;
  if (convKeyCache.has(cacheId)) return convKeyCache.get(cacheId);
  const derived = await deriveConversationKey(memory.privateKey, peerPublicKey, scopeId);
  convKeyCache.set(cacheId, derived);
  return derived;
};

export const encryptForPeer = async ({ userId, peerId, scopeId, plaintext }) => {
  const text = String(plaintext || '');
  if (!text || !peerId || !scopeId || !isWebCryptoSupported()) return { e2ee: null, encrypted: false };
  const uid = String(userId || memory.userId || '');
  if (memory.userId !== uid || memory.status !== 'ready') {
    await restoreE2eeSession(uid);
  }
  if (memory.status !== 'ready' || !memory.privateKey || !memory.publicKey) {
    return { e2ee: null, encrypted: false };
  }
  const peer = await getPeerE2eeKey(peerId);
  if (!peer?.publicKey) {
    return { e2ee: null, encrypted: false };
  }
  const convKey = await getConversationKeyCached(peer.publicKey, scopeId);
  const envelope = await encryptMessageText({
    myPrivateKey: memory.privateKey,
    myPublicKey: memory.publicKey,
    peerPublicKey: peer.publicKey,
    scopeId,
    senderId: uid,
    plaintext: text,
    conversationKey: convKey
  });
  cachePlaintext(plaintextKey(scopeId, uid, envelope), text);
  return { e2ee: envelope, encrypted: true };
};

export const decryptEnvelope = async ({ userId, scopeId, senderId, envelope }) => {
  if (!envelope) return { ok: false, locked: false, text: '' };
  const uid = String(userId || memory.userId || '');
  if (memory.userId !== uid && uid) {
    await restoreE2eeSession(uid);
  }
  if (memory.status !== 'ready' || !memory.privateKey || !memory.publicKey) {
    return { ok: false, locked: true, text: '' };
  }
  const cachedKey = plaintextKey(scopeId, senderId, envelope);
  if (cachedKey && plaintextCache.has(cachedKey)) {
    return { ok: true, locked: false, text: plaintextCache.get(cachedKey) };
  }
  const otherPub = envelope.senderPub === memory.publicKey
    ? envelope.recipientPub
    : envelope.recipientPub === memory.publicKey
      ? envelope.senderPub
      : null;
  if (!otherPub) {
    return { ok: false, locked: true, text: '' };
  }
  try {
    const convKey = await getConversationKeyCached(otherPub, scopeId);
    const text = await decryptMessageText({
      myPrivateKey: memory.privateKey,
      myPublicKey: memory.publicKey,
      envelope,
      scopeId,
      senderId,
      conversationKey: convKey
    });
    cachePlaintext(plaintextKey(scopeId, senderId, envelope), text);
    return { ok: true, locked: false, text };
  } catch {
    return { ok: false, locked: true, text: '' };
  }
};

export const getDuoSafetyNumber = async (peerId) => {
  if (!memory.publicKey || !peerId) return null;
  const peer = await getPeerE2eeKey(peerId);
  if (!peer?.publicKey) return null;
  return computeSafetyNumber(memory.publicKey, peer.publicKey);
};

export const encryptMediaForPeer = async ({ userId, peerId, scopeId, blob, mimeType }) => {
  if (!blob || !peerId || !scopeId || !isWebCryptoSupported()) {
    return { encrypted: false, ciphertextBlob: null, e2ee: null };
  }
  const uid = String(userId || memory.userId || '');
  if (memory.userId !== uid || memory.status !== 'ready') {
    await restoreE2eeSession(uid);
  }
  if (memory.status !== 'ready' || !memory.privateKey || !memory.publicKey) {
    return { encrypted: false, ciphertextBlob: null, e2ee: null };
  }
  const peer = await getPeerE2eeKey(peerId);
  if (!peer?.publicKey) {
    return { encrypted: false, ciphertextBlob: null, e2ee: null };
  }
  const plainBuffer = await blob.arrayBuffer();
  const { ciphertext, descriptor } = await encryptMediaBytes(plainBuffer, mimeType || blob.type);
  const convKey = await getConversationKeyCached(peer.publicKey, scopeId);
  const envelope = await encryptMessageText({
    myPrivateKey: memory.privateKey,
    myPublicKey: memory.publicKey,
    peerPublicKey: peer.publicKey,
    scopeId,
    senderId: uid,
    plaintext: JSON.stringify(descriptor),
    conversationKey: convKey
  });
  return {
    encrypted: true,
    ciphertextBlob: new Blob([ciphertext], { type: 'application/octet-stream' }),
    e2ee: envelope
  };
};

export const decryptMediaForPeer = async ({ userId, scopeId, senderId, envelope, ciphertextBuffer }) => {
  if (!envelope || !ciphertextBuffer) {
    return { ok: false, locked: false, blob: null };
  }
  const unwrapped = await decryptEnvelope({ userId, scopeId, senderId, envelope });
  if (!unwrapped.ok) {
    return { ok: false, locked: Boolean(unwrapped.locked), blob: null };
  }
  try {
    const descriptor = JSON.parse(unwrapped.text);
    const { bytes, mime } = await decryptMediaBytes(ciphertextBuffer, descriptor);
    return { ok: true, locked: false, blob: new Blob([bytes], { type: mime }) };
  } catch {
    return { ok: false, locked: true, blob: null };
  }
};
