const mongoose = require('mongoose');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const VoiceNote = require('../models/VoiceNote');
const ChatImage = require('../models/ChatImage');
const AuraTransaction = require('../models/AuraTransaction');
const { deleteObject } = require('./bucketStorage');
const { calculateDebtState } = require('./debtState');
const { checkinState, enrichEvents } = require('./contractTimeline');
const { performContractCheckin } = require('./contractCheckin');
const { sendWarmRitualEmail } = require('./emailService');
const { publicKey } = require('./clientViews');
const { sendPushToUser } = require('./webPush');
const { publishToUser, publishToUsers } = require('./realtimeHub');
const {
  REACTION_EMOJIS,
  normalizeReactionEmoji,
  MOOD_OPTIONS,
  DUO_GIFTS,
  isoWeekKey,
  weeklyPromptFor,
  serializeReactions,
  serializeMoods,
  serializeWeeklyReflection
} = require('./duoRituals');

const MAX_KEEPSAKES = 40;
const MAX_CAPSULES = 12;
const MAX_GIFTS = 30;
const COFFEE_COOLDOWN_MS = 6 * 3600000;
const PAUSE_DURATION_MS = 48 * 3600000;
const BREATHER_DURATION_MS = 72 * 3600000;
const PAUSE_COOLDOWN_MS = 5 * 86400000;
const COVER_TAB_COST = 15;
const TWO_KEY_NOTE_COST = 15;
const DAY_MS = 86400000;

const LOW_BATTERY_SIGNALS = Object.freeze([
  'Recharging, not mad at you',
  'Heads down for a couple days, back soon',
  'Low social battery, still care about you'
]);

const PEACE_OFFERING_PROMPTS = Object.freeze([
  'I’ve been off lately, can we reset?',
  'Didn’t mean for things to feel weird between us.',
  'Missed you. Want to start fresh this week?'
]);

const POSTCARD_STYLES = Object.freeze([
  { id: 'THINKING', label: 'Thinking of you', stamp: 'Warm note', tone: 'tangerine' },
  { id: 'APPRECIATE', label: 'Appreciate you', stamp: 'Thank you', tone: 'matcha' },
  { id: 'MISS_YOU', label: 'Missed our chats', stamp: 'Catch up', tone: 'berry' },
  { id: 'CHEER', label: 'Rooting for you', stamp: 'In your corner', tone: 'honey' }
]);

const CARE_PROMPTS = Object.freeze([
  'What’s one small thing that made your week a little better?',
  'Tell me something that’s been on your mind lately.',
  'What’s a memory of us that still makes you laugh?',
  'If we had an hour at a cafe right now, what would we talk about?',
  'Just checking in. How are you actually doing today?',
  'Something reminded me of you earlier and I wanted to say hey.'
]);

const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const actorLabel = (friendship, viewerId) => (
  id(friendship.user1) === id(viewerId)
    ? (friendship.user1DisplayName || 'Your friend')
    : (friendship.user2DisplayName || 'Your friend')
);

const partnerIdFor = (friendship, viewerId) => (
  id(friendship.user1) === id(viewerId) ? friendship.user2 : friendship.user1
);

const maybeSendWarmEmail = async (recipientId, payload) => {
  try {
    const user = await User.findById(recipientId).select('email displayName notificationPreferences').lean();
    if (!user?.email || user.notificationPreferences?.email === false) return;
    await sendWarmRitualEmail(user.email, user.displayName, payload);
  } catch {
    // Email delivery is best-effort and must never block Duo rituals.
  }
};

const serializeKeepsake = (item, viewerId) => ({
  id: id(item._id),
  eventId: item.eventId ? id(item.eventId) : null,
  authorName: item.authorName,
  text: item.text,
  kind: item.kind || 'MESSAGE',
  style: item.style || null,
  savedByMe: id(item.savedBy) === id(viewerId),
  createdAt: item.createdAt
});

const serializeCapsule = (capsule, viewerId, now = new Date()) => {
  const viewer = id(viewerId);
  const fromMe = id(capsule.senderId) === viewer;
  const unlocked = new Date(capsule.unlockAt).getTime() <= now.getTime();
  const opened = Boolean(capsule.openedAt);
  const twoKey = Boolean(capsule.twoKey);
  const turnedIds = (capsule.keyTurnedBy || []).map(id);
  const myKeyTurned = turnedIds.includes(viewer);
  const partnerKeyTurned = turnedIds.some((uid) => uid !== viewer);
  const canRead = fromMe || (unlocked && opened);
  return {
    id: id(capsule._id),
    senderName: fromMe ? 'You' : capsule.senderName,
    fromMe,
    title: capsule.title,
    unlockAt: capsule.unlockAt,
    createdAt: capsule.createdAt,
    openedAt: capsule.openedAt || null,
    unlocked,
    opened,
    twoKey,
    myKeyTurned,
    partnerKeyTurned,
    sealed: !canRead,
    text: canRead ? capsule.text : null
  };
};

