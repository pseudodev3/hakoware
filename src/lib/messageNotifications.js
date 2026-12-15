import { playGameSound } from './gameSounds.js';

export const MESSAGE_NOTIFICATION_TYPES = new Set([
  'CONTRACT_MESSAGE',
  'CONNECTION_MESSAGE',
  'VOICE_NOTE'
]);

const prefKey = (userId) => `hakoware:msg-alerts:${userId}`;
const overrides = new Map();
let chimeCtx = null;
let lastChimeAt = 0;

export const messageAlertsEnabled = (userId) => {
  if (!userId) return true;
  const key = prefKey(userId);
  if (overrides.has(key)) return overrides.get(key);
  try {
    return localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
};

export const setMessageAlertsEnabled = (userId, enabled) => {
  if (!userId) return;
  const key = prefKey(userId);
  try {
    localStorage.setItem(key, enabled ? 'on' : 'off');
    overrides.delete(key);
  } catch {
    overrides.set(key, Boolean(enabled));
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hakoware-msg-alerts-pref', { detail: { userId: String(userId), enabled: Boolean(enabled) } }));
  }
};

export const notificationFingerprint = (item) => {
  if (!item) return '';
  const id = String(item._id || item.id || '');
  const version = String(item.focusEventId || item.connectionRevision || item.createdAt || '');
  const body = item.e2eePreview?.envelope?.ct
    ? String(item.e2eePreview.envelope.ct)
    : String(item.message || '');
  return `${id}:${version}:${body}`;
};

export const parseMessageNotification = (item, fallbackTitle = 'New message') => {
  const raw = String(item?.message || '').trim();
  const colonIdx = raw.indexOf(': ');
  if (colonIdx > 0 && colonIdx <= 42) {
    return {
      sender: raw.slice(0, colonIdx).trim(),
      preview: raw.slice(colonIdx + 2).trim()
    };
  }
  return {
    sender: String(item?.title || fallbackTitle).trim(),
    preview: raw
  };
};

export const isViewingSameChat = (item, activeChat) => {
  if (!item || !activeChat) return false;
  if (activeChat.contractKey && item.contractKey && String(activeChat.contractKey) === String(item.contractKey)) {
    return true;
  }
  if (activeChat.connectionId && item.connectionId && String(activeChat.connectionId) === String(item.connectionId)) {
    return true;
  }
  return false;
};

export const detectNewMessageAlerts = (notifications, seenKeys, activeChat = null, isWindowFocused = true) => {
  const nextSeen = new Set(seenKeys || []);
  const alerts = [];
  const activeChatUpdated = [];

  for (const item of notifications || []) {
    if (!item || item.read || !MESSAGE_NOTIFICATION_TYPES.has(item.type)) continue;
    const fp = notificationFingerprint(item);
    if (!fp || nextSeen.has(fp)) continue;
    nextSeen.add(fp);

    if (isWindowFocused && isViewingSameChat(item, activeChat)) {
      activeChatUpdated.push(item);
    } else {
      alerts.push(item);
    }
  }

  // Cap memory growth cleanly
  while (nextSeen.size > 300) {
    const oldest = nextSeen.values().next().value;
    if (oldest === undefined) break;
    nextSeen.delete(oldest);
  }

  return { alerts, activeChatUpdated, nextSeen };
};

export const seedSeenMessageKeys = (notifications) => {
  const seen = new Set();
  for (const item of notifications || []) {
    if (!item || !MESSAGE_NOTIFICATION_TYPES.has(item.type)) continue;
    const fp = notificationFingerprint(item);
    if (fp) seen.add(fp);
  }
  return seen;
};

export const countUnreadMessageNotifications = (notifications) => (
  (notifications || []).filter((item) => item && !item.read && MESSAGE_NOTIFICATION_TYPES.has(item.type)).length
);

export const getBrowserNotificationPermission = () => {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return 'unsupported';
  }
  return window.Notification.permission || 'default';
};

export const requestBrowserNotificationPermission = async () => {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result || window.Notification.permission || 'default';
  } catch {
    return window.Notification.permission || 'default';
  }
};

