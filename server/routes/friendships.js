const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const Friendship = require('../models/Friendship');
const PendingInvite = require('../models/PendingInvite');
const User = require('../models/User');
const Notification = require('../models/Notification');
const ContractReaction = require('../models/ContractReaction');
const ContractMoment = require('../models/ContractMoment');
const AfterHoursPresence = require('../models/AfterHoursPresence');
const { sendFriendRequestEmail } = require('../services/emailService');
const {
  refundOpenBountiesForFriendship
} = require('../services/bountyEscrow');
const {
  TEMPLATES,
  getTemplate,
  getWorldEvent,
  initializeContractGame,
  activateSeason,
  refreshGameState,
  buildRecap,
  runItBack,
  recordEvent
} = require('../services/contractGame');
const { performContractCheckin } = require('../services/contractCheckin');
const { preserveDuoCredit } = require('../services/auraBank');
const { ensureActiveGameState, loadContractsForUser } = require('../services/contractQueries');
const { normalizeUsername } = require('../services/username');
const { publicKey, recapView } = require('../services/clientViews');
const { sendPushToUser } = require('../services/webPush');
const { publishToUser, publishToUsers } = require('../services/realtimeHub');
const { blocked, sameScope } = require('../services/people');
const { sendRouteError } = require('../services/httpError');
const {
  REACTIONS,
  REPLY_MAX_LENGTH,
  buildSocialPresence,
  findLatestPartnerCheckin,
  findReplyForCheckin
} = require('../services/socialPresence');
const { respondToMoment } = require('../services/contractMoments');
const { FEED_MS: AFTER_HOURS_CONVERSION_WINDOW_MS, scopeFor: afterHoursScopeFor } = require('../services/afterHours');

const DAY = 24 * 60 * 60 * 1000;

const inviteLimiter = createRateLimiter({
  name: 'contract-invite',
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many contract invites. Try again later.'
});

const normalizeLimit = (value, fallback = 7) => {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) return null;
  return parsed;
};

const participantKey = (friendship, userId) => {
  if (friendship.user1.toString() === userId) return 'user1Perspective';
  if (friendship.user2.toString() === userId) return 'user2Perspective';
  return null;
};

const ensureParticipant = (friendship, userId) => Boolean(participantKey(friendship, userId));
const frontendUrl = () => String(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const gameTemplate = (value) => {
  const id = String(value || 'DONT_GHOST').toUpperCase();
  return TEMPLATES[id] || null;
};

router.get('/social', auth, async (req, res) => {
  try {
    const friendships = await Friendship.find({
      status: 'ACTIVE',
      $or: [{ user1: req.user.id }, { user2: req.user.id }]
    }).select('user1 user2 user1DisplayName user2DisplayName status season');
    return res.json(await buildSocialPresence(req.user.id, friendships, req.query.since));
  } catch (err) {
    console.error('Load social presence failed:', err.message);
    return res.status(500).json({ msg: 'Could not load circle activity' });
  }
});

router.post('/:id/react-checkin', auth, async (req, res) => {
  try {
    const reaction = String(req.body.reaction || '');
    if (!REACTIONS.includes(reaction)) return res.status(400).json({ msg: 'Choose a valid reaction' });

    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (friendship.status !== 'ACTIVE') return res.status(400).json({ msg: 'Contract is not active' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });

    const checkin = await findLatestPartnerCheckin(friendship, req.user.id);
    if (!checkin) return res.status(409).json({ msg: 'There is no recent partner check-in to react to' });

    const partnerId = friendship.user1.toString() === req.user.id ? friendship.user2 : friendship.user1;
    let existing = await ContractReaction.findOne({ checkinEventId: checkin._id, fromUserId: req.user.id });
    const isNew = !existing;

    if (existing) {
      existing.reaction = reaction;
      await existing.save();
    } else {
      existing = await ContractReaction.create({
        friendshipId: friendship._id,
        checkinEventId: checkin._id,
        fromUserId: req.user.id,
        toUserId: partnerId,
        reaction
      });
    }

    if (isNew) {
      const actor = await User.findById(req.user.id).select('displayName');
      await Promise.all([
        recordEvent(friendship._id, 'CHECKIN_REACTION', {
          userId: req.user.id,
          metadata: {
            reaction,
            targetUserId: String(partnerId),
            checkinEventId: String(checkin._id)
          }
        }),
        Notification.create({
          toUserId: partnerId,
          fromUserId: req.user.id,
          type: 'CHECKIN_REACTION',
          title: 'Check-in reaction',
          message: `${actor?.displayName || 'Your contract partner'} reacted ${reaction} to your check-in.`,
          friendshipId: friendship._id
        })
      ]);
      publishToUser(partnerId, 'notification:new', { type: 'CHECKIN_REACTION', friendshipId: String(friendship._id) });
    }
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), kind: 'checkin' });

    return res.json({ success: true, reaction: existing.reaction, checkinAt: checkin.createdAt });
  } catch (err) {
    console.error('React to check-in failed:', err.message);
    return sendRouteError(res, err, 'Could not react to check-in');
  }
});

