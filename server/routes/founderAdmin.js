const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const founder = require('../middleware/founder');
const { createRateLimiter } = require('../middleware/rateLimit');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const AuraTransaction = require('../models/AuraTransaction');
const Notification = require('../models/Notification');
const cosmeticCatalog = require('../config/cosmetics.json');
const { closeUserStreams, publishToUser } = require('../services/realtimeHub');
const { sendPushToUser } = require('../services/webPushService');

router.use(auth, founder);

const adminWriteLimiter = createRateLimiter({
  name: 'founder-admin-write',
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many admin actions. Try again in a moment.'
});

const broadcastLimiter = createRateLimiter({
  name: 'founder-broadcast',
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Broadcast limit reached. Wait before sending another announcement.'
});

const MAX_REFILL_STEP = 1000000;
const MAX_AURA_CAP = 10000000;
const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cleanText = (value, max) => String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

const founderSummary = async (founderId) => {
  const [account, staleTestAccounts] = await Promise.all([
    User.findById(founderId).select('displayName username email auraBalance +cosmeticUnlocks').lean(),
    User.countDocuments({ isTestAccount: true })
  ]);
  if (!account) return null;
  const unlocks = new Set(account.cosmeticUnlocks || []);
  const individuals = cosmeticCatalog.packs.filter((p) => !p.bundle);
  const ownedEditionCount = individuals.filter((p) => p.grants.every((g) => unlocks.has(g))).length;
  return {
    _id: account._id,
    displayName: account.displayName,
    username: account.username || null,
    auraBalance: Number(account.auraBalance) || 0,
    ownedEditionCount,
    totalEditionCount: individuals.length,
    staleTestAccounts
  };
};

router.get('/me', async (req, res) => {
  try {
    const me = await founderSummary(req.founder._id);
    if (!me) return res.status(404).json({ msg: 'Founder account not found' });
    return res.json(me);
  } catch (err) {
    console.error('Founder summary failed:', err.message);
    return res.status(500).json({ msg: 'Could not load founder summary' });
  }
});

// Self-only Aura refill for the authenticated official founder account.
router.post('/aura-refill', adminWriteLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    if ('userId' in body || 'targetUserId' in body || 'username' in body) {
      return res.status(400).json({ msg: 'Aura refill applies only to your own official founder account.' });
    }
    const mode = body.mode === 'set' ? 'set' : 'add';
    const rawAmount = Number(body.amount);
    if (!Number.isInteger(rawAmount)) {
      return res.status(400).json({ msg: 'Enter a whole number Aura amount.' });
    }
    if (mode === 'add' && (rawAmount < 1 || rawAmount > MAX_REFILL_STEP)) {
      return res.status(400).json({ msg: `Enter between 1 and ${MAX_REFILL_STEP.toLocaleString()} Aura to add.` });
    }
    if (mode === 'set' && (rawAmount < 0 || rawAmount > MAX_AURA_CAP)) {
      return res.status(400).json({ msg: `Enter a balance between 0 and ${MAX_AURA_CAP.toLocaleString()} Aura.` });
    }

    const account = await User.findById(req.founder._id).select('auraBalance email isTestAccount');
    if (!account || account.isTestAccount || !founder.isFounderEmail(account.email)) {
      return res.status(403).json({ msg: 'Founder access only' });
    }

    const previous = Number(account.auraBalance) || 0;
    const nextBalance = mode === 'set'
      ? rawAmount
      : Math.min(MAX_AURA_CAP, previous + rawAmount);
    const delta = nextBalance - previous;

    account.auraBalance = nextBalance;
    await account.save();

    if (delta !== 0) {
      await AuraTransaction.create({
        userId: account._id,
        amount: delta,
        type: 'FOUNDER_REFILL',
        description: mode === 'set' ? 'Founder Aura balance set' : 'Founder Aura refill'
      }).catch(() => {});
    }

    return res.json({
      success: true,
      auraBalance: nextBalance,
      delta
    });
  } catch (err) {
    console.error('Founder Aura refill failed:', err.message);
    return res.status(500).json({ msg: 'Could not refill Aura right now.' });
  }
});

