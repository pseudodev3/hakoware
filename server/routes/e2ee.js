const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { sendRouteError } = require('../services/httpError');
const {
  validatePublicKey,
  validateFingerprint,
  validateBackupBlob
} = require('../services/e2eeValidation');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const SocialConnection = require('../models/SocialConnection');

const writeLimiter = createRateLimiter({
  name: 'e2ee-write',
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many encryption key updates. Try again shortly.'
});

const peerLimiter = createRateLimiter({
  name: 'e2ee-peer',
  windowMs: 60 * 1000,
  max: 120,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many key lookups. Slow down slightly.'
});

router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('e2ee.publicKey e2ee.keyVersion e2ee.fingerprint e2ee.updatedAt +e2ee.backup +e2ee.recoveryBackup')
      .lean();
    if (!user) return res.status(404).json({ msg: 'Account not found.' });
    const e2ee = user.e2ee || {};
    return res.json({
      publicKey: e2ee.publicKey || null,
      keyVersion: Number(e2ee.keyVersion) || 1,
      fingerprint: e2ee.fingerprint || null,
      hasBackup: Boolean(e2ee.backup?.ct),
      hasRecoveryBackup: Boolean(e2ee.recoveryBackup?.ct),
      backup: e2ee.backup || null,
      recoveryBackup: e2ee.recoveryBackup || null,
      updatedAt: e2ee.updatedAt || null
    });
  } catch (error) {
    return sendRouteError(res, error, 'Could not load encryption settings.');
  }
});

router.put('/keys', auth, writeLimiter, async (req, res) => {
  try {
    const publicKey = validatePublicKey(req.body?.publicKey);
    const fingerprint = validateFingerprint(req.body?.fingerprint);
    const backup = req.body?.backup !== undefined && req.body?.backup !== null
      ? validateBackupBlob(req.body.backup, 'password backup')
      : undefined;
    const recoveryBackup = req.body?.recoveryBackup !== undefined && req.body?.recoveryBackup !== null
      ? validateBackupBlob(req.body.recoveryBackup, 'recovery backup')
      : undefined;

    const user = await User.findById(req.user.id)
      .select('e2ee.publicKey e2ee.keyVersion e2ee.fingerprint +e2ee.backup +e2ee.recoveryBackup');
    if (!user) return res.status(404).json({ msg: 'Account not found.' });

    const rotated = Boolean(user.e2ee?.publicKey && user.e2ee.publicKey !== publicKey);
    const nextVersion = rotated ? (Number(user.e2ee?.keyVersion) || 1) + 1 : (Number(user.e2ee?.keyVersion) || 1);

    user.e2ee = {
      publicKey,
      keyVersion: nextVersion,
      fingerprint,
      backup: backup !== undefined ? backup : (rotated ? null : (user.e2ee?.backup || null)),
      recoveryBackup: recoveryBackup !== undefined ? recoveryBackup : (rotated ? null : (user.e2ee?.recoveryBackup || null)),
      updatedAt: new Date()
    };
    await user.save();

    return res.json({
      publicKey: user.e2ee.publicKey,
      keyVersion: user.e2ee.keyVersion,
      fingerprint: user.e2ee.fingerprint,
      hasBackup: Boolean(user.e2ee.backup?.ct),
      hasRecoveryBackup: Boolean(user.e2ee.recoveryBackup?.ct),
      updatedAt: user.e2ee.updatedAt
    });
  } catch (error) {
    return sendRouteError(res, error, 'Could not save encryption keys.');
  }
});

router.get('/peer/:userId', auth, peerLimiter, async (req, res) => {
  try {
    const targetId = String(req.params.userId || '').trim();
    if (!mongoose.isValidObjectId(targetId)) {
      return res.status(404).json({ msg: 'Person not found.' });
    }
    const viewerId = String(req.user.id);
    if (targetId !== viewerId) {
      const [activeDuo, activeConn] = await Promise.all([
        Friendship.exists({
          status: 'ACTIVE',
          $or: [
            { user1: viewerId, user2: targetId },
            { user1: targetId, user2: viewerId }
          ]
        }),
        SocialConnection.exists({
          status: 'CONNECTED',
          participants: { $all: [viewerId, targetId] },
          'blockedBy.0': { $exists: false }
        })
      ]);
      if (!activeDuo && !activeConn) {
        return res.status(403).json({ msg: 'Encryption keys are only shared inside active conversations.' });
      }
    }

    const peer = await User.findById(targetId)
      .select('e2ee.publicKey e2ee.keyVersion e2ee.fingerprint')
      .lean();
    if (!peer) return res.status(404).json({ msg: 'Person not found.' });

    return res.json({
      userId: targetId,
      publicKey: peer.e2ee?.publicKey || null,
      keyVersion: Number(peer.e2ee?.keyVersion) || 1,
      fingerprint: peer.e2ee?.fingerprint || null
    });
  } catch (error) {
    return sendRouteError(res, error, 'Could not load encryption key.');
  }
});

module.exports = router;