const getStory = async (friendship, viewerId) => {
  const fresh = await Friendship.findById(friendship._id).lean();
  if (!fresh) fail(404, 'Contract not found');
  const now = new Date();
  const started = fresh.season?.startedAt || fresh.createdAt || now;
  const daysTogether = Math.max(1, Math.floor((now.getTime() - new Date(started).getTime()) / DAY_MS) + 1);
  const keepsakes = (fresh.keepsakes || [])
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((item) => serializeKeepsake(item, viewerId));
  const capsules = (fresh.capsules || [])
    .slice()
    .sort((a, b) => new Date(a.unlockAt) - new Date(b.unlockAt))
    .map((item) => serializeCapsule(item, viewerId, now));
  const photoEvents = await ContractEvent.find({
    friendshipId: fresh._id,
    type: 'MESSAGE',
    'metadata.imageId': { $ne: null },
    'metadata.deletedAt': { $exists: false }
  }).sort({ createdAt: -1 }).limit(60).lean();
  const photoImageIds = photoEvents
    .map((evt) => evt.metadata?.imageId)
    .filter((value) => mongoose.isValidObjectId(value));
  const photoRecords = photoImageIds.length
    ? await ChatImage.find({
      _id: { $in: photoImageIds },
      friendshipId: fresh._id,
      status: 'COMMITTED'
    }).select('_id width height encrypted e2ee').lean()
    : [];
  const photoById = new Map(photoRecords.map((rec) => [id(rec._id), rec]));
  const photos = photoEvents
    .map((evt) => {
      const img = photoById.get(id(evt.metadata?.imageId));
      if (!img) return null;
      const fromMe = id(evt.userId) === id(viewerId);
      const senderName = fromMe
        ? 'You'
        : id(evt.userId) === id(fresh.user1)
          ? (fresh.user1DisplayName || 'Your friend')
          : (fresh.user2DisplayName || 'Your friend');
      return {
        id: id(img._id),
        eventId: id(evt._id),
        imageUrl: `/api/chat-images/${id(img._id)}/file`,
        width: img.width || null,
        height: img.height || null,
        encrypted: Boolean(img.encrypted),
        imageE2ee: img.encrypted ? (img.e2ee || null) : null,
        caption: evt.metadata?.e2ee ? '' : String(evt.metadata?.text || ''),
        e2ee: evt.metadata?.e2ee || null,
        mine: fromMe,
        senderName,
        createdAt: evt.createdAt
      };
    })
    .filter(Boolean);
  return {
    story: {
      daysTogether,
      seasonsCount: Number(fresh.season?.number) || 1,
      duoLevel: Number(fresh.duoLevel) || 1,
      duoTitle: fresh.duoTitle || 'New Contract',
      duoName: fresh.identity?.name || '',
      keepsakeCount: keepsakes.length,
      photoCount: photos.length,
      sealedCapsuleCount: capsules.filter((c) => !c.opened && !c.unlocked).length,
      readyCapsuleCount: capsules.filter((c) => !c.opened && c.unlocked).length
    },
    keepsakes,
    photos,
    capsules,
    gifts: (fresh.duoGifts || []).slice().reverse().map((g) => ({
      id: id(g._id),
      giftId: g.giftId,
      senderName: id(g.senderId) === id(viewerId) ? 'You' : g.senderName,
      label: g.label,
      cost: g.cost,
      note: g.note || '',
      createdAt: g.createdAt
    })),
    giftCatalog: DUO_GIFTS,
    moods: serializeMoods(fresh, viewerId, now),
    weeklyReflection: serializeWeeklyReflection(fresh, viewerId, now),
    prompts: CARE_PROMPTS,
    postcardStyles: POSTCARD_STYLES
  };
};

const saveKeepsake = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');

  let eventId = null;
  let authorName = actorLabel(fresh, viewerId);
  let text = typeof body.text === 'string' ? body.text.trim() : '';
  let kind = 'NOTE';
  let style = null;

  if (body.eventId) {
    if (!mongoose.isValidObjectId(body.eventId)) fail(400, 'Choose a valid message to keep.');
    const existing = (fresh.keepsakes || []).find((k) => k.eventId && id(k.eventId) === String(body.eventId));
    if (existing) {
      return { success: true, duplicate: true, keepsake: serializeKeepsake(existing, viewerId), keepsakeCount: fresh.keepsakes.length };
    }
    const event = await ContractEvent.findOne({
      _id: body.eventId,
      friendshipId: fresh._id,
      type: { $in: ['MESSAGE', 'CARE_POSTCARD', 'CHECKIN_REPLY'] }
    }).lean();
    if (!event) fail(404, 'That moment is no longer available.');
    if (event.metadata?.deletedAt) fail(409, 'This message was deleted.');
    eventId = event._id;
    const isVoice = event.type === 'MESSAGE' && event.metadata?.kind === 'VOICE';
    kind = event.type === 'CARE_POSTCARD' ? 'POSTCARD' : isVoice ? 'VOICE' : 'MESSAGE';
    style = event.metadata?.style || null;
    authorName = id(event.userId) === id(fresh.user1)
      ? (fresh.user1DisplayName || 'Your friend')
      : (fresh.user2DisplayName || 'Your friend');
    const providedText = typeof body.text === 'string' ? body.text.trim().slice(0, 600) : '';
    text = event.metadata?.e2ee
      ? providedText
      : String(event.metadata?.text || (isVoice ? 'Saved voice message' : '')).trim().slice(0, 600);
  }

  if (!text || text.length > 600) fail(400, 'Write a memory of 1–600 characters.');
  if ((fresh.keepsakes || []).length >= MAX_KEEPSAKES) {
    fail(409, `Your keepsake shelf holds up to ${MAX_KEEPSAKES} memories. Remove an older one to make room.`);
  }

  const entry = {
    eventId,
    savedBy: viewerId,
    authorName,
    text,
    kind,
    style,
    createdAt: new Date()
  };
  fresh.keepsakes.push(entry);
  await fresh.save();
  const created = fresh.keepsakes[fresh.keepsakes.length - 1];

  await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'KEEPSAKE_SAVED',
    metadata: { keepsakeId: created._id, kind }
  }).catch(() => {});

  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'story' });

  return {
    success: true,
    duplicate: false,
    keepsake: serializeKeepsake(created, viewerId),
    keepsakeCount: fresh.keepsakes.length
  };
};

const removeKeepsake = async (friendship, viewerId, keepsakeId) => {
  if (!mongoose.isValidObjectId(keepsakeId)) fail(400, 'Choose a valid keepsake.');
  const updated = await Friendship.findOneAndUpdate(
    { _id: friendship._id },
    { $pull: { keepsakes: { _id: keepsakeId } } },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) fail(404, 'Contract not found');
  publishToUsers([updated.user1, updated.user2], 'duo:update', { friendshipId: id(updated._id), kind: 'story' });
  return { success: true, keepsakeCount: (updated.keepsakes || []).length };
};