// One-click full style catalog unlock for the authenticated official founder account only.
router.post('/unlock-all-styles', adminWriteLimiter, async (req, res) => {
  try {
    const allGrants = [...new Set(cosmeticCatalog.packs.flatMap((pack) => pack.grants))];
    await User.updateOne(
      { _id: req.founder._id },
      {
        $addToSet: {
          cosmeticUnlocks: { $each: allGrants },
          earnedAvatarFrames: { $each: ['plain', 'linked', 'orbit', 'crown'] }
        },
        $set: { cosmeticWishlist: [] }
      }
    );
    return res.json({ success: true, me: await founderSummary(req.founder._id) });
  } catch (err) {
    console.error('Founder unlock styles failed:', err.message);
    return res.status(500).json({ msg: 'Could not unlock all styles right now.' });
  }
});

// User directory & search (real accounts only).
router.get('/users', async (req, res) => {
  try {
    const q = cleanText(req.query.q, 64);
    const limit = Math.max(1, Math.min(40, Number(req.query.limit) || 25));
    const filter = { isTestAccount: { $ne: true } };
    if (q) {
      const rx = new RegExp(escapeRegex(q.replace(/^@+/, '')), 'i');
      filter.$or = [{ username: rx }, { displayName: rx }, { email: rx }];
    }

    const users = await User.find(filter)
      .select('_id displayName username email auraBalance createdAt +productActivity +pushSubscriptions +suspendedAt +suspendedReason')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    const userIds = users.map((u) => u._id);
    const duoCounts = new Map();
    if (userIds.length) {
      const duos = await Friendship.find({
        status: 'ACTIVE',
        isTestData: { $ne: true },
        $or: [{ user1: { $in: userIds } }, { user2: { $in: userIds } }]
      }).select('user1 user2').lean();
      for (const duo of duos) {
        const a = String(duo.user1);
        const b = String(duo.user2);
        duoCounts.set(a, (duoCounts.get(a) || 0) + 1);
        duoCounts.set(b, (duoCounts.get(b) || 0) + 1);
      }
    }

    return res.json({
      users: users.map((u) => ({
        _id: u._id,
        displayName: u.displayName,
        username: u.username || null,
        email: u.email,
        auraBalance: Number(u.auraBalance) || 0,
        createdAt: u.createdAt,
        lastActiveAt: u.productActivity?.lastSeenAt || null,
        pushDevices: Array.isArray(u.pushSubscriptions) ? u.pushSubscriptions.length : 0,
        duoCount: duoCounts.get(String(u._id)) || 0,
        suspendedAt: u.suspendedAt || null,
        suspendedReason: u.suspendedReason || '',
        isFounder: founder.isFounderEmail(u.email)
      }))
    });
  } catch (err) {
    console.error('Founder user list failed:', err.message);
    return res.status(500).json({ msg: 'Could not load users.' });
  }
});

router.post('/users/:id/suspend', adminWriteLimiter, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ msg: 'User not found' });
    const target = await User.findById(req.params.id).select('_id email username authVersion +suspendedAt +suspendedReason');
    if (!target) return res.status(404).json({ msg: 'User not found' });
    if (founder.isFounderEmail(target.email) || String(target._id) === String(req.founder._id)) {
      return res.status(403).json({ msg: 'Founder accounts cannot be suspended.' });
    }

    const suspended = Boolean(req.body?.suspended);
    const reason = cleanText(req.body?.reason, 200);
    if (suspended) {
      target.suspendedAt = new Date();
      target.suspendedReason = reason;
      target.authVersion = (Number(target.authVersion) || 0) + 1;
      await target.save();
      closeUserStreams(target._id);
    } else {
      target.suspendedAt = null;
      target.suspendedReason = '';
      await target.save();
    }

    return res.json({
      success: true,
      suspendedAt: target.suspendedAt,
      suspendedReason: target.suspendedReason
    });
  } catch (err) {
    console.error('Founder suspend failed:', err.message);
    return res.status(500).json({ msg: 'Could not update account status.' });
  }
});

