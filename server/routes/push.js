const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { sendRouteError } = require('../services/httpError');
const {
  getPushPreferences,
  getVapidConfig,
  removeSubscription,
  rotateSubscription,
  savePushPreferences,
  saveSubscription,
  sendTestPush
} = require('../services/webPush');

const subLimiter = createRateLimiter({
  name: 'push-subscribe',
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many notification updates. Try again shortly.'
});

const testLimiter = createRateLimiter({
  name: 'push-test',
  windowMs: 10 * 60 * 1000,
  max: 6,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Give it a moment before sending another test notification.'
});

router.get('/public-key', auth, (_req, res) => {
  const { configured, publicKey } = getVapidConfig();
  return res.json({ configured, publicKey });
});

router.post('/subscribe', auth, subLimiter, async (req, res) => {
  try {
    return res.json(await saveSubscription(req.user.id, req.body));
  } catch (error) {
    return sendRouteError(res, error, 'Could not enable push notifications');
  }
});

router.post('/unsubscribe', auth, subLimiter, async (req, res) => {
  try {
    return res.json(await removeSubscription(req.user.id, req.body?.endpoint));
  } catch (error) {
    return sendRouteError(res, error, 'Could not disable push notifications');
  }
});

const rotateLimiter = createRateLimiter({
  name: 'push-rotate',
  windowMs: 10 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.ip,
  message: 'Too many push refresh attempts. Try again shortly.'
});

router.post('/rotate', rotateLimiter, async (req, res) => {
  try {
    return res.json(await rotateSubscription(req.body));
  } catch (error) {
    return sendRouteError(res, error, 'Could not refresh push subscription');
  }
});

router.get('/preferences', auth, async (req, res) => {
  try {
    return res.json(await getPushPreferences(req.user.id));
  } catch (error) {
    return sendRouteError(res, error, 'Could not load notification preferences');
  }
});

router.put('/preferences', auth, subLimiter, async (req, res) => {
  try {
    return res.json(await savePushPreferences(req.user.id, req.body));
  } catch (error) {
    return sendRouteError(res, error, 'Could not save notification preferences');
  }
});

router.post('/test', auth, testLimiter, async (req, res) => {
  try {
    return res.json(await sendTestPush(req.user.id, { endpoint: req.body?.endpoint }));
  } catch (error) {
    return sendRouteError(res, error, 'Could not send a test notification');
  }
});

module.exports = router;