router.post('/:id/reply-checkin', auth, async (req, res) => {
  try {
    const rawText = String(req.body.text || '').trim();
    if (!rawText) return res.status(400).json({ msg: 'Write a tiny reply first' });
    if (rawText.length > REPLY_MAX_LENGTH) {
      return res.status(400).json({ msg: `Keep replies under ${REPLY_MAX_LENGTH} characters` });
    }

    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (friendship.status !== 'ACTIVE') return res.status(400).json({ msg: 'Contract is not active' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });

    const checkin = await findLatestPartnerCheckin(friendship, req.user.id);
    if (!checkin) return res.status(409).json({ msg: 'There is no recent partner check-in to reply to' });

    const existing = await findReplyForCheckin(friendship._id, checkin._id, req.user.id);
    if (existing) return res.status(409).json({ msg: 'You already replied to this check-in' });

    const partnerId = friendship.user1.toString() === req.user.id ? friendship.user2 : friendship.user1;
    const actor = await User.findById(req.user.id).select('displayName');

    const replyEvent = await recordEvent(friendship._id, 'CHECKIN_REPLY', {
      userId: req.user.id,
      metadata: {
        text: rawText,
        targetUserId: String(partnerId),
        checkinEventId: String(checkin._id)
      }
    });

    await Notification.create({
      toUserId: partnerId,
      fromUserId: req.user.id,
      type: 'CHECKIN_REPLY',
      title: 'Check-in reply',
      message: `${actor?.displayName || 'Your contract partner'} replied “${rawText}”`,
      friendshipId: friendship._id
    });
    void sendPushToUser(partnerId, {
      title: actor?.displayName || 'Check-in reply',
      body: `Replied: ${rawText.slice(0, 140)}`,
      url: `/circle/${publicKey(friendship._id, 'contract')}?view=home`,
      tag: `duo-${friendship._id}`
    });
    publishToUsers([friendship.user1, friendship.user2], 'duo:message', { friendshipId: String(friendship._id), eventId: String(replyEvent._id) });
    publishToUser(partnerId, 'notification:new', { type: 'CHECKIN_REPLY', friendshipId: String(friendship._id), eventId: String(replyEvent._id) });

    return res.json({
      success: true,
      reply: {
        id: replyEvent._id,
        text: rawText,
        createdAt: replyEvent.createdAt
      }
    });
  } catch (err) {
    console.error('Reply to check-in failed:', err.message);
    return sendRouteError(res, err, 'Could not reply to this check-in');
  }
});

router.post('/:id/moments/:momentId/respond', auth, async (req, res) => {
  try {
    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (friendship.status !== 'ACTIVE') return res.status(400).json({ msg: 'Contract is not active' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });

    const moment = await respondToMoment(
      friendship,
      req.user.id,
      req.params.momentId,
      req.body.value
    );
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), kind: 'moment' });

    return res.json({ success: true, moment });
  } catch (err) {
    console.error('Respond to contract moment failed:', err.message);
    return sendRouteError(res, err, 'Could not answer this moment');
  }
});