const createCapsule = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const twoKey = Boolean(body.twoKey);
  const unlockInDays = Number(body.unlockInDays);
  const allowedDays = twoKey ? [0, 3, 7, 14, 30] : [3, 7, 14, 30];
  if (!title || title.length > 80) fail(400, 'Give your sealed note a short title (1–80 characters).');
  if (!text || text.length > 800) fail(400, 'Write a sealed note of 1–800 characters.');
  if (!allowedDays.includes(unlockInDays)) {
    fail(400, twoKey
      ? 'Choose when your Two-Key note can open (anytime, 3, 7, 14, or 30 days).'
      : 'Choose when your sealed note opens (3, 7, 14, or 30 days).');
  }
  if ((fresh.capsules || []).length >= MAX_CAPSULES) {
    fail(409, `You can keep up to ${MAX_CAPSULES} sealed notes in one Duo.`);
  }

  let auraBalance = null;
  if (twoKey) {
    const debited = await User.findOneAndUpdate(
      { _id: viewerId, auraBalance: { $gte: TWO_KEY_NOTE_COST } },
      { $inc: { auraBalance: -TWO_KEY_NOTE_COST } },
      { returnDocument: 'after' }
    ).select('auraBalance').lean();
    if (!debited) fail(400, `You need ${TWO_KEY_NOTE_COST} Aura to seal a Two-Key Note.`);
    auraBalance = debited.auraBalance;
  }

  const now = new Date();
  const unlockAt = new Date(now.getTime() + unlockInDays * DAY_MS);
  const senderName = actorLabel(fresh, viewerId);
  fresh.capsules.push({
    senderId: viewerId,
    senderName,
    title,
    text,
    unlockAt,
    twoKey,
    keyTurnedBy: [],
    createdAt: now,
    openedAt: null
  });
  try {
    await fresh.save();
  } catch (err) {
    if (twoKey) {
      await User.updateOne({ _id: viewerId }, { $inc: { auraBalance: TWO_KEY_NOTE_COST } }).catch(() => {});
    }
    throw err;
  }
  const created = fresh.capsules[fresh.capsules.length - 1];

  if (twoKey) {
    await AuraTransaction.create({
      userId: viewerId,
      amount: -TWO_KEY_NOTE_COST,
      type: 'TWO_KEY_NOTE',
      description: `Sealed Two-Key Note: ${title}`,
      metadata: { friendshipId: id(fresh._id), capsuleId: id(created._id) }
    }).catch(() => {});
  }

  await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'CAPSULE_SEALED',
    metadata: { capsuleId: created._id, title, unlockAt: unlockAt.toISOString(), twoKey }
  }).catch(() => {});

  const recipientId = partnerIdFor(fresh, viewerId);
  const capsuleBody = twoKey
    ? unlockInDays === 0
      ? `${senderName} sealed a Two-Key Note “${title}”. Turn both keys together to open it.`
      : `${senderName} sealed a Two-Key Note “${title}”. Both keys unlock it in ${unlockInDays} days.`
    : `${senderName} sealed “${title}” for you. Opens in ${unlockInDays} days.`;
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    type: 'CONTRACT_MESSAGE',
    title: twoKey ? 'A Two-Key Note for both of you' : 'A sealed note for later',
    message: capsuleBody
  }).catch(() => {});
  void sendPushToUser(recipientId, {
    title: twoKey ? 'A Two-Key Note for both of you' : 'A sealed note for later',
    body: capsuleBody,
    url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
    tag: `duo-${id(fresh._id)}`
  });
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'story' });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });

  return {
    success: true,
    capsule: serializeCapsule(created, viewerId, now),
    ...(auraBalance !== null ? { auraBalance } : {})
  };
};

const openCapsule = async (friendship, viewerId, capsuleId) => {
  if (!mongoose.isValidObjectId(capsuleId)) fail(400, 'Choose a valid sealed note.');
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const capsule = (fresh.capsules || []).id(capsuleId);
  if (!capsule) fail(404, 'Sealed note not found.');

  const now = new Date();
  if (new Date(capsule.unlockAt).getTime() > now.getTime()) {
    fail(403, 'This note is still sealed until its unlock date.');
  }
  const recipientId = partnerIdFor(fresh, viewerId);
  const senderName = actorLabel(fresh, viewerId);

  if (capsule.twoKey && !capsule.openedAt) {
    const turned = new Set((capsule.keyTurnedBy || []).map(id));
    const viewerStr = id(viewerId);
    const alreadyTurnedByMe = turned.has(viewerStr);
    turned.add(viewerStr);
    capsule.keyTurnedBy = [...turned];

    const bothTurned = turned.has(id(fresh.user1)) && turned.has(id(fresh.user2));
    if (bothTurned) {
      capsule.openedAt = now;
      fresh.duoXP = (Number(fresh.duoXP) || 0) + 15;
      await fresh.save();
      await Notification.create({
        toUserId: recipientId,
        fromUserId: viewerId,
        friendshipId: fresh._id,
        type: 'CONTRACT_MESSAGE',
        title: 'Two-Key Note unlocked!',
        message: `${senderName} turned their key on “${capsule.title}”. It is open now.`
      }).catch(() => {});
      void sendPushToUser(recipientId, {
        title: 'Two-Key Note unlocked!',
        body: `${senderName} turned their key on “${capsule.title}”. Open your shelf to read it.`,
        url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
        tag: `duo-${id(fresh._id)}`
      });
      publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'story' });
      publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });
      return {
        success: true,
        waitingForPartner: false,
        unlockedNow: true,
        capsule: serializeCapsule(capsule, viewerId, now)
      };
    }

    await fresh.save();
    if (!alreadyTurnedByMe) {
      await Notification.create({
        toUserId: recipientId,
        fromUserId: viewerId,
        friendshipId: fresh._id,
        type: 'CONTRACT_MESSAGE',
        title: `${senderName} turned their key`,
        message: `Tap your key on “${capsule.title}” in your Shelf to open it together.`
      }).catch(() => {});
      void sendPushToUser(recipientId, {
        title: `${senderName} turned their key`,
        body: `Turn your key on “${capsule.title}” in your Shelf to open it together.`,
        url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
        tag: `duo-${id(fresh._id)}`
      });
      publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'story' });
      publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });
    }
    return {
      success: true,
      waitingForPartner: true,
      unlockedNow: false,
      capsule: serializeCapsule(capsule, viewerId, now)
    };
  }

  if (!capsule.openedAt) {
    capsule.openedAt = now;
    await fresh.save();
  }
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'story' });
  return {
    success: true,
    waitingForPartner: false,
    unlockedNow: false,
    capsule: serializeCapsule(capsule, viewerId, now)
  };
};

