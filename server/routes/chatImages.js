const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const { Readable } = require('stream');
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { sendRouteError } = require('../services/httpError');
const { IMAGE_TYPES, normalizeMime, matchesImageSignature } = require('../services/imageValidation');
const { validateE2eeEnvelope } = require('../services/e2eeValidation');
const { deleteObject, getObject, putObject } = require('../services/bucketStorage');
const ChatImage = require('../models/ChatImage');
const Friendship = require('../models/Friendship');
const SocialConnection = require('../models/SocialConnection');

const router = express.Router();

const MAX_CHAT_IMAGE_BYTES = 4 * 1024 * 1024;
const PENDING_TTL_MS = 30 * 60 * 1000;
const MAX_PENDING_PER_USER = 5;
const MAX_UPLOADS_PER_DAY = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

const uploadLimiter = createRateLimiter({
  name: 'chat-image-upload',
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many photos at once. Wait a moment before sending another.'
});

const readLimiter = createRateLimiter({
  name: 'chat-image-read',
  windowMs: 60 * 1000,
  max: 180,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many photo requests. Slow down slightly.'
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CHAT_IMAGE_BYTES, files: 1, fields: 8, fieldSize: 6144 }
});

const uploadSingle = (req, res, next) => upload.single('photo')(req, res, (error) => {
  if (!error) return next();
  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ msg: 'Use one JPG, PNG, or WebP photo under 4 MB.' });
  }
  return res.status(400).json({ msg: 'Use one JPG, PNG, or WebP photo under 4 MB.' });
});

const parseDimension = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  return rounded >= 1 && rounded <= 10000 ? rounded : null;
};

router.post('/upload', auth, uploadLimiter, uploadSingle, async (req, res) => {
  let storageKey = null;
  try {
    if (!req.file?.buffer) return res.status(400).json({ msg: 'Choose a photo to send.' });

    const isEncrypted = String(req.body.encrypted || '') === '1';
    let mime;
    let ext;
    let validatedE2ee = null;
    if (isEncrypted) {
      let parsed = null;
      try {
        parsed = typeof req.body.e2ee === 'string' ? JSON.parse(req.body.e2ee) : req.body.e2ee;
      } catch {
        return res.status(400).json({ msg: 'Invalid encrypted photo metadata.' });
      }
      validatedE2ee = validateE2eeEnvelope(parsed);
      if (req.file.buffer.length < 28 || req.file.buffer.length > MAX_CHAT_IMAGE_BYTES) {
        return res.status(400).json({ msg: 'Encrypted photo payload is invalid.' });
      }
      mime = 'application/octet-stream';
      ext = '.enc';
    } else {
      mime = normalizeMime(req.file.mimetype);
      ext = IMAGE_TYPES.get(mime);
      if (!ext || !matchesImageSignature(req.file.buffer, mime)) {
        return res.status(400).json({ msg: 'Use a valid JPG, PNG, or WebP photo.' });
      }
    }

    const friendshipId = req.body.friendshipId ? String(req.body.friendshipId).trim() : null;
    const connectionId = req.body.connectionId ? String(req.body.connectionId).trim() : null;
    if ((friendshipId && connectionId) || (!friendshipId && !connectionId)) {
      return res.status(400).json({ msg: 'Choose a conversation for this photo.' });
    }

    let scopePrefix = '';
    let verifiedFriendshipId = null;
    let verifiedConnectionId = null;

    if (friendshipId) {
      if (!mongoose.isValidObjectId(friendshipId)) return res.status(404).json({ msg: 'Conversation not found.' });
      const friendship = await Friendship.findOne({
        _id: friendshipId,
        status: 'ACTIVE',
        $or: [{ user1: req.user.id }, { user2: req.user.id }]
      }).select('_id').lean();
      if (!friendship) return res.status(404).json({ msg: 'Active contract not found.' });
      verifiedFriendshipId = friendship._id;
      scopePrefix = `duo/${String(friendship._id)}`;
    } else {
      if (!/^[a-f0-9]{24}$/i.test(connectionId)) return res.status(404).json({ msg: 'Connection not found.' });
      const connection = await SocialConnection.findOne({
        _id: connectionId,
        participants: req.user.id,
        status: 'CONNECTED',
        'blockedBy.0': { $exists: false }
      }).select('_id').lean();
      if (!connection) return res.status(403).json({ msg: 'Chat opens after you both accept a connection.' });
      verifiedConnectionId = String(connection._id);
      scopePrefix = `conn/${verifiedConnectionId}`;
    }

    const width = parseDimension(req.body.width);
    const height = parseDimension(req.body.height);

    const now = new Date();
    const [pendingCount, dailyCount] = await Promise.all([
      ChatImage.countDocuments({
        senderId: req.user.id,
        status: 'PENDING',
        expiresAt: { $gt: now }
      }),
      ChatImage.countDocuments({
        senderId: req.user.id,
        createdAt: { $gte: new Date(now.getTime() - DAY_MS) }
      })
    ]);

    if (pendingCount >= MAX_PENDING_PER_USER) {
      return res.status(429).json({ msg: 'Too many unsent photos in progress. Send or wait a moment first.' });
    }
    if (dailyCount >= MAX_UPLOADS_PER_DAY) {
      return res.status(429).json({ msg: `Daily photo limit reached (${MAX_UPLOADS_PER_DAY}/day). Try again tomorrow.` });
    }

    storageKey = `chat_images/${scopePrefix}/${req.user.id}/${Date.now()}-${randomUUID()}${ext}`;
    await putObject(storageKey, req.file.buffer, mime);

    const record = await ChatImage.create({
      senderId: req.user.id,
      friendshipId: verifiedFriendshipId,
      connectionId: verifiedConnectionId,
      storageKey,
      mime,
      encrypted: isEncrypted,
      ...(validatedE2ee ? { e2ee: validatedE2ee } : {}),
      width,
      height,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + PENDING_TTL_MS)
    });

    storageKey = null;
    return res.status(201).json({
      _id: record._id,
      id: String(record._id),
      width: record.width,
      height: record.height,
      encrypted: Boolean(record.encrypted),
      imageUrl: `/api/chat-images/${String(record._id)}/file`
    });
  } catch (error) {
    if (storageKey) await deleteObject(storageKey).catch(() => {});
    console.error('Chat image upload failed:', error.message);
    return sendRouteError(res, error, 'Could not upload that photo.');
  }
});

