/* global self, URL, caches, Response, fetch, atob, indexedDB, crypto, TextEncoder, TextDecoder */
/* Hakoware Web Push Service Worker (background lock-screen notifications + on-device E2EE decryption + subscription rotation) */
const META_CACHE = 'hakoware-push-meta-v1';
const META_KEY = '/__hakoware_push_meta__';
const E2EE_IDB_NAME = 'hakoware_e2ee_v1';
const E2EE_IDB_STORE = 'identities';
const E2EE_ALG = 'P256-HKDF-AES256GCM';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const urlBase64ToUint8Array = (base64String) => {
  const clean = String(base64String || '').trim();
  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
};

const readPushMeta = async () => {
  try {
    const cache = await caches.open(META_CACHE);
    const res = await cache.match(META_KEY);
    if (!res) return {};
    const parsed = await res.json();
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const writePushMeta = async (patch = {}) => {
  try {
    const existing = await readPushMeta();
    const next = { ...existing };
    if (typeof patch.apiBase === 'string' && /^https?:\/\//i.test(patch.apiBase)) {
      next.apiBase = patch.apiBase.replace(/\/+$/, '');
    }
    if (typeof patch.vapidPublicKey === 'string' && patch.vapidPublicKey.trim()) {
      next.vapidPublicKey = patch.vapidPublicKey.trim();
    }
    const cache = await caches.open(META_CACHE);
    await cache.put(
      META_KEY,
      new Response(JSON.stringify(next), { headers: { 'Content-Type': 'application/json' } })
    );
  } catch {
    /* Best effort metadata persistence. */
  }
};

const updateBadge = async (count) => {
  try {
    if (!self.navigator || typeof self.navigator.setAppBadge !== 'function') return;
    if (Number.isInteger(count) && count > 0) {
      await self.navigator.setAppBadge(Math.min(count, 99));
    } else if (count === 0 && typeof self.navigator.clearAppBadge === 'function') {
      await self.navigator.clearAppBadge();
    } else {
      await self.navigator.setAppBadge();
    }
  } catch {
    /* Badge API is optional across browsers. */
  }
};

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'HAKOWARE_PUSH_CONFIG') {
    event.waitUntil(writePushMeta(data));
  }
});

const readE2eeIdentity = (userId) => new Promise((resolve) => {
  try {
    if (typeof indexedDB === 'undefined' || !userId) {
      resolve(null);
      return;
    }
    const req = indexedDB.open(E2EE_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(E2EE_IDB_STORE)) {
        db.createObjectStore(E2EE_IDB_STORE, { keyPath: 'userId' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      try {
        if (!db.objectStoreNames.contains(E2EE_IDB_STORE)) {
          db.close();
          resolve(null);
          return;
        }
        const tx = db.transaction(E2EE_IDB_STORE, 'readonly');
        const getReq = tx.objectStore(E2EE_IDB_STORE).get(String(userId));
        getReq.onsuccess = () => {
          const val = getReq.result || null;
          db.close();
          resolve(val);
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        try { db.close(); } catch { /* ignore */ }
        resolve(null);
      }
    };
    req.onerror = () => resolve(null);
  } catch {
    resolve(null);
  }
});

const decryptPushE2ee = async (e2ee) => {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const env = e2ee?.envelope;
    if (!env || env.v !== 1 || env.alg !== E2EE_ALG || !env.iv || !env.ct || !e2ee.scopeId || !e2ee.senderId || !e2ee.userId) {
      return null;
    }
    const identity = await readE2eeIdentity(e2ee.userId);
    if (!identity?.privateJwk || !identity?.publicKey) return null;

    const otherPub = env.senderPub === identity.publicKey
      ? env.recipientPub
      : env.recipientPub === identity.publicKey
        ? env.senderPub
        : null;
    if (!otherPub) return null;

    const [myPrivateKey, peerPublicKey] = await Promise.all([
      crypto.subtle.importKey('jwk', identity.privateJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']),
      crypto.subtle.importKey('raw', urlBase64ToUint8Array(otherPub), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
    ]);
    const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: peerPublicKey }, myPrivateKey, 256);
    const hkdfBase = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
    const convKey = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: textEncoder.encode('hakoware-e2ee-v1'),
        info: textEncoder.encode(`conv:${String(e2ee.scopeId)}`)
      },
      hkdfBase,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBytes = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: urlBase64ToUint8Array(env.iv),
        additionalData: textEncoder.encode(`${String(e2ee.scopeId)}:${String(e2ee.senderId)}`)
      },
      convKey,
      urlBase64ToUint8Array(env.ct)
    );
    const text = textDecoder.decode(plainBytes).trim();
    if (!text) return null;
    return e2ee.kind === 'IMAGE' ? `Photo: ${text.slice(0, 140)}` : text.slice(0, 160);
  } catch {
    return null;
  }
};