// Retained so older installed clients receive a clear response without creating events.
router.post('/:id/poke', auth, (_req, res) => res.status(410).json({
  msg: 'Poke has been retired. Open your conversation instead.', code: 'POKE_RETIRED'
}));

router.get('/meta', auth, (req, res) => {
  res.json({ templates: Object.values(TEMPLATES), worldEvent: getWorldEvent() });
});

router.post('/', auth, inviteLimiter, async (req, res) => {
  try {
    const identifier = String(req.body.friendIdentifier || req.body.friendEmail || '').trim();
    const email = /^\S+@\S+\.\S+$/.test(identifier) ? identifier.toLowerCase() : null;
    const usernameNormalized = email ? null : normalizeUsername(identifier);
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });
    const requestedCreationSource = String(req.body.source || '').toUpperCase() === 'AFTER_HOURS'
      ? 'AFTER_HOURS'
      : 'DIRECT';

    const template = gameTemplate(req.body.templateId);
    if (!template) return res.status(400).json({ msg: 'Choose a valid contract type' });
    const limit = template.id === 'CUSTOM'
      ? normalizeLimit(req.body.limit, user.defaultLimit || 7)
      : template.limit;

    if (!identifier) return res.status(400).json({ msg: 'Enter a username or email' });
    if (!limit) return res.status(400).json({ msg: 'Grace period must be between 1 and 30 days' });
    if (!email && !/^[a-z0-9][a-z0-9._]{1,18}[a-z0-9]$/.test(usernameNormalized)) {
      return res.status(400).json({ msg: 'Enter a valid username or email' });
    }
    if (email && email === user.email) return res.status(400).json({ msg: 'You cannot create a contract with yourself' });
    if (!email && usernameNormalized === user.usernameNormalized) {
      return res.status(400).json({ msg: 'You cannot create a contract with yourself' });
    }

    const friend = email
      ? await User.findOne({ email })
      : await User.findOne({ usernameNormalized });

    if (!friend && !email) {
      return res.status(404).json({ msg: 'Could not find that Hakoware username' });
    }

    const senderIdentity = user.username ? `@${user.username}` : user.displayName;

    if (!friend) {
      const expiresAt = new Date(Date.now() + 14 * DAY);
      const pendingInvite = await PendingInvite.findOneAndUpdate(
        { inviterId: user._id, recipientEmail: email },
        { $set: { inviterName: user.displayName, templateId: template.id, limit, expiresAt } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );

      void sendFriendRequestEmail(email, senderIdentity, true);
      return res.status(202).json({
        inviteReady: true,
        requiresSignup: true,
        inviteUrl: `${frontendUrl()}/?join=1`,
        recipientEmail: pendingInvite.recipientEmail,
        recipientLabel: pendingInvite.recipientEmail,
        templateId: pendingInvite.templateId,
        expiresAt: pendingInvite.expiresAt
      });
    }

    if (String(friend._id) === String(user._id)) {
      return res.status(400).json({ msg: 'You cannot create a contract with yourself' });
    }

    let creationSource = 'DIRECT';
    if (requestedCreationSource === 'AFTER_HOURS') {
      const scopeKey = afterHoursScopeFor(user);
      const sameScope = scopeKey === afterHoursScopeFor(friend);
      if (sameScope) {
        const recentRoomParticipants = await AfterHoursPresence.countDocuments({
          scopeKey,
          userId: { $in: [user._id, friend._id] },
          lastSeenAt: { $gte: new Date(Date.now() - AFTER_HOURS_CONVERSION_WINDOW_MS) }
        });
        if (recentRoomParticipants === 2) creationSource = 'AFTER_HOURS';
      }
    }

    const existing = await Friendship.findOne({
      $or: [
        { user1: req.user.id, user2: friend.id },
        { user1: friend.id, user2: req.user.id }
      ]
    });
    if (existing) return res.status(400).json({ msg: 'A contract with this person already exists' });

    const friendship = new Friendship({
      user1: req.user.id,
      user2: friend.id,
      user1DisplayName: user.displayName,
      user2DisplayName: friend.displayName,
      status: 'PENDING'
    });
    initializeContractGame(friendship, template.id, limit);
    await friendship.save();
    await recordEvent(friendship._id, 'CONTRACT_CREATED', {
      userId: user._id,
      metadata: { templateId: template.id, limit, source: creationSource }
    });

    await PendingInvite.deleteOne({ inviterId: user._id, recipientEmail: friend.email });
    void sendFriendRequestEmail(friend.email, senderIdentity, false);
    void sendPushToUser(friend._id, {
      title: 'New Duo invite',
      body: `${senderIdentity} invited you to start a Duo on Hakoware.`,
      url: '/?view=contracts',
      tag: `invite-${friendship._id}`
    });
    publishToUsers([user._id, friend._id], 'duo:invite', {
      friendshipId: String(friendship._id),
      fromUserId: String(user._id),
      toUserId: String(friend._id),
      inviterName: senderIdentity
    });
    publishToUser(friend._id, 'notification:new', { type: 'CONTRACT_INVITE', friendshipId: String(friendship._id) });
    return res.status(202).json({
      inviteReady: true,
      requiresSignup: false,
      inviteUrl: frontendUrl(),
      recipientUsername: friend.username || null,
      recipientLabel: friend.username ? `@${friend.username}` : friend.displayName,
      templateId: friendship.templateId,
      expiresAt: null
    });
  } catch (err) {
    console.error('Create contract failed:', err.message);
    return res.status(500).json({ msg: 'Could not create contract' });
  }
});

