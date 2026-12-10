const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { sendRouteError } = require('../services/httpError');
const {
  getStrangerTable,
  enterStrangerTable,
  sendStrangerMessage,
  keepStrangerAtTable,
  leaveStrangerTable
} = require('../services/strangerTable');

const limiter = createRateLimiter({
  name: 'stranger-table',
  windowMs: 60 * 1000,
  max: 45,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Take a breath — try again in a moment.'
});

router.get('/', auth, async (req, res) => {
  try { return res.json(await getStrangerTable(req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not check the table'); }
});

router.post('/enter', auth, limiter, async (req, res) => {
  try { return res.json(await enterStrangerTable(req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not sit at the table'); }
});

router.post('/message', auth, limiter, async (req, res) => {
  try { return res.json(await sendStrangerMessage(req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not send message'); }
});

router.post('/keep', auth, limiter, async (req, res) => {
  try { return res.json(await keepStrangerAtTable(req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not save this seat'); }
});

router.post('/leave', auth, limiter, async (req, res) => {
  try { return res.json(await leaveStrangerTable(req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not leave the table'); }
});

module.exports = router;