router.get('/:id/file', auth, readLimiter, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ msg: 'Photo not found.' });
    const record = await ChatImage.findById(req.params.id).lean();
    if (!record || !record.storageKey) return res.status(404).json({ msg: 'Photo not found.' });

    const viewerId = String(req.user.id);
    const isSender = String(record.senderId) === viewerId;
    if (record.status !== 'COMMITTED' && !isSender) {
      return res.status(404).json({ msg: 'Photo not found.' });
    }

    if (record.friendshipId) {
      const allowed = await Friendship.exists({
        _id: record.friendshipId,
        status: 'ACTIVE',
        $or: [{ user1: viewerId }, { user2: viewerId }]
      });
      if (!allowed) return res.status(403).json({ msg: 'Not authorized.' });
    } else if (record.connectionId) {
      const allowed = await SocialConnection.exists({
        _id: record.connectionId,
        participants: viewerId,
        status: 'CONNECTED',
        'blockedBy.0': { $exists: false }
      });
      if (!allowed) return res.status(403).json({ msg: 'Not authorized.' });
    } else {
      return res.status(403).json({ msg: 'Not authorized.' });
    }

    const object = await getObject(record.storageKey);
    const contentLength = object.headers?.get?.('content-length');
    res.setHeader('Content-Type', !record.encrypted && IMAGE_TYPES.has(record.mime) ? record.mime : 'application/octet-stream');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', record.encrypted ? 'attachment' : 'inline');
    if (!object.body) return res.status(404).end();
    Readable.fromWeb(object.body).on('error', () => res.destroy()).pipe(res);
  } catch (error) {
    if (error?.status === 404) return res.status(404).json({ msg: 'Photo is no longer available.' });
    console.error('Chat image read failed:', error.message);
    return sendRouteError(res, error, 'Could not open this photo.');
  }
});

module.exports = router;
