import { API_BASE_URL, api } from './api.js';
import {
  getBrowserNotificationPermission,
  messageAlertsEnabled,
  requestBrowserNotificationPermission,
  setMessageAlertsEnabled
} from './messageNotifications.js';

const SW_URL = '/sw.js';
const SW_READY_TIMEOUT_MS = 7000;

let syncedUserKey = null;
let syncInFlight = null;

export const isPushSupported = () => (
  typeof window !== 'undefined'
  && typeof navigator !== 'undefined'
  && 'serviceWorker' in navigator
  && 'PushManager' in window
  && 'Notification' in window
);

export const isStandalonePwa = () => (
  typeof window !== 'undefined'
  && Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches
    || window.navigator?.standalone === true
  )
);

export const urlBase64ToUint8Array = (base64String) => {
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

const keysMatch = (existingKeyBuffer, expectedBytes) => {
  if (!existingKeyBuffer || !expectedBytes) return false;
  try {
    const existingBytes = new Uint8Array(existingKeyBuffer);
    if (existingBytes.length !== expectedBytes.length) return false;
    for (let i = 0; i < existingBytes.length; i += 1) {
      if (existingBytes[i] !== expectedBytes[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
};

const emitPushStateChange = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('hakoware-push-state'));
  }
};

const postPushConfigToSw = (reg, extra = {}) => {
  try {
    const worker = reg?.active || reg?.waiting || reg?.installing || navigator.serviceWorker?.controller;
    if (!worker || typeof worker.postMessage !== 'function') return;
    worker.postMessage({
      type: 'HAKOWARE_PUSH_CONFIG',
      apiBase: API_BASE_URL,
      ...extra
    });
  } catch {
    /* Best effort worker sync. */
  }
};

export const syncAppBadge = (unreadCount = 0) => {
  if (typeof navigator === 'undefined') return;
  try {
    const count = Number(unreadCount) || 0;
    if (count > 0 && typeof navigator.setAppBadge === 'function') {
      void navigator.setAppBadge(Math.min(count, 99)).catch(() => {});
    } else if (count <= 0 && typeof navigator.clearAppBadge === 'function') {
      void navigator.clearAppBadge().catch(() => {});
    }
  } catch {
    /* Badge API is optional. */
  }
};

export const registerPushServiceWorker = async () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.register(SW_URL, { scope: '/' });
    postPushConfigToSw(reg);
    return reg;
  } catch {
    return null;
  }
};

const waitForActiveRegistration = async () => {
  const registered = await registerPushServiceWorker();
  const ready = await Promise.race([
    navigator.serviceWorker.ready.catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), SW_READY_TIMEOUT_MS))
  ]);
  const reg = ready || registered;
  if (!reg || !reg.pushManager) {
    throw new Error('Service worker is not ready on this device yet. Reopen the app and try again.');
  }
  return reg;
};

export const getDevicePushState = async () => {
  const permission = getBrowserNotificationPermission();
  const supported = isPushSupported();
  if (!supported) {
    return { supported: false, permission, subscribed: false, endpoint: null };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
      || await navigator.serviceWorker.getRegistration();
    if (!reg?.pushManager) {
      return { supported: true, permission, subscribed: false, endpoint: null };
    }
    const sub = await reg.pushManager.getSubscription();
    return {
      supported: true,
      permission,
      subscribed: Boolean(sub?.endpoint),
      endpoint: sub?.endpoint || null
    };
  } catch {
    return { supported: true, permission, subscribed: false, endpoint: null };
  }
};

const ensureServerSubscription = async () => {
  const keyData = await api.get('/push/public-key');
  if (!keyData?.configured || !keyData?.publicKey) {
    throw new Error('Push notifications are not configured on this server yet.');
  }
  const applicationServerKey = urlBase64ToUint8Array(keyData.publicKey);
  const reg = await waitForActiveRegistration();
  postPushConfigToSw(reg, { vapidPublicKey: keyData.publicKey });
  let sub = await reg.pushManager.getSubscription();

  if (sub && sub.options?.applicationServerKey && !keysMatch(sub.options.applicationServerKey, applicationServerKey)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey
    });
  }

  const serialized = typeof sub.toJSON === 'function' ? sub.toJSON() : null;
  if (!serialized?.endpoint || !serialized?.keys?.p256dh || !serialized?.keys?.auth) {
    throw new Error('This browser could not create a push subscription.');
  }
  await api.post('/push/subscribe', { subscription: serialized });
  return sub;
};

export const subscribeDeviceForPush = async (userId) => {
  // On iOS Safari PWA, requestPermission MUST happen inside the user click gesture
  // before any async network calls, otherwise WebKit silently ignores the prompt.
  let permission = getBrowserNotificationPermission();
  if (permission === 'unsupported') {
    return { ok: false, reason: 'unsupported', permission: 'unsupported', subscribed: false };
  }
  if (permission === 'default') {
    permission = await requestBrowserNotificationPermission();
  }
  if (permission !== 'granted') {
    emitPushStateChange();
    return {
      ok: false,
      reason: permission === 'denied' ? 'denied' : 'dismissed',
      permission,
      subscribed: false
    };
  }

  setMessageAlertsEnabled(userId, true);

  if (!isPushSupported()) {
    emitPushStateChange();
    return { ok: true, subscribed: false, browserOnly: true, permission: 'granted' };
  }

  const sub = await ensureServerSubscription();
  syncedUserKey = String(userId || '');
  emitPushStateChange();
  return { ok: true, subscribed: true, browserOnly: false, permission: 'granted', endpoint: sub.endpoint };
};

export const unsubscribeDeviceFromPush = async () => {
  syncedUserKey = null;
  if (!isPushSupported()) {
    emitPushStateChange();
    return { ok: true };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
      || await navigator.serviceWorker.getRegistration();
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
    if (sub?.endpoint) {
      await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } finally {
    emitPushStateChange();
  }
  return { ok: true };
};

export const unsubscribePushOnLogout = (token) => {
  syncedUserKey = null;
  if (!token || !isPushSupported()) return;
  void (async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/')
        || await navigator.serviceWorker.getRegistration();
      const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
      if (!sub?.endpoint) return;
      await fetch(`${API_BASE_URL}/api/push/unsubscribe`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        body: JSON.stringify({ endpoint: sub.endpoint })
      }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    } catch {
      /* Logout cleanup is best effort. */
    }
  })();
};

export const syncExistingPushSubscription = async (userId, { force = false } = {}) => {
  const key = String(userId || '');
  if (!key || !messageAlertsEnabled(key) || !isPushSupported()) return false;
  if (getBrowserNotificationPermission() !== 'granted') return false;
  if (!force && syncedUserKey === key) return true;
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      await ensureServerSubscription();
      syncedUserKey = key;
      emitPushStateChange();
      return true;
    } catch {
      return false;
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
};

export const sendTestPushNotification = async () => {
  let endpoint = null;
  if (isPushSupported()) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/')
        || await navigator.serviceWorker.getRegistration();
      const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
      endpoint = sub?.endpoint || null;
    } catch {
      endpoint = null;
    }
  }
  return api.post('/push/test', endpoint ? { endpoint } : {});
};