router.get('/', auth, async (req, res) => {
  try {
    return res.json(await loadContractsForUser(req.user.id));
  } catch (err) {
    console.error('Load contracts failed:', err.message);
    return res.status(500).json({ msg: 'Could not load contracts' });
  }
});

router.get('/:id/recap', auth, async (req, res) => {
  try {
    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });
    await ensureActiveGameState(friendship);
    await friendship.populate('user1 user2', 'displayName username avatar avatarFrame');

    const recap = await buildRecap(friendship);
    return res.json(recapView({
      ...recap,
      players: [
        {
          displayName: friendship.user1?.displayName || friendship.user1DisplayName,
          username: friendship.user1?.username || null,
          avatar: friendship.user1?.avatar || null,
          avatarFrame: friendship.user1?.avatarFrame || 'none'
        },
        {
          displayName: friendship.user2?.displayName || friendship.user2DisplayName,
          username: friendship.user2?.username || null,
          avatar: friendship.user2?.avatar || null,
          avatarFrame: friendship.user2?.avatarFrame || 'none'
        }
      ]
    }));
  } catch (err) {
    console.error('Load recap failed:', err.message);
    return sendRouteError(res, err, 'Could not load recap');
  }
});

router.post('/:id/run-it-back', auth, async (req, res) => {
  try {
    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });
    if (friendship.status !== 'ACTIVE') return res.status(400).json({ msg: 'Contract is not active' });
    await ensureActiveGameState(friendship);
    await runItBack(friendship);
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), kind: 'season' });
    return res.json({ success: true });
  } catch (err) {
    console.error('Run it back failed:', err.message);
    return sendRouteError(res, err, 'Could not start another season');
  }
});