const sendPostcard = async (friendship, viewerId, body = {}) => {
  const clientId = String(body.clientId || '');
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(clientId)) fail(400, 'A postcard retry key is required.');
  const styleId = String(body.style || 'THINKING').toUpperCase();
  const style = POSTCARD_STYLES.find((item) => item.id === styleId);
  if (!style) fail(400, 'Choose a postcard style.');
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 320) fail(400, 'Write a postcard note of 1–320 characters.');

  const existing = await ContractEvent.findOne({
    friendshipId: friendship._id,
    userId: viewerId,
    type: 'CARE_POSTCARD',
    'metadata.clientId': clientId
  });
  if (existing) {
    const items = await enrichEvents([existing.toObject()], friendship, viewerId);
    return { success: true, duplicate: true, item: items[0] };
  }

  const event = await ContractEvent.create({
    friendshipId: friendship._id,
    userId: viewerId,
    type: 'CARE_POSTCARD',
    metadata: {
      clientId,
      style: style.id,
      styleLabel: style.label,
      stamp: style.stamp,
      tone: style.tone,
      text,
      checkin: { status: 'PENDING' },
      notified: false
    }
  });

  let outcome = { status: 'SOCIAL_ONLY' };
  try {
    const state = await checkinState(friendship, viewerId, 'TEXT');
    if (state.eligible) {
      const result = await performContractCheckin(friendship._id, viewerId, { source: 'TEXT', messageEventId: event._id });
      outcome = { status: 'CHECKED_IN', xp: Number(result.game?.xp) || 0 };
    }
  } catch {
    outcome = { status: 'SOCIAL_ONLY' };
  }

  await ContractEvent.updateOne({ _id: event._id }, { $set: { 'metadata.checkin': outcome, 'metadata.notified': true } });
  event.metadata = { ...event.metadata, checkin: outcome, notified: true };

  const recipientId = partnerIdFor(friendship, viewerId);
  const sender = actorLabel(friendship, viewerId);
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: friendship._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${sender} sent a postcard`,
    message: `${style.label}: ${text.slice(0, 110)}`
  }).catch(() => {});

  void maybeSendWarmEmail(recipientId, {
    eyebrow: 'Care postcard',
    title: `${sender} sent you a postcard`,
    message: `${style.label}: “${text.slice(0, 180)}”`,
    actionLabel: 'Read postcard',
    path: `/circle/${id(friendship._id)}`
  });

  void sendPushToUser(recipientId, {
    title: `${sender} sent a postcard`,
    body: `${style.label}: ${text.slice(0, 140)}`,
    url: `/circle/${publicKey(friendship._id, 'contract')}?view=home&event=${id(event._id)}`,
    tag: `duo-${id(friendship._id)}`
  });

  const items = await enrichEvents([event.toObject()], friendship, viewerId);
  publishToUsers([friendship.user1, friendship.user2], 'duo:message', { friendshipId: id(friendship._id), eventId: id(event._id) });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(friendship._id), eventId: id(event._id) });
  return { success: true, duplicate: false, item: items[0] };
};

const REACTABLE_TYPES = Object.freeze(['MESSAGE', 'CARE_POSTCARD', 'CHECKIN_REPLY']);

const toggleMessageReaction = async (friendship, viewerId, eventId, body = {}) => {
  if (!mongoose.isValidObjectId(eventId)) fail(400, 'Choose a valid message to react to.');
  const emoji = normalizeReactionEmoji(body.emoji);
  if (!emoji) fail(400, 'Choose a single emoji reaction.');

  const event = await ContractEvent.findOne({
    _id: eventId,
    friendshipId: friendship._id,
    type: { $in: REACTABLE_TYPES }
  });
  if (!event) fail(404, 'Message not found in this conversation.');
  if (event.metadata?.deletedAt) fail(409, 'This message was deleted.');

  const viewerKey = id(viewerId);
  const current = event.metadata?.reactions?.[viewerKey] || null;
  const fieldPath = `metadata.reactions.${viewerKey}`;
  if (current === emoji) {
    await ContractEvent.updateOne({ _id: event._id }, { $unset: { [fieldPath]: '' } });
  } else {
    await ContractEvent.updateOne({ _id: event._id }, { $set: { [fieldPath]: emoji } });
  }

  const updated = await ContractEvent.findById(event._id).select('metadata.reactions').lean();
  publishToUsers([friendship.user1, friendship.user2], 'duo:react', { friendshipId: id(friendship._id), eventId: id(event._id) });
  return {
    success: true,
    eventId: id(event._id),
    reactions: serializeReactions(updated?.metadata?.reactions, viewerId)
  };
};

const deleteContractMessage = async (friendship, viewerId, eventId) => {
  if (!mongoose.isValidObjectId(eventId)) fail(400, 'Choose a valid message to delete.');

  const event = await ContractEvent.findOne({
    _id: eventId,
    friendshipId: friendship._id,
    type: { $in: REACTABLE_TYPES }
  });
  if (!event) fail(404, 'Message not found in this conversation.');
  if (id(event.userId) !== id(viewerId)) fail(403, 'You can only delete your own messages.');

  if (!event.metadata?.deletedAt) {
    const voiceId = event.metadata?.voiceNoteId;
    if (voiceId && mongoose.isValidObjectId(voiceId)) {
      const voice = await VoiceNote.findOne({ _id: voiceId, friendshipId: friendship._id }).select('storageKey').lean();
      if (voice?.storageKey) {
        await deleteObject(voice.storageKey).catch(() => {});
      }
      await VoiceNote.deleteOne({ _id: voiceId, friendshipId: friendship._id }).catch(() => {});
    }

    const imageId = event.metadata?.imageId;
    if (imageId && mongoose.isValidObjectId(imageId)) {
      const img = await ChatImage.findOne({ _id: imageId, friendshipId: friendship._id }).select('storageKey').lean();
      if (img?.storageKey) {
        await deleteObject(img.storageKey).catch(() => {});
      }
      await ChatImage.deleteOne({ _id: imageId, friendshipId: friendship._id }).catch(() => {});
    }

    const now = new Date();
    await ContractEvent.updateOne(
      { _id: event._id },
      {
        $set: {
          'metadata.deletedAt': now,
          'metadata.text': '',
          'metadata.e2ee': null,
          'metadata.reactions': {},
          'metadata.voiceNoteId': null,
          'metadata.imageId': null
        },
        $unset: { 'metadata.replyTo': '' }
      }
    );

    await Promise.all([
      ContractEvent.updateMany(
        { friendshipId: friendship._id, 'metadata.replyTo.id': id(event._id) },
        { $set: { 'metadata.replyTo.text': 'Message deleted', 'metadata.replyTo.e2ee': null, 'metadata.replyTo.deleted': true } }
      ).catch(() => {}),
      Friendship.updateOne(
        { _id: friendship._id },
        { $pull: { keepsakes: { eventId: event._id } } }
      ).catch(() => {}),
      Notification.updateMany(
        { friendshipId: friendship._id, contractEventId: event._id },
        { $set: { message: 'Message deleted' } }
      ).catch(() => {})
    ]);
  }

  const fresh = await ContractEvent.findById(event._id).lean();
  const items = fresh ? await enrichEvents([fresh], friendship, viewerId) : [];
  publishToUsers([friendship.user1, friendship.user2], 'duo:delete', { friendshipId: id(friendship._id), eventId: id(event._id) });
  return {
    success: true,
    eventId: id(event._id),
    item: items[0] || null
  };
};

const setDuoMood = async (friendship, viewerId, body = {}) => {
  const raw = body.mood == null ? '' : String(body.mood).trim().toUpperCase();
  const cleared = !raw;
  if (!cleared && !MOOD_OPTIONS.some((item) => item.id === raw)) {
    fail(400, 'Choose a valid mood coaster.');
  }
  const slot = id(friendship.user1) === id(viewerId) ? 'moods.user1' : 'moods.user2';
  const now = new Date();
  const nextSlot = cleared ? { mood: null, updatedAt: null } : { mood: raw, updatedAt: now };
  const updated = await Friendship.findByIdAndUpdate(
    friendship._id,
    { $set: { [slot]: nextSlot } },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) fail(404, 'Contract not found');
  publishToUsers([updated.user1, updated.user2], 'duo:mood', { friendshipId: id(updated._id) });
  return {
    success: true,
    moods: serializeMoods(updated, viewerId, now),
    options: MOOD_OPTIONS
  };
};

const answerWeeklyReflection = async (friendship, viewerId, body = {}) => {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 400) fail(400, 'Write a reflection between 1 and 400 characters.');

  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const now = new Date();
  const weekKey = isoWeekKey(now);
  const prompt = (fresh.weeklyReflection?.weekKey === weekKey && fresh.weeklyReflection?.prompt)
    ? fresh.weeklyReflection.prompt
    : weeklyPromptFor(fresh._id, weekKey);

  if (!fresh.weeklyReflection || fresh.weeklyReflection.weekKey !== weekKey) {
    fresh.weeklyReflection = {
      weekKey,
      prompt,
      user1Answer: '',
      user1At: null,
      user2Answer: '',
      user2At: null,
      pinned: false
    };
  }

  const isUser1 = id(fresh.user1) === id(viewerId);
  const wasUnlocked = Boolean(fresh.weeklyReflection.user1Answer && fresh.weeklyReflection.user2Answer);
  if (isUser1) {
    fresh.weeklyReflection.user1Answer = text;
    fresh.weeklyReflection.user1At = now;
  } else {
    fresh.weeklyReflection.user2Answer = text;
    fresh.weeklyReflection.user2At = now;
  }
  await fresh.save();

  const serialized = serializeWeeklyReflection(fresh, viewerId, now);
  if (!wasUnlocked && serialized.unlocked) {
    await ContractEvent.create({
      friendshipId: fresh._id,
      userId: viewerId,
      type: 'WEEKLY_REFLECTION_UNLOCKED',
      metadata: { weekKey, prompt }
    }).catch(() => {});

    const recipientId = partnerIdFor(fresh, viewerId);
    const sender = actorLabel(fresh, viewerId);
    const reflectionBody = `${sender} answered this week’s prompt. Both answers are open now.`;
    await Notification.create({
      toUserId: recipientId,
      fromUserId: viewerId,
      friendshipId: fresh._id,
      type: 'CONTRACT_MESSAGE',
      title: 'Weekly reflection unlocked',
      message: reflectionBody
    }).catch(() => {});
    void sendPushToUser(recipientId, {
      title: 'Weekly reflection unlocked',
      body: reflectionBody,
      url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
      tag: `duo-${id(fresh._id)}`
    });

    void maybeSendWarmEmail(recipientId, {
      eyebrow: 'Weekly reflection',
      title: `Your weekly reflection with ${sender} unlocked`,
      message: `Both of you answered “${prompt}”. Open your Duo booth to read them side-by-side.`,
      actionLabel: 'Read both answers',
      path: `/circle/${id(fresh._id)}`
    });
    publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });
  }
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'story' });

  return {
    success: true,
    weeklyReflection: serialized
  };
};

const pinWeeklyReflection = async (friendship, viewerId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const now = new Date();
  const serialized = serializeWeeklyReflection(fresh, viewerId, now);
  if (!serialized.unlocked) {
    fail(403, 'Both of you need to answer this week’s prompt before pinning it.');
  }
  if (serialized.pinned) {
    return { success: true, duplicate: true, weeklyReflection: serialized };
  }
  const u1 = fresh.user1DisplayName || 'Friend';
  const u2 = fresh.user2DisplayName || 'Friend';
  const text = `${serialized.prompt}\n${u1}: ${fresh.weeklyReflection.user1Answer}\n${u2}: ${fresh.weeklyReflection.user2Answer}`.slice(0, 600);
  if ((fresh.keepsakes || []).length >= MAX_KEEPSAKES) {
    fail(400, `Your shared shelf holds up to ${MAX_KEEPSAKES} keepsakes. Remove one to make room.`);
  }
  fresh.keepsakes.push({
    eventId: null,
    savedBy: viewerId,
    authorName: 'Weekly reflection',
    text,
    kind: 'NOTE',
    style: null,
    createdAt: now
  });
  fresh.weeklyReflection.pinned = true;
  await fresh.save();
  const created = fresh.keepsakes[fresh.keepsakes.length - 1];
  return {
    success: true,
    duplicate: false,
    keepsake: serializeKeepsake(created, viewerId),
    weeklyReflection: serializeWeeklyReflection(fresh, viewerId, now)
  };
};

const sendDuoGift = async (friendship, viewerId, body = {}) => {
  const giftId = String(body.giftId || '').trim().toUpperCase();
  const gift = DUO_GIFTS.find((item) => item.id === giftId);
  if (!gift) fail(400, 'Choose a valid Duo gift.');
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 160) : '';

  const debited = await User.findOneAndUpdate(
    { _id: viewerId, auraBalance: { $gte: gift.cost } },
    { $inc: { auraBalance: -gift.cost } },
    { returnDocument: 'after' }
  ).select('auraBalance').lean();
  if (!debited) fail(400, `You need ${gift.cost} Aura for ${gift.label}.`);

  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) {
    await User.updateOne({ _id: viewerId }, { $inc: { auraBalance: gift.cost } }).catch(() => {});
    fail(404, 'Contract not found');
  }

  const now = new Date();
  const senderName = actorLabel(fresh, viewerId);
  if ((fresh.duoGifts || []).length >= MAX_GIFTS) {
    fresh.duoGifts.shift();
  }
  fresh.duoGifts.push({
    giftId: gift.id,
    senderId: viewerId,
    senderName,
    label: gift.label,
    cost: gift.cost,
    note,
    createdAt: now
  });
  fresh.duoXP = (Number(fresh.duoXP) || 0) + gift.xp;
  await fresh.save();

  await AuraTransaction.create({
    userId: viewerId,
    amount: -gift.cost,
    type: 'DUO_GIFT',
    description: `Treated Duo to ${gift.label}`,
    metadata: { friendshipId: fresh._id, giftId: gift.id }
  }).catch(() => {});

  const event = await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'DUO_GIFT',
    xp: gift.xp,
    metadata: { giftId: gift.id, label: gift.label, tone: gift.tone, cost: gift.cost, note }
  });

  const recipientId = partnerIdFor(fresh, viewerId);
  const giftBody = `${gift.label}${note ? `: “${note}”` : ''} (+${gift.xp} Duo XP)`;
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${senderName} gifted your Duo`,
    message: giftBody
  }).catch(() => {});
  void sendPushToUser(recipientId, {
    title: `${senderName} gifted your Duo`,
    body: giftBody,
    url: `/circle/${publicKey(fresh._id, 'contract')}?view=home&event=${id(event._id)}`,
    tag: `duo-${id(fresh._id)}`
  });

  void maybeSendWarmEmail(recipientId, {
    eyebrow: 'Duo gift',
    title: `${senderName} treated your Duo to ${gift.label}`,
    message: note ? `They added: “${note}” (+${gift.xp} Duo XP together).` : `You both earned +${gift.xp} Duo XP together.`,
    actionLabel: 'Open your Duo',
    path: `/circle/${id(fresh._id)}`
  });

  const items = await enrichEvents([event.toObject()], fresh, viewerId);
  publishToUsers([fresh.user1, fresh.user2], 'duo:message', { friendshipId: id(fresh._id), eventId: id(event._id) });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id), eventId: id(event._id) });
  return {
    success: true,
    item: items[0],
    gift: { id: gift.id, label: gift.label, cost: gift.cost, xp: gift.xp, tone: gift.tone, note },
    auraBalance: debited.auraBalance,
    duoXP: fresh.duoXP
  };
};