const displayPushNotification = async (payload) => {
  const options = {
    body: payload.body,
    icon: '/pwa-192.png',
    badge: '/push-badge-v2.png',
    tag: payload.tag,
    renotify: true,
    silent: false,
    vibrate: [140, 60, 140],
    timestamp: payload.sentAt,
    data: { url: payload.url }
  };
  try {
    await self.registration.showNotification(payload.title, options);
  } catch {
    await self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192.png',
      data: { url: payload.url }
    });
  }
};

self.addEventListener('push', (event) => {
  const now = Date.now();
  let payload = {
    title: 'Hakoware',
    body: 'You have a new message.',
    url: '/',
    tag: `hakoware-msg-${now}`,
    badgeCount: null,
    sentAt: now,
    e2ee: null
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' && parsed.body ? parsed.body : payload.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') ? parsed.url : '/',
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
          badgeCount: Number.isInteger(parsed.badgeCount) && parsed.badgeCount >= 0 ? parsed.badgeCount : null,
          sentAt: Number.isFinite(parsed.sentAt) && parsed.sentAt > 0 ? parsed.sentAt : now,
          e2ee: parsed.e2ee && typeof parsed.e2ee === 'object' ? parsed.e2ee : null
        };
      }
    }
  } catch {
    try {
      const text = event.data?.text?.();
      if (text) payload.body = text.slice(0, 200);
    } catch {
      /* Use fallback payload. */
    }
  }

  event.waitUntil((async () => {
    if (payload.e2ee) {
      const decryptedBody = await decryptPushE2ee(payload.e2ee);
      if (decryptedBody) payload.body = decryptedBody;
    }
    await Promise.allSettled([
      displayPushNotification(payload),
      updateBadge(payload.badgeCount)
    ]);
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const meta = await readPushMeta();
      const oldSub = event.oldSubscription;
      const oldJson = oldSub && typeof oldSub.toJSON === 'function' ? oldSub.toJSON() : null;
      let nextSub = event.newSubscription || null;

      if (!nextSub && self.registration?.pushManager) {
        const appKey = oldSub?.options?.applicationServerKey
          || (meta.vapidPublicKey ? urlBase64ToUint8Array(meta.vapidPublicKey) : null);
        if (appKey) {
          nextSub = await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appKey
          });
        }
      }

      const nextJson = nextSub && typeof nextSub.toJSON === 'function' ? nextSub.toJSON() : null;
      if (meta.apiBase && oldJson?.endpoint && oldJson?.keys?.auth && nextJson?.endpoint && nextJson?.keys?.p256dh && nextJson?.keys?.auth) {
        await fetch(`${meta.apiBase}/api/push/rotate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            oldEndpoint: oldJson.endpoint,
            oldAuth: oldJson.keys.auth,
            subscription: nextJson
          })
        }).catch(() => {});
      }

      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin)) {
          client.postMessage({ type: 'HAKOWARE_PUSH_SUB_CHANGED' });
        }
      }
    } catch {
      /* Next app launch will re-sync subscription automatically. */
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = typeof event.notification?.data?.url === 'string' && event.notification.data.url.startsWith('/')
    ? event.notification.data.url
    : '/';
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      if (client.url.startsWith(self.location.origin)) {
        if ('navigate' in client) {
          try { await client.navigate(targetUrl); } catch { /* Best effort navigation. */ }
        }
        if ('focus' in client) return client.focus();
      }
    }
    if (self.clients.openWindow) {
      return self.clients.openWindow(targetUrl);
    }
    return undefined;
  })());
});