router.put('/:id/respond', auth, async (req, res) => {
  try {
    const action = String(req.body.action || '').toUpperCase();
    if (!['ACCEPT', 'DECLINE'].includes(action)) return res.status(400).json({ msg: 'Response must be ACCEPT or DECLINE' });

    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (friendship.user2.toString() !== req.user.id) return res.status(403).json({ msg: 'Not authorized' });
    if (friendship.status !== 'PENDING') return res.status(400).json({ msg: 'This request is no longer pending' });

    const responder = await User.findById(req.user.id);
    const inviter = await User.findById(friendship.user1);

    if (action === 'DECLINE') {
      await recordEvent(friendship._id, 'CONTRACT_DECLINED', { userId: req.user.id });
      await friendship.deleteOne();
      if (inviter) {
        await Notification.create({
          toUserId: inviter._id,
          fromUserId: responder?._id,
          type: 'CONTRACT_DECLINED',
          title: 'Contract declined',
          message: `${responder?.displayName || 'Your invitee'} declined your contract request.`
        });
        void sendPushToUser(inviter._id, {
          title: 'Contract declined',
          body: `${responder?.displayName || 'Your invitee'} declined your contract request.`,
          url: '/?view=contracts',
          tag: `invite-${friendship._id}`
        });
        publishToUser(inviter._id, 'notification:new', { type: 'CONTRACT_DECLINED' });
      }
      publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), action: 'DECLINE' });
      return res.json({ success: true });
    }

    friendship.status = 'ACTIVE';
    await activateSeason(friendship);

    if (inviter) {
      await Notification.create({
        toUserId: inviter._id,
        fromUserId: responder?._id,
        type: 'CONTRACT_ACCEPTED',
        title: 'Contract accepted',
        message: `${responder?.displayName || 'Your invitee'} accepted your contract request. Season 1 starts now.`,
        friendshipId: friendship._id
      });
      void sendPushToUser(inviter._id, {
        title: 'Duo accepted!',
        body: `${responder?.displayName || 'Your friend'} accepted your Duo request. Season 1 starts now.`,
        url: `/circle/${publicKey(friendship._id, 'contract')}?view=home`,
        tag: `duo-${friendship._id}`
      });
      publishToUser(inviter._id, 'notification:new', { type: 'CONTRACT_ACCEPTED', friendshipId: String(friendship._id) });
    }
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', {
      friendshipId: String(friendship._id),
      action: 'ACCEPT',
      fromUserId: String(req.user.id),
      toUserId: String(friendship.user1),
      responderName: responder?.displayName || ''
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Respond to contract failed:', err.message);
    return res.status(500).json({ msg: 'Could not respond to contract' });
  }
});

router.post('/:id/checkin', auth, async (req, res) => {
  try {
    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });
    if (friendship.status !== 'ACTIVE') return res.status(400).json({ msg: 'Contract is not active' });
    const checkinResult = await performContractCheckin(friendship._id, req.user.id, { ...req.body, messageEventId: null });
    const otherCheckinUser = friendship.user1.toString() === req.user.id ? friendship.user2 : friendship.user1;
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), kind: 'checkin' });
    publishToUser(otherCheckinUser, 'notification:new', { type: 'CHECKIN', friendshipId: String(friendship._id) });
    return res.json(checkinResult);
  } catch (err) {
    console.error('Check-in failed:', err.message);
    return sendRouteError(res, err, 'Could not check in');
  }
});

router.put('/:id/limit', auth, async (req, res) => {
  try {
    const limit = normalizeLimit(req.body.limit);
    if (!limit) return res.status(400).json({ msg: 'Grace period must be between 1 and 30 days' });

    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    const key = participantKey(friendship, req.user.id);
    if (!key) return res.status(403).json({ msg: 'Not authorized' });
    if ((friendship.templateId || 'DONT_GHOST') !== 'CUSTOM') {
      const template = getTemplate(friendship.templateId);
      return res.status(400).json({ msg: `${template.name} has a fixed ${template.limit}-day rule` });
    }

    friendship[key].limit = limit;
    await friendship.save();

    const otherUserId = friendship.user1.toString() === req.user.id ? friendship.user2 : friendship.user1;
    const actor = await User.findById(req.user.id).select('displayName');
    await Notification.create({
      toUserId: otherUserId,
      fromUserId: req.user.id,
      type: 'LIMIT_CHANGED',
      title: 'Grace period updated',
      message: `${actor?.displayName || 'Your contract partner'} changed their grace period to ${limit} day${limit === 1 ? '' : 's'}.`,
      friendshipId: friendship._id
    });
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), kind: 'limit' });
    publishToUser(otherUserId, 'notification:new', { type: 'LIMIT_CHANGED', friendshipId: String(friendship._id) });

    return res.json({ success: true });
  } catch (err) {
    console.error('Update contract failed:', err.message);
    return res.status(500).json({ msg: 'Could not update contract' });
  }
});