const leaveCoffee = async (friendship, viewerId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const now = new Date();
  const isUser1 = id(fresh.user1) === id(viewerId);
  const lastAt = isUser1 ? fresh.lastCoffeeBy?.user1At : fresh.lastCoffeeBy?.user2At;
  if (lastAt && now.getTime() - new Date(lastAt).getTime() < COFFEE_COOLDOWN_MS) {
    fail(429, 'You already sent a warm coffee recently. Give it a few hours.');
  }
  if (!fresh.lastCoffeeBy) fresh.lastCoffeeBy = {};
  if (isUser1) fresh.lastCoffeeBy.user1At = now;
  else fresh.lastCoffeeBy.user2At = now;
  await fresh.save();

  const senderName = actorLabel(fresh, viewerId);
  const event = await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'COFFEE_LEFT',
    metadata: { note: 'Just thinking of you. No reply needed.' }
  });

  const recipientId = partnerIdFor(fresh, viewerId);
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${senderName} was thinking of you`,
    message: 'Left a warm coffee on your table. No reply needed.'
  }).catch(() => {});

  void maybeSendWarmEmail(recipientId, {
    eyebrow: 'Warm knock',
    title: `${senderName} was thinking of you today`,
    message: 'They left a warm coffee on your table. No pressure to reply right now.',
    actionLabel: 'Visit your table',
    path: `/circle/${id(fresh._id)}`
  });

  void sendPushToUser(recipientId, {
    title: `${senderName} was thinking of you`,
    body: 'Left a warm coffee on your table. No reply needed.',
    url: `/circle/${publicKey(fresh._id, 'contract')}?view=home&event=${id(event._id)}`,
    tag: `duo-${id(fresh._id)}`
  });

  const items = await enrichEvents([event.toObject()], fresh, viewerId);
  publishToUsers([fresh.user1, fresh.user2], 'duo:message', { friendshipId: id(fresh._id), eventId: id(event._id) });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id), eventId: id(event._id) });
  return { success: true, item: items[0] };
};

const serializePauseState = (friendship, viewerId, now = new Date()) => {
  const nowMs = now.getTime();
  const isUser1 = id(friendship.user1) === id(viewerId);
  const mineP = isUser1 ? friendship.user1Perspective : friendship.user2Perspective;
  const partnerP = isUser1 ? friendship.user2Perspective : friendship.user1Perspective;
  const sideView = (perspective) => {
    const untilMs = perspective?.pausedUntil ? new Date(perspective.pausedUntil).getTime() : 0;
    const active = Number.isFinite(untilMs) && untilMs > nowMs;
    return {
      active,
      pausedAt: active ? (perspective?.pausedAt || null) : null,
      pausedUntil: active ? new Date(untilMs) : null,
      remainingMs: active ? Math.max(0, untilMs - nowMs) : 0,
      note: active ? String(perspective?.pauseNote || '') : ''
    };
  };
  return {
    mine: sideView(mineP),
    partner: sideView(partnerP)
  };
};

const activateLowBatteryPause = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  if (fresh.season?.status === 'COMPLETE') fail(409, 'This season is already complete.');

  const isUser1 = id(fresh.user1) === id(viewerId);
  const pKey = isUser1 ? 'user1Perspective' : 'user2Perspective';
  const moodSlot = isUser1 ? 'user1' : 'user2';
  const perspective = fresh[pKey];
  if (!perspective) fail(404, 'Contract not found');

  const now = new Date();
  const nowMs = now.getTime();
  const rawNote = typeof body.note === 'string'
    ? body.note.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120)
    : '';
  const note = rawNote || LOW_BATTERY_SIGNALS[0];

  const existingUntilMs = perspective.pausedUntil ? new Date(perspective.pausedUntil).getTime() : 0;
  const alreadyPaused = Number.isFinite(existingUntilMs) && existingUntilMs > nowMs;

  if (alreadyPaused) {
    perspective.pauseNote = note;
    fresh.moods = fresh.moods || {};
    fresh.moods[moodSlot] = { mood: 'LOW_BATTERY', updatedAt: now };
    await fresh.save();
    publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'pause' });
    publishToUsers([fresh.user1, fresh.user2], 'duo:mood', { friendshipId: id(fresh._id) });
    return {
      success: true,
      updated: true,
      pause: serializePauseState(fresh, viewerId, now),
      moods: serializeMoods(fresh, viewerId, now)
    };
  }

  const lastPauseMs = perspective.lastPauseAt ? new Date(perspective.lastPauseAt).getTime() : 0;
  if (lastPauseMs && nowMs - lastPauseMs < PAUSE_COOLDOWN_MS) {
    const daysLeft = Math.max(1, Math.ceil((PAUSE_COOLDOWN_MS - (nowMs - lastPauseMs)) / DAY_MS));
    fail(429, `You took a recharge pause recently. Available again in ${daysLeft}d.`);
  }

  const pausedUntil = new Date(nowMs + PAUSE_DURATION_MS);
  perspective.pausedAt = now;
  perspective.pausedUntil = pausedUntil;
  perspective.pauseNote = note;
  perspective.lastPauseAt = now;
  fresh.moods = fresh.moods || {};
  fresh.moods[moodSlot] = { mood: 'LOW_BATTERY', updatedAt: now };
  await fresh.save();

  const event = await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'LOW_BATTERY_PAUSED',
    metadata: { note, pausedUntil: pausedUntil.toISOString() }
  });

  const recipientId = partnerIdFor(fresh, viewerId);
  const senderName = actorLabel(fresh, viewerId);
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${senderName} is recharging`,
    message: `48h pause: “${note}”`
  }).catch(() => {});

  void sendPushToUser(recipientId, {
    title: `${senderName} is recharging`,
    body: `48h pause: “${note}”`,
    url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
    tag: `duo-${id(fresh._id)}`
  });

  const items = await enrichEvents([event.toObject()], fresh, viewerId);
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'pause', eventId: id(event._id) });
  publishToUsers([fresh.user1, fresh.user2], 'duo:mood', { friendshipId: id(fresh._id) });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id), eventId: id(event._id) });

  return {
    success: true,
    updated: false,
    item: items[0] || null,
    pause: serializePauseState(fresh, viewerId, now),
    moods: serializeMoods(fresh, viewerId, now)
  };
};