router.post('/users/:id/revoke-sessions', adminWriteLimiter, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ msg: 'User not found' });
    const target = await User.findById(req.params.id).select('_id email authVersion');
    if (!target) return res.status(404).json({ msg: 'User not found' });
    if (String(target._id) === String(req.founder._id)) {
      return res.status(400).json({ msg: 'Use Settings -> Change password to rotate your own sessions.' });
    }

    target.authVersion = (Number(target.authVersion) || 0) + 1;
    await target.save();
    closeUserStreams(target._id);

    return res.json({ success: true });
  } catch (err) {
    console.error('Founder revoke sessions failed:', err.message);
    return res.status(500).json({ msg: 'Could not sign out user sessions.' });
  }
});

router.post('/users/:id/notice', adminWriteLimiter, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ msg: 'User not found' });
    const title = cleanText(req.body?.title, 80) || 'Message from @hakoware';
    const message = cleanText(req.body?.message, 400);
    if (message.length < 2) return res.status(400).json({ msg: 'Enter a message to send.' });

    const target = await User.findById(req.params.id).select('_id isTestAccount');
    if (!target || target.isTestAccount) return res.status(404).json({ msg: 'User not found' });

    await Notification.create({
      toUserId: target._id,
      fromUserId: req.founder._id,
      type: 'OFFICIAL_NOTICE',
      title,
      message
    });
    publishToUser(target._id, 'notification:new', { type: 'OFFICIAL_NOTICE', title });
    void sendPushToUser(target._id, {
      title,
      body: message,
      url: '/',
      tag: `official-${Date.now()}`
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Founder direct notice failed:', err.message);
    return res.status(500).json({ msg: 'Could not send notice.' });
  }
});

router.post('/broadcast', broadcastLimiter, async (req, res) => {
  try {
    const title = cleanText(req.body?.title, 80) || 'Update from @hakoware';
    const message = cleanText(req.body?.message, 400);
    if (message.length < 4) return res.status(400).json({ msg: 'Enter an announcement message.' });

    const recipients = await User.find({
      isTestAccount: { $ne: true },
      suspendedAt: null,
      _id: { $ne: req.founder._id }
    }).select('_id').lean();

    if (recipients.length) {
      const docs = recipients.map((u) => ({
        toUserId: u._id,
        fromUserId: req.founder._id,
        type: 'OFFICIAL_NOTICE',
        title,
        message
      }));
      await Notification.insertMany(docs, { ordered: false });
      for (const u of recipients) {
        publishToUser(u._id, 'notification:new', { type: 'OFFICIAL_NOTICE', title });
      }
    }

    return res.json({ success: true, recipients: recipients.length });
  } catch (err) {
    console.error('Founder broadcast failed:', err.message);
    return res.status(500).json({ msg: 'Could not send announcement.' });
  }
});

router.delete('/cleanup-test-accounts', adminWriteLimiter, async (req, res) => {
  try {
    const testUsers = await User.find({ isTestAccount: true }).select('_id').lean();
    const ids = testUsers.map((u) => u._id);
    if (!ids.length) return res.json({ success: true, deletedPlayers: 0 });
    for (const id of ids) closeUserStreams(id);
    await Promise.all([
      Friendship.deleteMany({ $or: [{ isTestData: true }, { user1: { $in: ids } }, { user2: { $in: ids } }] }),
      AuraTransaction.deleteMany({ userId: { $in: ids } }),
      Notification.deleteMany({ $or: [{ toUserId: { $in: ids } }, { fromUserId: { $in: ids } }] }),
      User.deleteMany({ _id: { $in: ids }, isTestAccount: true })
    ]);
    return res.json({ success: true, deletedPlayers: ids.length });
  } catch (err) {
    console.error('Founder test cleanup failed:', err.message);
    return res.status(500).json({ msg: 'Could not clean up test accounts.' });
  }
});

module.exports = router;