const buildNotificationUrl = (item) => {
  if (item?.contractKey) {
    return item.focusEventId
      ? `/circle/${String(item.contractKey)}?view=home&event=${String(item.focusEventId)}`
      : `/circle/${String(item.contractKey)}?view=home`;
  }
  if (item?.connectionId) {
    return `/?view=contracts&section=connections&connection=${String(item.connectionId)}`;
  }
  return '/?view=contracts';
};

export const showBrowserMessageNotification = (item, { title, body, onOpen } = {}) => {
  if (getBrowserNotificationPermission() !== 'granted') return null;
  const tagBase = String(item?.contractKey || item?.connectionId || item?._id || item?.id || 'hakoware-msg');
  const tagSuffix = item?.focusEventId ? `-${String(item.focusEventId)}` : `-${Date.now()}`;
  const tag = `${tagBase}${tagSuffix}`.slice(0, 80);
  const safeTitle = title || 'Hakoware';
  const safeBody = body || '';

  try {
    const note = new window.Notification(safeTitle, {
      body: safeBody,
      icon: '/pwa-192.png',
      badge: '/push-badge-v2.png',
      tag,
      renotify: true
    });
    note.onclick = () => {
      try { window.focus(); } catch { /* Focus is best effort. */ }
      note.close();
      onOpen?.(item);
    };
    return note;
  } catch {
    // Android Chrome throws Illegal constructor on `new Notification()` and requires SW showNotification.
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const url = buildNotificationUrl(item);
      void (async () => {
        try {
          const reg = await navigator.serviceWorker.getRegistration('/')
            || await navigator.serviceWorker.getRegistration();
          if (!reg || typeof reg.showNotification !== 'function') return;
          await reg.showNotification(safeTitle, {
            body: safeBody,
            icon: '/pwa-192.png',
            badge: '/push-badge-v2.png',
            tag,
            renotify: true,
            silent: false,
            vibrate: [140, 60, 140],
            timestamp: Date.now(),
            data: { url }
          });
        } catch {
          /* Best effort Android service worker notification fallback. */
        }
      })();
    }
    return null;
  }
};

export const playMessageChime = (userId) => {
  const now = Date.now();
  if (now - lastChimeAt < 1200) return false;
  lastChimeAt = now;
  if (playGameSound('preview', userId)) return true;
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    if (!chimeCtx || chimeCtx.state === 'closed') chimeCtx = new AudioCtor();
    if (chimeCtx.state === 'suspended') {
      void chimeCtx.resume().catch(() => {});
    }
    if (chimeCtx.state !== 'running') return false;
    const t0 = chimeCtx.currentTime;
    const notes = [
      [587.33, 0, 0.11, 0.018],
      [880.0, 0.085, 0.15, 0.014]
    ];
    for (const [freq, delay, dur, vol] of notes) {
      const osc = chimeCtx.createOscillator();
      const gain = chimeCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0 + delay);
      gain.gain.setValueAtTime(0.0001, t0 + delay);
      gain.gain.linearRampToValueAtTime(vol, t0 + delay + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + dur);
      osc.connect(gain);
      gain.connect(chimeCtx.destination);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      osc.start(t0 + delay);
      osc.stop(t0 + delay + dur + 0.015);
    }
    return true;
  } catch {
    return false;
  }
};

export const syncUnreadDocumentBadge = (count) => {
  if (typeof document === 'undefined') return;
  const safeCount = Math.max(0, Number(count) || 0);
  const baseTitle = document.title.replace(/^\(\d+\+?\)\s+/, '');
  document.title = safeCount > 0 ? `(${safeCount > 99 ? '99+' : safeCount}) ${baseTitle}` : baseTitle;
  try {
    if (safeCount > 0 && typeof navigator?.setAppBadge === 'function') {
      void navigator.setAppBadge(safeCount).catch(() => {});
    } else if (safeCount === 0 && typeof navigator?.clearAppBadge === 'function') {
      void navigator.clearAppBadge().catch(() => {});
    }
  } catch {
    /* App badging is optional across browsers. */
  }
};
