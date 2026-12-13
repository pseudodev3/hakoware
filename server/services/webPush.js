const ipaddr = require('ipaddr.js');
const User = require('../models/User');

let webpush = null;
try {
  webpush = require('web-push');
} catch {
  webpush = null;
}

const MAX_SUBSCRIPTIONS_PER_USER = 8;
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

const buildPushPayload = ({ title, body, url = '/', tag = 'hakoware-msg' } = {}) => JSON.stringify({
  title: String(title || 'Hakoware').slice(0, 80),
  body: String(body || 'You have a new message.').slice(0, 200),
  url: typeof url === 'string' && url.startsWith('/') ? url.slice(0, 240) : '/',
  tag: String(tag || 'hakoware-msg').slice(0, 80)
});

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

const sendPushToUser = async (userId, message = {}) => {
  if (!ensureVapid() || !userId) return { sent: 0, skipped: true };
  try {
    const user = await User.findById(userId).select('+pushSubscriptions').lean();
    const subs = Array.isArray(user?.pushSubscriptions) ? user.pushSubscriptions : [];
    if (!subs.length) return { sent: 0 };

    const payload = buildPushPayload(message);
    const expiredEndpoints = [];
    let sent = 0;

    await Promise.allSettled(subs.map(async (sub) => {
      if (!isSafePushEndpoint(sub?.endpoint)) {
        if (sub?.endpoint) expiredEndpoints.push(sub.endpoint);
        return;
      }
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
          { TTL: 86400, urgency: 'high' }
        );
        sent += 1;
      } catch (error) {
        const status = Number(error?.statusCode || error?.status);
        if (status === 404 || status === 410) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    }));

    if (expiredEndpoints.length) {
      await User.updateOne(
        { _id: userId },
        { $pull: { pushSubscriptions: { endpoint: { $in: expiredEndpoints } } } }
      ).catch(() => {});
    }
    return { sent, pruned: expiredEndpoints.length };
  } catch (error) {
    console.warn('Web push delivery failed:', error.message);
    return { sent: 0, error: error.message };
  }
};

const sendTestPush = async (userId) => {
  if (!ensureVapid()) fail(503, 'Push notifications are not configured on this server yet.');
  const result = await sendPushToUser(userId, {
    title: 'Hakoware',
    body: 'Push notifications are working on this device.',
    url: '/?view=you',
    tag: 'hakoware-test'
  });
  if (!result.sent) {
    fail(409, 'No active push subscription found on this device. Tap Enable alerts again.');
  }
  return { success: true, sent: result.sent };
};

module.exports = {
  getVapidConfig,
  isSafePushEndpoint,
  normalizeSubscription,
  buildPushPayload,
  saveSubscription,
  removeSubscription,
  sendPushToUser,
  sendTestPush
};
