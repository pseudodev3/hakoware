const crypto = require('crypto');
const ipaddr = require('ipaddr.js');
const User = require('../models/User');
const Notification = require('../models/Notification');

let webpush = null;
try {
  webpush = require('web-push');
} catch {
  webpush = null;
}

const MAX_SUBSCRIPTIONS_PER_USER = 8;
const PUSH_TTL_SECONDS = 7 * 24 * 60 * 60;
const BASE64URL_RE = /^[A-Za-z0-9_-]{12,256}$/;
const ALLOWED_PUSH_HOST_PATTERNS = Object.freeze([
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^[a-z0-9-]+\.push\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^[a-z0-9-]+\.push\.samsungosp\.com$/
]);
let vapidInitialized = false;

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};

const getVapidConfig = () => {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || 'mailto:hakoware265@gmail.com').trim();
  const configured = Boolean(webpush && publicKey && privateKey && subject);
  return { configured, publicKey: configured ? publicKey : null, privateKey, subject };
};

const ensureVapid = () => {
  const cfg = getVapidConfig();
  if (!cfg.configured) return null;
  if (!vapidInitialized) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidInitialized = true;
  }
  return cfg;
};

const isSafePushEndpoint = (raw) => {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password || parsed.port) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (ipaddr.isValid(bareHost)) return false;
  return ALLOWED_PUSH_HOST_PATTERNS.some((pattern) => pattern.test(host));
};

const normalizeSubscription = (body = {}) => {
  const sub = body?.subscription || body;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!isSafePushEndpoint(endpoint)) fail(400, 'Invalid push subscription endpoint.');
  if (!BASE64URL_RE.test(p256dh) || !BASE64URL_RE.test(auth)) {
    fail(400, 'Invalid push subscription keys.');
  }
  return { endpoint, keys: { p256dh, auth } };
};

const safeEqualText = (left, right) => {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
};

const pushHostOf = (endpoint) => {
  try {
    return new URL(String(endpoint || '')).hostname.toLowerCase();
  } catch {
    return 'unknown';
  }
};

const shouldPrunePushError = (status, bodySnippet = '') => {
  if (status === 404 || status === 410) return true;
  if ((status === 400 || status === 403) && /VapidPkHashMismatch|InvalidRegistration|NotRegistered|BadJwtToken/i.test(bodySnippet)) {
    return true;
  }
  return false;
};

const buildPushPayload = ({ title, body, url = '/', tag = 'hakoware-msg', badgeCount = null, sentAt = null, e2eePush = null } = {}) => {
  const payload = {
    title: String(title || 'Hakoware').slice(0, 80),
    body: String(body || 'You have a new message.').slice(0, 200),
    url: typeof url === 'string' && url.startsWith('/') ? url.slice(0, 240) : '/',
    tag: String(tag || 'hakoware-msg').slice(0, 80),
    sentAt: Number.isFinite(sentAt) && sentAt > 0 ? sentAt : Date.now()
  };
  if (Number.isInteger(badgeCount) && badgeCount >= 0) {
    payload.badgeCount = Math.min(badgeCount, 99);
  }
  if (
    e2eePush?.envelope?.ct
    && e2eePush.envelope.ct.length <= 2400
    && e2eePush.scopeId
    && e2eePush.senderId
    && e2eePush.userId
  ) {
    const withE2ee = {
      ...payload,
      e2ee: {
        envelope: e2eePush.envelope,
        scopeId: String(e2eePush.scopeId),
        senderId: String(e2eePush.senderId),
        userId: String(e2eePush.userId),
        kind: String(e2eePush.kind || 'TEXT')
      }
    };
    const serialized = JSON.stringify(withE2ee);
    if (Buffer.byteLength(serialized, 'utf8') <= 3600) {
      return serialized;
    }
  }
  return JSON.stringify(payload);
};

const buildNotificationPush = (notification = {}) => {
  const type = String(notification?.type || '');
  let url = '/?view=contracts';
  let tag = `notif-${type.toLowerCase() || 'general'}`;

  if (notification?.friendshipId) {
    const { publicKey } = require('./clientViews');
    const key = publicKey(notification.friendshipId, 'contract');
    url = notification.contractEventId
      ? `/circle/${key}?view=home&event=${String(notification.contractEventId)}`
      : `/circle/${key}?view=home`;
    tag = `duo-${String(notification.friendshipId)}`;
  } else if (notification?.connectionId) {
    url = `/?view=contracts&section=connections&connection=${String(notification.connectionId)}`;
    tag = `conn-${String(notification.connectionId)}`;
  } else if (notification?.duelId || type.startsWith('DUEL_') || type.startsWith('BOUNTY_') || type === 'CARD_TRADE') {
    url = '/?view=arena';
    tag = notification?.duelId ? `duel-${String(notification.duelId)}` : tag;
  } else if (type === 'COSMETIC_GIFT') {
    url = '/?view=you';
  }

  return {
    title: String(notification?.title || 'Hakoware').slice(0, 80),
    body: String(notification?.message || 'Open Hakoware to see what happened.').slice(0, 200),
    url,
    tag
  };
};

