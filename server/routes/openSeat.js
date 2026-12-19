const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const {
  getOpenSeatState,
  openUserSeat,
  closeUserSeat,
  joinFriendSeat
} = require('../services/openSeat');

const openSeatWriteLimiter = createRateLimiter({
  name: 'open-seat-write',
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many table updates. Try again in a moment.'
});

const handleError = (res, err, fallback) => {
  const status = err?.status || 500;
  if (status >= 500) console.error('Open seat error:', err.message);
  return res.status(status).json({ msg: status < 500 ? err.message : fallback });
};

router.get('/', auth, async (req, res) => {
  try {
    const state = await getOpenSeatState(req.user.id);
    return res.json(state);
  } catch (err) {
    return handleError(res, err, 'Could not load who is at the table.');
  }
});

router.post('/', auth, openSeatWriteLimiter, async (req, res) => {
  try {
    const state = await openUserSeat(req.user.id, req.body || {});
    return res.json(state);
  } catch (err) {
    return handleError(res, err, 'Could not open your seat right now.');
  }
});

router.delete('/', auth, openSeatWriteLimiter, async (req, res) => {
  try {
    const state = await closeUserSeat(req.user.id);
    return res.json(state);
  } catch (err) {
    return handleError(res, err, 'Could not clear your seat right now.');
  }
});

router.post('/join/:friendshipId', auth, openSeatWriteLimiter, async (req, res) => {
  try {
    const result = await joinFriendSeat(req.user.id, req.params.friendshipId);
    return res.json(result);
  } catch (err) {
    return handleError(res, err, 'Could not pull up a chair right now.');
  }
});

module.exports = router;
