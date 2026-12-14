const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { attachClient, consumeStreamTicket, issueStreamTicket } = require('../services/realtimeHub');

const ticketLimiter = createRateLimiter({
  name: 'stream-ticket',
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many live connection attempts. Please wait a moment.'
});

const streamConnectLimiter = createRateLimiter({
  name: 'stream-connect',
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many live stream requests. Please wait a moment.'
});

router.post('/ticket', auth, ticketLimiter, (req, res) => {
  const issued = issueStreamTicket(req.user.id);
  if (!issued) return res.status(401).json({ msg: 'Unauthorized' });
  return res.json(issued);
});

router.get('/', streamConnectLimiter, (req, res) => {
  const userId = consumeStreamTicket(req.query?.ticket);
  if (!userId) return res.status(401).json({ msg: 'Invalid or expired stream ticket' });
  return attachClient(userId, req, res);
});

module.exports = router;