const rotateSubscription = async (body = {}) => {
  const oldEndpoint = typeof body?.oldEndpoint === 'string' ? body.oldEndpoint.trim() : '';
  const oldAuth = typeof body?.oldAuth === 'string' ? body.oldAuth.trim() : '';
  if (!isSafePushEndpoint(oldEndpoint) || !BASE64URL_RE.test(oldAuth)) {
    fail(400, 'Invalid previous push subscription.');
  }
  const normalized = normalizeSubscription(body);
  const user = await User.findOne({ 'pushSubscriptions.endpoint': oldEndpoint }).select('+pushSubscriptions');
  if (!user) return { success: false, rotated: false };

  const existing = Array.isArray(user.pushSubscriptions) ? user.pushSubscriptions : [];
  const matched = existing.find((item) => item && item.endpoint === oldEndpoint && safeEqualText(item.keys?.auth, oldAuth));
  if (!matched) return { success: false, rotated: false };

  const now = new Date();
  const filtered = existing.filter((item) => item && item.endpoint !== oldEndpoint && item.endpoint !== normalized.endpoint);
  filtered.push({
    endpoint: normalized.endpoint,
    keys: normalized.keys,
    createdAt: matched.createdAt || now,
    updatedAt: now
  });
  user.pushSubscriptions = filtered.slice(-MAX_SUBSCRIPTIONS_PER_USER);
  await user.save();
  return { success: true, rotated: true };
};

const saveSubscription = async (userId, body) => {
  const normalized = normalizeSubscription(body);
  const now = new Date();
  const user = await User.findById(userId).select('+pushSubscriptions');
  if (!user) fail(404, 'Account not found.');

  const existing = Array.isArray(user.pushSubscriptions) ? user.pushSubscriptions : [];
  const filtered = existing.filter((item) => item && item.endpoint !== normalized.endpoint);
  filtered.push({
    endpoint: normalized.endpoint,
    keys: normalized.keys,
    createdAt: now,
    updatedAt: now
  });
  user.pushSubscriptions = filtered.slice(-MAX_SUBSCRIPTIONS_PER_USER);
  await user.save();

  return { success: true, count: user.pushSubscriptions.length };
};

const removeSubscription = async (userId, endpoint = null) => {
  const cleanEndpoint = typeof endpoint === 'string' ? endpoint.trim() : '';
  if (cleanEndpoint) {
    await User.updateOne(
      { _id: userId },
      { $pull: { pushSubscriptions: { endpoint: cleanEndpoint } } }
    );
  } else {
    await User.updateOne({ _id: userId }, { $set: { pushSubscriptions: [] } });
  }
  return { success: true };
};

const normalizeQuietHours = (raw = {}) => {
  const enabled = Boolean(raw?.enabled);
  const startHour = Number.isInteger(Number(raw?.startHour)) ? Math.max(0, Math.min(23, Number(raw.startHour))) : 22;
  const endHour = Number.isInteger(Number(raw?.endHour)) ? Math.max(0, Math.min(23, Number(raw.endHour))) : 8;
  const tzOffsetMinutes = Number.isFinite(Number(raw?.tzOffsetMinutes))
    ? Math.max(-840, Math.min(840, Math.round(Number(raw.tzOffsetMinutes))))
    : 0;
  return { enabled, startHour, endHour, tzOffsetMinutes };
};

const isInQuietHours = (quietHours, now = new Date()) => {
  if (!quietHours?.enabled) return false;
  const { startHour, endHour, tzOffsetMinutes } = normalizeQuietHours(quietHours);
  if (startHour === endHour) return false;
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const localMinutes = ((utcMinutes - tzOffsetMinutes) % 1440 + 1440) % 1440;
  const localHour = Math.floor(localMinutes / 60);
  if (startHour < endHour) {
    return localHour >= startHour && localHour < endHour;
  }
  return localHour >= startHour || localHour < endHour;
};

const getPushPreferences = async (userId) => {
  const user = await User.findById(userId).select('+quietHours').lean();
  if (!user) fail(404, 'Account not found.');
  return { quietHours: normalizeQuietHours(user.quietHours || {}) };
};

const savePushPreferences = async (userId, body = {}) => {
  const next = normalizeQuietHours(body?.quietHours || body);
  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { quietHours: next } },
    { returnDocument: 'after' }
  ).select('+quietHours').lean();
  if (!user) fail(404, 'Account not found.');
  return { quietHours: normalizeQuietHours(user.quietHours || next) };
};