router.delete('/:id', auth, async (req, res) => {
  try {
    const friendship = await Friendship.findById(req.params.id);
    if (!friendship) return res.status(404).json({ msg: 'Contract not found' });
    if (!ensureParticipant(friendship, req.user.id)) return res.status(403).json({ msg: 'Not authorized' });

    await preserveDuoCredit(friendship);
    await refundOpenBountiesForFriendship(friendship._id);
    await recordEvent(friendship._id, 'CONTRACT_ENDED', { userId: req.user.id });
    const otherUserId = friendship.user1.toString() === req.user.id ? friendship.user2 : friendship.user1;
    const actor = await User.findById(req.user.id).select('displayName');
    await Notification.create({
      toUserId: otherUserId,
      fromUserId: req.user.id,
      type: 'CONTRACT_ENDED',
      title: 'Contract ended',
      message: `${actor?.displayName || 'Your contract partner'} ended your contract.`
    });
    await Promise.all([
      ContractReaction.deleteMany({ friendshipId: friendship._id }),
      ContractMoment.deleteMany({ friendshipId: friendship._id }),
      friendship.deleteOne()
    ]);
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: String(friendship._id), kind: 'ended' });
    publishToUser(otherUserId, 'notification:new', { type: 'CONTRACT_ENDED' });
    return res.json({ success: true });
  } catch (err) {
    console.error('Delete contract failed:', err.message);
    return res.status(500).json({ msg: 'Could not delete contract' });
  }
});

const claimInviteLimiter = createRateLimiter({
  name: 'claim-table-invite',
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: 'Too many table invite joins. Try again shortly.'
});

const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;