const resumeFromLowBatteryPause = async (friendship, viewerId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const isUser1 = id(fresh.user1) === id(viewerId);
  const pKey = isUser1 ? 'user1Perspective' : 'user2Perspective';
  const moodSlot = isUser1 ? 'user1' : 'user2';
  const perspective = fresh[pKey];
  if (!perspective) fail(404, 'Contract not found');

  const now = new Date();
  const existingUntilMs = perspective.pausedUntil ? new Date(perspective.pausedUntil).getTime() : 0;
  const wasPaused = Number.isFinite(existingUntilMs) && existingUntilMs > now.getTime();
  if (wasPaused) {
    // Clamp pausedUntil to now so accrued pause time is preserved without jumping the clock.
    perspective.pausedUntil = now;
    perspective.pauseNote = '';
    if (fresh.moods?.[moodSlot]?.mood === 'LOW_BATTERY') {
      fresh.moods[moodSlot] = { mood: null, updatedAt: null };
    }
    await fresh.save();

    await ContractEvent.create({
      friendshipId: fresh._id,
      userId: viewerId,
      type: 'LOW_BATTERY_RESUMED',
      metadata: {}
    }).catch(() => {});

    publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'pause' });
    publishToUsers([fresh.user1, fresh.user2], 'duo:mood', { friendshipId: id(fresh._id) });
  }

  return {
    success: true,
    pause: serializePauseState(fresh, viewerId, now),
    moods: serializeMoods(fresh, viewerId, now)
  };
};

