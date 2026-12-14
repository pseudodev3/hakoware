const express = require('express');
const router = express.Router();
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const { Readable } = require('stream');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const PendingInvite = require('../models/PendingInvite');
const AuraTransaction = require('../models/AuraTransaction');
const SocialConnection = require('../models/SocialConnection');
const SocialMessage = require('../models/SocialMessage');
const ChatImage = require('../models/ChatImage');
const VoiceNote = require('../models/VoiceNote');
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { debtLeaderboard } = require('../services/debtLeaderboard');
const { currentUserView } = require('../services/clientViews');
const { deleteObject, getObject, putObject } = require('../services/bucketStorage');
const { IMAGE_TYPES, matchesImageSignature, normalizeMime } = require('../services/imageValidation');
const { normalizeUsername } = require('../services/username');

const signToken = (user) => jwt.sign({ user: { id: user.id, v: Number(user.authVersion) || 0 } }, process.env.JWT_SECRET, { expiresIn: '7d' });
const passwordError = (value) => {
  if (typeof value !== 'string' || value.length < 8) return 'Password must be at least 8 characters';
  if (Buffer.byteLength(value, 'utf8') > 72) return 'Password must be 72 bytes or fewer';
  return null;
};
const invitePreviewLimiter = createRateLimiter({
  name: 'invite-preview',
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many invite lookups. Try again shortly.'
});
const profileEditLimiter = createRateLimiter({
  name: 'profile-edit',
  windowMs: 60 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many profile updates. Try again later.'
});
const passwordChangeLimiter = createRateLimiter({
  name: 'password-change',
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many password changes. Try again later.'
});
const accountDeleteLimiter = createRateLimiter({
  name: 'account-delete',
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many account deletion attempts. Try again later.'
});

const avatarUploadLimiter = createRateLimiter({
  name: 'avatar-upload',
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many avatar changes. Try again later.'
});

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const mime = normalizeMime(file.mimetype);
    if (!IMAGE_TYPES.has(mime)) return cb(new Error('Use a JPG, PNG, or WebP image'));
    file.safeMime = mime;
    return cb(null, true);
  }
});

router.get('/avatar/:username', async (req, res) => {
  try {
    const usernameNormalized = normalizeUsername(req.params.username);
    if (!usernameNormalized) return res.status(404).end();

    const user = await User.findOne({ usernameNormalized })
      .select('avatarStorageKey')
      .lean();
    if (!user?.avatarStorageKey) return res.status(404).end();

    const object = await getObject(user.avatarStorageKey);
    const contentType = normalizeMime(object.headers.get('content-type'));
    const contentLength = object.headers.get('content-length');
    res.setHeader('Content-Type', IMAGE_TYPES.has(contentType) ? contentType : 'application/octet-stream');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    if (!object.body) return res.status(404).end();

    Readable.fromWeb(object.body).pipe(res);
  } catch (err) {
    const status = err.status === 404 ? 404 : 500;
    if (status === 500) console.error('Avatar read failed:', err.message);
    return res.status(status).end();
  }
});

router.post('/avatar', auth, avatarUploadLimiter, avatarUpload.single('avatar'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ msg: 'Choose an image first' });

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });
    if (!user.username) return res.status(409).json({ msg: 'Pick a username before adding an avatar' });

    const mime = req.file.safeMime || normalizeMime(req.file.mimetype);
    const extension = IMAGE_TYPES.get(mime);
    if (!extension || !matchesImageSignature(req.file.buffer, mime)) {
      return res.status(415).json({ msg: 'Image content does not match its file type' });
    }

    const storageKey = `avatars/${user._id}/${Date.now()}-${randomUUID()}${extension}`;
    await putObject(storageKey, req.file.buffer, mime);

    const oldStorageKey = user.avatarStorageKey || null;
    user.avatarStorageKey = storageKey;
    user.avatar = `/api/users/avatar/${encodeURIComponent(user.username)}?v=${Date.now()}`;

    try {
      await user.save();
    } catch (saveError) {
      await deleteObject(storageKey).catch(() => null);
      throw saveError;
    }

    if (oldStorageKey && oldStorageKey !== storageKey) {
      void deleteObject(oldStorageKey).catch((error) => {
        console.warn('Old avatar cleanup failed:', error.message);
      });
    }

    return res.json(currentUserView(user));
  } catch (err) {
    console.error('Avatar upload failed:', err.message);
    return res.status(500).json({ msg: 'Could not update avatar' });
  }
});

router.delete('/avatar', auth, avatarUploadLimiter, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    const oldStorageKey = user.avatarStorageKey || null;
    user.avatar = null;
    user.avatarStorageKey = null;
    await user.save();

    if (oldStorageKey) {
      void deleteObject(oldStorageKey).catch((error) => {
        console.warn('Avatar cleanup failed:', error.message);
      });
    }

    return res.json(currentUserView(user));
  } catch (err) {
    console.error('Avatar removal failed:', err.message);
    return res.status(500).json({ msg: 'Could not remove avatar' });
  }
});

router.get('/leaderboard', auth, async (req, res) => {
  try {
    const actor = await User.findById(req.user.id).select('isTestAccount testOwnerId');
    if (!actor) return res.status(404).json({ msg: 'User not found' });
    return res.json(await debtLeaderboard(actor));
  } catch (err) {
    console.error('Leaderboard failed:', err.message);
    return res.status(500).json({ msg: 'Could not load the Shame Board' });
  }
});