router.post('/claim-invite', auth, claimInviteLimiter, async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!INVITE_TOKEN_RE.test(token)) return res.status(400).json({ msg: 'Invalid or expired invite link.' });

    const [me, inviter] = await Promise.all([
      User.findById(req.user.id).select('displayName username isTestAccount testOwnerId'),
      User.findOne({ inviteToken: token }).select('displayName username isTestAccount testOwnerId +inviteNote')
    ]);
    if (!me) return res.status(404).json({ msg: 'Account not found.' });
    if (!inviter) return res.status(404).json({ msg: 'That invite link is no longer active.' });
    if (String(inviter._id) === String(me._id)) {
      return res.status(400).json({ msg: 'That is your own Table invite link.' });
    }
    if (!sameScope(me, inviter)) {
      return res.status(403).json({ msg: 'Cannot join this table from this account.' });
    }
    if (await blocked(me._id, inviter._id)) {
      return res.status(403).json({ msg: 'You cannot join this table right now.' });
    }

    const existing = await Friendship.findOne({
      $or: [
        { user1: inviter._id, user2: me._id },
        { user1: me._id, user2: inviter._id }
      ]
    });

    if (existing) {
      if (existing.status === 'ACTIVE') {
        return res.json({
          success: true,
          alreadyConnected: true,
          friendshipId: String(existing._id),
          contractKey: publicKey(existing._id, 'contract'),
          inviterId: String(inviter._id),
          inviterName: inviter.displayName
        });
      }
      if (existing.status === 'PENDING') {
        existing.status = 'ACTIVE';
        activateSeason(existing, new Date());
        await existing.save();
        await recordEvent(existing._id, 'CONTRACT_ACCEPTED', { userId: me._id });
        void sendPushToUser(inviter._id, {
          title: `${me.displayName} pulled up a chair`,
          body: 'Joined your Hakoware table from your invite link.',
          url: `/circle/${publicKey(existing._id, 'contract')}?view=home`,
          tag: `invite-${String(existing._id)}`
        });
        publishToUser(inviter._id, 'duo:joined', {
          friendshipId: String(existing._id),
          joinerName: me.displayName || ''
        });
        publishToUser(inviter._id, 'notification:new', { type: 'CONTRACT_ACCEPTED', friendshipId: String(existing._id) });
        return res.json({
          success: true,
          alreadyConnected: false,
          friendshipId: String(existing._id),
          contractKey: publicKey(existing._id, 'contract'),
          inviterId: String(inviter._id),
          inviterName: inviter.displayName
        });
      }
    }

    const [mySeats, inviterSeats] = await Promise.all([
      Friendship.countDocuments({ status: 'ACTIVE', $or: [{ user1: me._id }, { user2: me._id }] }),
      Friendship.countDocuments({ status: 'ACTIVE', $or: [{ user1: inviter._id }, { user2: inviter._id }] })
    ]);
    if (mySeats >= 8) return res.status(409).json({ msg: 'Your Table of 8 is full right now.' });
    if (inviterSeats >= 8) return res.status(409).json({ msg: `${inviter.displayName}’s Table of 8 is full right now.` });

    const friendship = new Friendship({
      user1: inviter._id,
      user2: me._id,
      user1DisplayName: inviter.displayName,
      user2DisplayName: me.displayName,
      status: 'ACTIVE',
      isTestData: Boolean(me.isTestAccount || inviter.isTestAccount)
    });
    initializeContractGame(friendship, 'DONT_GHOST', 3);
    activateSeason(friendship, new Date());
    await friendship.save();
    await recordEvent(friendship._id, 'CONTRACT_CREATED', {
      userId: inviter._id,
      metadata: { templateId: 'DONT_GHOST', viaPersonalInvite: true }
    });
    const openingNote = String(inviter.inviteNote || '').trim();
    if (openingNote) {
      await recordEvent(friendship._id, 'CARE_POSTCARD', {
        userId: inviter._id,
        metadata: {
          style: 'THINKING',
          styleLabel: 'Saved a seat',
          stamp: 'Invite note',
          tone: 'honey',
          text: openingNote.slice(0, 240),
          checkin: { status: 'SOCIAL_ONLY' },
          notified: true
        }
      }).catch(() => {});
    }
    await Notification.create({
      toUserId: inviter._id,
      fromUserId: me._id,
      friendshipId: friendship._id,
      type: 'CONTRACT_ACCEPTED',
      title: `${me.displayName} joined your table`,
      message: `${me.displayName} sat down at your Hakoware table from your invite link.`
    }).catch(() => {});
    void sendPushToUser(inviter._id, {
      title: `${me.displayName} joined your table`,
      body: 'Open Hakoware to say hi in your new Duo.',
      url: `/circle/${publicKey(friendship._id, 'contract')}?view=home`,
      tag: `invite-${String(friendship._id)}`
    });
    publishToUser(inviter._id, 'duo:joined', {
      friendshipId: String(friendship._id),
      joinerName: me.displayName || ''
    });
    publishToUser(inviter._id, 'notification:new', { type: 'CONTRACT_ACCEPTED', friendshipId: String(friendship._id) });

    return res.status(201).json({
      success: true,
      alreadyConnected: false,
      friendshipId: String(friendship._id),
      contractKey: publicKey(friendship._id, 'contract'),
      inviterId: String(inviter._id),
      inviterName: inviter.displayName
    });
  } catch (err) {
    console.error('Claim personal invite failed:', err.message);
    return res.status(500).json({ msg: 'Could not join this table right now.' });
  }
});

module.exports = router;