const sendPeaceOffering = async (friendship, viewerId, body = {}) => {
  const clientId = String(body.clientId || '');
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(clientId)) fail(400, 'A retry key is required.');
  const rawText = typeof body.text === 'string'
    ? body.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
    : '';
  const text = (rawText || PEACE_OFFERING_PROMPTS[0]).slice(0, 240);

  const existing = await ContractEvent.findOne({
    friendshipId: friendship._id,
    userId: viewerId,
    type: 'PEACE_OFFERING',
    'metadata.clientId': clientId
  });
  if (existing) {
    const items = await enrichEvents([existing.toObject()], friendship, viewerId);
    return { success: true, duplicate: true, item: items[0] };
  }

  const event = await ContractEvent.create({
    friendshipId: friendship._id,
    userId: viewerId,
    type: 'PEACE_OFFERING',
    metadata: {
      clientId,
      text,
      acceptedAt: null,
      acceptedBy: null,
      notified: true
    }
  });

  const recipientId = partnerIdFor(friendship, viewerId);
  const senderName = actorLabel(friendship, viewerId);
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: friendship._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${senderName} slid a Peace Offering across the table`,
    message: text.slice(0, 140)
  }).catch(() => {});

  void sendPushToUser(recipientId, {
    title: `${senderName} slid a Peace Offering across the table`,
    body: text.slice(0, 140),
    url: `/circle/${publicKey(friendship._id, 'contract')}?view=home&event=${id(event._id)}`,
    tag: `duo-${id(friendship._id)}`
  });

  const items = await enrichEvents([event.toObject()], friendship, viewerId);
  publishToUsers([friendship.user1, friendship.user2], 'duo:message', { friendshipId: id(friendship._id), eventId: id(event._id) });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(friendship._id), eventId: id(event._id) });
  return { success: true, duplicate: false, item: items[0] };
};

const acceptPeaceOffering = async (friendship, viewerId, eventId) => {
  if (!mongoose.isValidObjectId(eventId)) fail(400, 'Choose a valid Peace Offering.');
  const existing = await ContractEvent.findOne({
    _id: eventId,
    friendshipId: friendship._id,
    type: 'PEACE_OFFERING'
  }).lean();
  if (!existing) fail(404, 'Peace Offering not found.');
  if (id(existing.userId) === id(viewerId)) {
    fail(403, 'Wait for your friend to meet you halfway.');
  }

  const now = new Date();
  const claimed = await ContractEvent.findOneAndUpdate(
    { _id: eventId, friendshipId: friendship._id, type: 'PEACE_OFFERING', 'metadata.acceptedAt': null },
    { $set: { 'metadata.acceptedAt': now, 'metadata.acceptedBy': viewerId } },
    { returnDocument: 'after' }
  ).lean();

  const finalEvent = claimed || await ContractEvent.findById(eventId).lean();
  if (claimed) {
    await Friendship.updateOne({ _id: friendship._id }, { $inc: { duoXP: 10 } }).catch(() => {});
    const senderId = existing.userId;
    const responderName = actorLabel(friendship, viewerId);
    await Notification.create({
      toUserId: senderId,
      fromUserId: viewerId,
      friendshipId: friendship._id,
      contractEventId: existing._id,
      type: 'CONTRACT_MESSAGE',
      title: `${responderName} met you halfway`,
      message: 'Air cleared. Fresh start at your table (+10 Duo XP).'
    }).catch(() => {});
    void sendPushToUser(senderId, {
      title: `${responderName} met you halfway`,
      body: 'Air cleared. Fresh start at your table.',
      url: `/circle/${publicKey(friendship._id, 'contract')}?view=home&event=${id(existing._id)}`,
      tag: `duo-${id(friendship._id)}`
    });
    publishToUsers([friendship.user1, friendship.user2], 'duo:edit', { friendshipId: id(friendship._id), eventId: id(existing._id) });
    publishToUsers([friendship.user1, friendship.user2], 'duo:update', { friendshipId: id(friendship._id), kind: 'repair' });
    publishToUser(senderId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(friendship._id), eventId: id(existing._id) });
  }

  const items = finalEvent ? await enrichEvents([finalEvent], friendship, viewerId) : [];
  return { success: true, alreadyAccepted: !claimed, item: items[0] || null };
};

const startBreatherPause = async (friendship, viewerId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const now = new Date();
  const pausedUntil = new Date(now.getTime() + BREATHER_DURATION_MS);
  const note = 'Taking a 72-hour breather';

  for (const key of ['user1Perspective', 'user2Perspective']) {
    if (fresh[key]) {
      fresh[key].pausedAt = now;
      fresh[key].pausedUntil = pausedUntil;
      fresh[key].pauseNote = note;
      fresh[key].lastPauseAt = now;
    }
  }
  const mutedSet = new Set((fresh.mutedBy || []).map(id));
  if (!mutedSet.has(id(viewerId))) {
    fresh.mutedBy = [...(fresh.mutedBy || []), viewerId];
  }
  await fresh.save();

  const event = await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'BREATHER_STARTED',
    metadata: { pausedUntil: pausedUntil.toISOString() }
  });

  const recipientId = partnerIdFor(fresh, viewerId);
  const senderName = actorLabel(fresh, viewerId);
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${senderName} took a 72-hour breather`,
    message: 'Both clocks are paused for 72 hours. Nothing was deleted.'
  }).catch(() => {});

  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'pause', eventId: id(event._id) });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id), eventId: id(event._id) });

  return {
    success: true,
    pausedUntil,
    pause: serializePauseState(fresh, viewerId, now)
  };
};