const sendPushToUser = async (userId, message = {}, options = {}) => {
  if (!ensureVapid() || !userId) return { sent: 0, failed: 0, total: 0, deliveries: [], skipped: true };
  if (options?.muted) return { sent: 0, failed: 0, total: 0, deliveries: [], skipped: true, reason: 'muted' };
  try {
    const [user, unreadCount] = await Promise.all([
      User.findById(userId).select('+pushSubscriptions +quietHours').lean(),
      Notification.countDocuments({ toUserId: userId, read: false, type: { $ne: 'CONTRACT_INVITE' } }).catch(() => null)
    ]);
    if (!options?.bypassQuietHours && isInQuietHours(user?.quietHours)) {
      return { sent: 0, failed: 0, total: 0, deliveries: [], skipped: true, reason: 'quiet_hours' };
    }
    const subs = Array.isArray(user?.pushSubscriptions) ? user.pushSubscriptions : [];
    if (!subs.length) return { sent: 0, failed: 0, total: 0, deliveries: [] };

    const targetEndpoint = typeof options?.targetEndpoint === 'string' && options.targetEndpoint.trim()
      ? options.targetEndpoint.trim()
      : null;
    const badgeCount = Number.isInteger(message?.badgeCount)
      ? message.badgeCount
      : Number.isInteger(unreadCount)
        ? Math.max(unreadCount, 1)
        : 1;
    const payload = buildPushPayload({ ...message, badgeCount });
    const expiredEndpoints = [];
    const deliveries = [];
    let sent = 0;
    let failed = 0;
    let currentDeviceDelivered = targetEndpoint ? false : null;
    let currentDeviceStatus = null;
    let currentDeviceFound = false;

    await Promise.allSettled(subs.map(async (sub) => {
      const host = pushHostOf(sub?.endpoint);
      const isTarget = Boolean(targetEndpoint && sub?.endpoint === targetEndpoint);
      if (isTarget) currentDeviceFound = true;

      if (!isSafePushEndpoint(sub?.endpoint)) {
        if (sub?.endpoint) expiredEndpoints.push(sub.endpoint);
        failed += 1;
        deliveries.push({ host, ok: false, status: 400 });
        if (isTarget) currentDeviceStatus = 400;
        return;
      }
      try {
        const response = await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
          { TTL: PUSH_TTL_SECONDS, urgency: 'high' }
        );
        const status = Number(response?.statusCode) || 201;
        sent += 1;
        deliveries.push({ host, ok: true, status });
        if (isTarget) {
          currentDeviceDelivered = true;
          currentDeviceStatus = status;
        }
      } catch (error) {
        const status = Number(error?.statusCode || error?.status) || 0;
        const bodySnippet = typeof error?.body === 'string'
          ? error.body.replace(/\s+/g, ' ').trim().slice(0, 140)
          : '';
        failed += 1;
        deliveries.push({ host, ok: false, status });
        if (isTarget) currentDeviceStatus = status;

        if (shouldPrunePushError(status, bodySnippet)) {
          expiredEndpoints.push(sub.endpoint);
        }
        if (status !== 404 && status !== 410) {
          console.warn(
            `Web push failed [host=${host} status=${status || 'ERR'}]: ${bodySnippet || error?.message || 'Unknown error'}`
          );
        }
      }
    }));

    if (expiredEndpoints.length) {
      await User.updateOne(
        { _id: userId },
        { $pull: { pushSubscriptions: { endpoint: { $in: expiredEndpoints } } } }
      ).catch(() => {});
    }
    return {
      sent,
      failed,
      total: subs.length,
      pruned: expiredEndpoints.length,
      deliveries,
      currentDeviceFound: targetEndpoint ? currentDeviceFound : null,
      currentDeviceDelivered,
      currentDeviceStatus
    };
  } catch (error) {
    console.warn('Web push delivery failed:', error.message);
    return { sent: 0, failed: 0, total: 0, deliveries: [], error: error.message };
  }
};

const sendTestPush = async (userId, { endpoint } = {}) => {
  if (!ensureVapid()) fail(503, 'Push notifications are not configured on this server yet.');
  const targetEndpoint = typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : null;
  const result = await sendPushToUser(
    userId,
    {
      title: 'Hakoware',
      body: 'Push notifications are working on this device.',
      url: '/?view=settings',
      tag: `hakoware-test-${Date.now()}`
    },
    { targetEndpoint, bypassQuietHours: true }
  );

  if (targetEndpoint && result.currentDeviceDelivered === false) {
    if (!result.currentDeviceFound) {
      fail(409, 'This device is not registered for push yet. Tap Enable alerts again.');
    }
    const statusHint = result.currentDeviceStatus ? ` (status ${result.currentDeviceStatus})` : '';
    fail(409, `Push delivery failed for this device${statusHint}. Tap Enable alerts again to refresh.`);
  }
  if (!result.sent) {
    fail(409, 'No active push subscription found on this device. Tap Enable alerts again.');
  }
  return {
    success: true,
    sent: result.sent,
    failed: result.failed,
    total: result.total,
    currentDeviceDelivered: result.currentDeviceDelivered,
    deliveries: result.deliveries
  };
};

module.exports = {
  PUSH_TTL_SECONDS,
  getVapidConfig,
  isSafePushEndpoint,
  normalizeSubscription,
  buildPushPayload,
  buildNotificationPush,
  saveSubscription,
  rotateSubscription,
  removeSubscription,
  isInQuietHours,
  normalizeQuietHours,
  getPushPreferences,
  savePushPreferences,
  sendPushToUser,
  sendTestPush
};
