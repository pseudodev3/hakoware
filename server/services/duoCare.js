const mongoose = require('mongoose');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const { checkinState, enrichEvents } = require('./contractTimeline');
const { performContractCheckin } = require('./contractCheckin');

const MAX_KEEPSAKES = 40;
const MAX_CAPSULES = 12;
const DAY_MS = 86400000;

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
  'Just checking in — how are you *actually* doing today?',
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
  const fromMe = id(capsule.senderId) === id(viewerId);
  const unlocked = new Date(capsule.unlockAt).getTime() <= now.getTime();
  const opened = Boolean(capsule.openedAt);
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
  return {
    story: {
      daysTogether,
      seasonsCount: Number(fresh.season?.number) || 1,
      duoLevel: Number(fresh.duoLevel) || 1,
      duoTitle: fresh.duoTitle || 'New Contract',
      duoName: fresh.identity?.name || '',
      keepsakeCount: keepsakes.length,
      sealedCapsuleCount: capsules.filter((c) => !c.opened && !c.unlocked).length,
      readyCapsuleCount: capsules.filter((c) => !c.opened && c.unlocked).length
    },
    keepsakes,
    capsules,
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
    eventId = event._id;
    const isVoice = event.type === 'MESSAGE' && event.metadata?.kind === 'VOICE';
    kind = event.type === 'CARE_POSTCARD' ? 'POSTCARD' : isVoice ? 'VOICE' : 'MESSAGE';
    style = event.metadata?.style || null;
    authorName = id(event.userId) === id(fresh.user1)
      ? (fresh.user1DisplayName || 'Your friend')
      : (fresh.user2DisplayName || 'Your friend');
    text = String(event.metadata?.text || (isVoice ? 'Saved voice message' : '')).trim().slice(0, 600);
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
  return { success: true, keepsakeCount: (updated.keepsakes || []).length };
};

const createCapsule = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const unlockInDays = Number(body.unlockInDays);
  if (!title || title.length > 80) fail(400, 'Give your sealed note a short title (1–80 characters).');
  if (!text || text.length > 800) fail(400, 'Write a sealed note of 1–800 characters.');
  if (![3, 7, 14, 30].includes(unlockInDays)) fail(400, 'Choose when your sealed note opens (3, 7, 14, or 30 days).');
  if ((fresh.capsules || []).length >= MAX_CAPSULES) {
    fail(409, `You can keep up to ${MAX_CAPSULES} sealed notes in one Duo.`);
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
    createdAt: now,
    openedAt: null
  });
  await fresh.save();
  const created = fresh.capsules[fresh.capsules.length - 1];

  await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'CAPSULE_SEALED',
    metadata: { capsuleId: created._id, title, unlockAt: unlockAt.toISOString() }
  }).catch(() => {});

  const recipientId = partnerIdFor(fresh, viewerId);
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    type: 'CONTRACT_MESSAGE',
    title: 'A sealed note for later',
    message: `${senderName} sealed “${title}” for you — opens in ${unlockInDays} days.`
  }).catch(() => {});

  return {
    success: true,
    capsule: serializeCapsule(created, viewerId, now)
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
  if (!capsule.openedAt) {
    capsule.openedAt = now;
    await fresh.save();
  }
  return {
    success: true,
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

  const items = await enrichEvents([event.toObject()], friendship, viewerId);
  return { success: true, duplicate: false, item: items[0] };
};

module.exports = {
  POSTCARD_STYLES,
  CARE_PROMPTS,
  getStory,
  saveKeepsake,
  removeKeepsake,
  createCapsule,
  openCapsule,
  sendPostcard
};