const coverPartnerTab = async (friendship, viewerId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  if (fresh.season?.status === 'COMPLETE') fail(409, 'This season is already complete.');

  const isUser1 = id(fresh.user1) === id(viewerId);
  const partnerKey = isUser1 ? 'user2Perspective' : 'user1Perspective';
  const partnerId = isUser1 ? fresh.user2 : fresh.user1;
  const partnerName = isUser1 ? (fresh.user2DisplayName || 'Your friend') : (fresh.user1DisplayName || 'Your friend');
  const senderName = actorLabel(fresh, viewerId);
  const partnerPerspective = fresh[partnerKey];
  if (!partnerPerspective) fail(404, 'Contract not found');

  const debited = await User.findOneAndUpdate(
    { _id: viewerId, auraBalance: { $gte: COVER_TAB_COST } },
    { $inc: { auraBalance: -COVER_TAB_COST } },
    { returnDocument: 'after' }
  ).select('auraBalance').lean();
  if (!debited) fail(400, `You need ${COVER_TAB_COST} Aura to cover ${partnerName}’s tab.`);

  const now = new Date();
  const debtBefore = calculateDebtState(partnerPerspective, now);
  const hasDebtOrWanted = debtBefore.totalDebt > 0
    || debtBefore.isBankrupt
    || Boolean(partnerPerspective.recoveryRequired)
    || id(fresh.chaos?.wantedUserId) === id(partnerId);

  let mode = 'GRACE_EXTENSION';
  if (hasDebtOrWanted) {
    mode = 'WIPE_DEBT';
    partnerPerspective.baseDebt = 0;
    partnerPerspective.calculatedDebt = 0;
    partnerPerspective.daysMissed = 0;
    partnerPerspective.isBankrupt = false;
    partnerPerspective.isInWarningZone = false;
    partnerPerspective.recoveryRequired = false;
    partnerPerspective.daysUntilBankrupt = debtBefore.limit * 2;
    partnerPerspective.lastInteraction = now;
    partnerPerspective.pausedAt = null;
    partnerPerspective.pausedUntil = null;
    partnerPerspective.pauseNote = '';
    if (id(fresh.chaos?.wantedUserId) === id(partnerId)) {
      fresh.chaos.wantedUserId = null;
      fresh.chaos.wantedStartedAt = null;
      fresh.chaos.wantedUntil = null;
    }
  } else {
    mode = 'GRACE_EXTENSION';
    partnerPerspective.pausedAt = now;
    partnerPerspective.pausedUntil = new Date(now.getTime() + PAUSE_DURATION_MS);
    partnerPerspective.pauseNote = `Tab covered by ${senderName}`;
  }

  fresh.duoXP = (Number(fresh.duoXP) || 0) + 10;
  try {
    await fresh.save();
  } catch (err) {
    await User.updateOne({ _id: viewerId }, { $inc: { auraBalance: COVER_TAB_COST } }).catch(() => {});
    throw err;
  }

  await AuraTransaction.create({
    userId: viewerId,
    amount: -COVER_TAB_COST,
    type: 'COVER_TAB',
    description: mode === 'WIPE_DEBT'
      ? `Covered ${partnerName}’s tab (debt cleared)`
      : `Covered ${partnerName}’s tab (+48h grace)`,
    metadata: { friendshipId: id(fresh._id), mode }
  }).catch(() => {});

  const event = await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'TAB_COVERED',
    xp: 10,
    metadata: {
      mode,
      partnerName,
      clearedDebt: debtBefore.totalDebt,
      cost: COVER_TAB_COST
    }
  });

  const body = mode === 'WIPE_DEBT'
    ? `${senderName} quietly wiped your debt and covered your tab (+10 Duo XP).`
    : `${senderName} gifted you +48h of grace time on your clock (+10 Duo XP).`;
  await Notification.create({
    toUserId: partnerId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    contractEventId: event._id,
    type: 'CONTRACT_MESSAGE',
    title: `${senderName} covered your tab`,
    message: body
  }).catch(() => {});

  void sendPushToUser(partnerId, {
    title: `${senderName} covered your tab`,
    body,
    url: `/circle/${publicKey(fresh._id, 'contract')}?view=home&event=${id(event._id)}`,
    tag: `duo-${id(fresh._id)}`
  });

  const items = await enrichEvents([event.toObject()], fresh, viewerId);
  publishToUsers([fresh.user1, fresh.user2], 'duo:message', { friendshipId: id(fresh._id), eventId: id(event._id) });
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'tab' });
  publishToUser(partnerId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id), eventId: id(event._id) });

  return {
    success: true,
    mode,
    cost: COVER_TAB_COST,
    auraBalance: debited.auraBalance,
    duoXP: fresh.duoXP,
    item: items[0] || null
  };
};

module.exports = {
  POSTCARD_STYLES,
  CARE_PROMPTS,
  LOW_BATTERY_SIGNALS,
  PEACE_OFFERING_PROMPTS,
  COVER_TAB_COST,
  TWO_KEY_NOTE_COST,
  REACTION_EMOJIS,
  MOOD_OPTIONS,
  DUO_GIFTS,
  getStory,
  saveKeepsake,
  removeKeepsake,
  createCapsule,
  openCapsule,
  sendPostcard,
  sendPeaceOffering,
  acceptPeaceOffering,
  toggleMessageReaction,
  deleteContractMessage,
  setDuoMood,
  answerWeeklyReflection,
  pinWeeklyReflection,
  sendDuoGift,
  leaveCoffee,
  serializePauseState,
  activateLowBatteryPause,
  resumeFromLowBatteryPause,
  startBreatherPause,
  coverPartnerTab
};