router.patch('/preferences', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    if (typeof req.body.optOutPublicBankruptcy === 'boolean') {
      user.privacySettings.optOutPublicBankruptcy = req.body.optOutPublicBankruptcy;
    }
    await user.save();
    return res.json({ privacySettings: user.privacySettings });
  } catch (err) {
    console.error('Update preferences failed:', err.message);
    return res.status(500).json({ msg: 'Could not update preferences' });
  }
});

router.get('/invite-preview/:username', invitePreviewLimiter, async (req, res) => {
  try {
    const usernameNormalized = normalizeUsername(req.params.username);
    if (!usernameNormalized) return res.status(404).json({ msg: 'Invite link not found' });
    const inviter = await User.findOne({ usernameNormalized, isTestAccount: { $ne: true } })
      .select('displayName username avatar')
      .lean();
    if (!inviter) return res.status(404).json({ msg: 'Invite link not found' });
    return res.json({
      displayName: inviter.displayName,
      username: inviter.username,
      avatar: inviter.avatar || null
    });
  } catch (err) {
    console.error('Invite preview failed:', err.message);
    return res.status(500).json({ msg: 'Could not load invite' });
  }
});

router.patch('/me', auth, profileEditLimiter, async (req, res) => {
  try {
    const rawName = typeof req.body?.displayName === 'string'
      ? req.body.displayName.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
      : '';
    if (!rawName || rawName.length < 1 || rawName.length > 32) {
      return res.status(400).json({ msg: 'Display name must be between 1 and 32 characters' });
    }
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    user.displayName = rawName;
    await user.save();

    await Promise.all([
      Friendship.updateMany({ user1: user._id }, { $set: { user1DisplayName: rawName } }).catch(() => {}),
      Friendship.updateMany({ user2: user._id }, { $set: { user2DisplayName: rawName } }).catch(() => {})
    ]);

    return res.json({ success: true, user: currentUserView(user) });
  } catch (err) {
    console.error('Profile update failed:', err.message);
    return res.status(500).json({ msg: 'Could not update profile' });
  }
});

router.post('/change-password', auth, passwordChangeLimiter, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!currentPassword) return res.status(400).json({ msg: 'Enter your current password' });
    const invalid = passwordError(newPassword);
    if (invalid) return res.status(400).json({ msg: invalid });
    if (currentPassword === newPassword) {
      return res.status(400).json({ msg: 'Choose a new password different from your current one' });
    }

    const user = await User.findById(req.user.id).select('+password');
    if (!user) return res.status(404).json({ msg: 'User not found' });
    if (!(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(400).json({ msg: 'Current password is incorrect' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.authVersion = (Number(user.authVersion) || 0) + 1;
    await user.save();

    return res.json({ success: true, token: signToken(user) });
  } catch (err) {
    console.error('Password change failed:', err.message);
    return res.status(500).json({ msg: 'Could not change password' });
  }
});

const handleDeleteAccount = async (req, res) => {
  try {
    const password = String(req.body?.password || '');
    if (!password) return res.status(400).json({ msg: 'Enter your password to delete your account' });

    const user = await User.findById(req.user.id).select('+password');
    if (!user) return res.status(404).json({ msg: 'User not found' });
    if (!(await bcrypt.compare(password, user.password))) {
      return res.status(400).json({ msg: 'Password is incorrect' });
    }

    const uid = user._id;
    const uidStr = String(uid);
    const [friendships, images, voices] = await Promise.all([
      Friendship.find({ $or: [{ user1: uid }, { user2: uid }] }).select('_id').lean(),
      ChatImage.find({ senderId: uid }).select('storageKey').lean(),
      VoiceNote.find({ $or: [{ senderId: uid }, { recipientId: uid }] }).select('storageKey').lean()
    ]);
    const friendshipIds = friendships.map((f) => f._id);

    const keysToDelete = [
      user.avatarStorageKey,
      ...images.map((i) => i.storageKey),
      ...voices.map((v) => v.storageKey)
    ].filter(Boolean);
    await Promise.allSettled(keysToDelete.map((key) => deleteObject(key)));

    const connections = await SocialConnection.find({ participants: uidStr }).select('_id').lean();
    const connIds = connections.map((c) => c._id);

    await Promise.all([
      friendshipIds.length ? ContractEvent.deleteMany({ friendshipId: { $in: friendshipIds } }) : Promise.resolve(),
      Friendship.deleteMany({ $or: [{ user1: uid }, { user2: uid }] }),
      Notification.deleteMany({ $or: [{ toUserId: uid }, { fromUserId: uid }] }),
      PendingInvite.deleteMany({ inviterId: uid }),
      AuraTransaction.deleteMany({ userId: uid }),
      ChatImage.deleteMany({ senderId: uid }),
      VoiceNote.deleteMany({ $or: [{ senderId: uid }, { recipientId: uid }] }),
      connIds.length ? SocialMessage.deleteMany({ connectionId: { $in: connIds } }) : Promise.resolve(),
      SocialConnection.deleteMany({ participants: uidStr }),
      user.deleteOne()
    ]);

    return res.json({ success: true });
  } catch (err) {
    console.error('Account deletion failed:', err.message);
    return res.status(500).json({ msg: 'Could not delete account right now' });
  }
};

router.delete('/me', auth, accountDeleteLimiter, handleDeleteAccount);
router.post('/delete-account', auth, accountDeleteLimiter, handleDeleteAccount);

module.exports = router;
