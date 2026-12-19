const mongoose = require('mongoose');
const ContractEvent = require('../models/ContractEvent');
const ContractMoment = require('../models/ContractMoment');
const VoiceNote = require('../models/VoiceNote');
const ChatImage = require('../models/ChatImage');
const Notification = require('../models/Notification');
const { eligibleForCheckin, performContractCheckin } = require('./contractCheckin');
const { getBountyDecisionRequirement } = require('./bountyEscrow');
const { serializeReactions, serializeMoods, serializeWeeklyReflection } = require('./duoRituals');
const { serializeMiniGame } = require('./cozyGames');
const { serializePlans } = require('./duoPlans');
const { clearRoomTyping, getRoomPresence, setRoomTyping } = require('./chatPresence');
const { publicKey } = require('./clientViews');
const { sendPushToUser } = require('./webPush');
const { publishToUser, publishToUsers } = require('./realtimeHub');
const { validateE2eeEnvelope } = require('./e2eeValidation');
const Friendship = require('../models/Friendship');
const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

const duoRoomKey = (friendship) => `duo:${id(friendship._id || friendship)}`;
const duoPartnerId = (friendship, viewerId) => (id(friendship.user1) === id(viewerId) ? id(friendship.user2) : id(friendship.user1));
const REPLYABLE_TYPES = Object.freeze(['MESSAGE', 'CARE_POSTCARD', 'CHECKIN_REPLY']);

const PAGE_SIZE = 40;
const MESSAGE_MAX_LENGTH = 1000;
const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const TIMELINE_TYPES = Object.freeze([
  'MESSAGE', 'CARE_POSTCARD', 'PEACE_OFFERING', 'KEEPSAKE_SAVED', 'CAPSULE_SEALED', 'WEEKLY_REFLECTION_UNLOCKED', 'DUO_GIFT', 'COFFEE_LEFT', 'LOW_BATTERY_PAUSED', 'LOW_BATTERY_RESUMED', 'BREATHER_STARTED', 'TAB_COVERED', 'WARM_SEAT_OVERLAP', 'MINIGAME_COMPLETED', 'HANGOUT_CONFIRMED', 'SIGNAL_FLARE', 'DUO_IDENTITY_CHANGED', 'CARD_TRADE_ACCEPTED', 'CHECKIN', 'VOICE_CHECKIN', 'CHECKIN_REPLY', 'CHECKIN_REACTION', 'POKE', 'MUTUAL_POKE',
  'CONTRACT_CREATED', 'CONTRACT_ACCEPTED', 'SEASON_STARTED', 'SEASON_COMPLETED', 'DUO_LEVEL_UP',
  'CHAOS_TRIGGERED', 'CHAOS_SURVIVED', 'CHAOS_FAILED', 'BANKRUPTCY',
  'BANKRUPTCY_RECOVERY_STARTED', 'BANKRUPTCY_RECOVERED', 'BOUNTY_REWARD', 'BOUNTY_ESCAPED',
  'HOT_SEAT_OPENED', 'HOT_SEAT_ANSWERED', 'HOT_SEAT_REVEALED',
  'SPLIT_DECISION_OPENED', 'SPLIT_DECISION_ANSWERED', 'SPLIT_DECISION_REVEALED',
  'DOUBLE_DARE_STARTED', 'DOUBLE_DARE_SENT', 'DOUBLE_DARE_REVEALED'
]);
const actorName = (actorId, friendship, viewerId) => {
  if (!actorId) return 'Hakoware';
  if (id(actorId) === id(viewerId)) return 'You';
  if (id(actorId) === id(friendship.user1)) return friendship.user1DisplayName || 'Your friend';
  if (id(actorId) === id(friendship.user2)) return friendship.user2DisplayName || 'Your friend';
  return 'Hakoware';
};

// This projection deliberately excludes raw event metadata and unrevealed moment answers.
const timelineView = (event, friendship, viewerId, voice = null, moment = null, keptEventIds = null, image = null) => {
  if (!event || !TIMELINE_TYPES.includes(event.type)) return null;
  const meta = event.metadata || {};
  const actor = actorName(event.userId, friendship, viewerId);
  const mine = id(event.userId) === id(viewerId);
  let text = '';
  switch (event.type) {
    case 'MESSAGE': text = meta.kind === 'VOICE' ? 'Voice message' : String(meta.text || ''); break;
    case 'CARE_POSTCARD': text = String(meta.text || ''); break;
    case 'PEACE_OFFERING': text = String(meta.text || ''); break;
    case 'KEEPSAKE_SAVED': text = `${actor} kept a moment on your shared shelf`; break;
    case 'CAPSULE_SEALED': text = meta.twoKey
      ? `${actor} sealed a Two-Key Note “${String(meta.title || 'a note')}”`
      : `${actor} sealed “${String(meta.title || 'a note')}” for later`; break;
    case 'WEEKLY_REFLECTION_UNLOCKED': text = 'This week’s reflection unlocked. Both answers are open'; break;
    case 'DUO_GIFT': text = `${actor} gifted ${String(meta.label || 'a Duo treat')}${meta.note ? `: “${meta.note}”` : ''}`; break;
    case 'COFFEE_LEFT': text = `${actor} was thinking of you and left a warm coffee (no reply needed)`; break;
    case 'LOW_BATTERY_PAUSED': text = `${actor} paused the clock for 48h to recharge${meta.note ? ` · “${meta.note}”` : ''}`; break;
    case 'LOW_BATTERY_RESUMED': text = `${actor} is back from recharging`; break;
    case 'BREATHER_STARTED': text = `${actor} started a 72-hour breather · Both clocks paused`; break;
    case 'TAB_COVERED': text = meta.mode === 'WIPE_DEBT'
      ? `${actor} covered ${String(meta.partnerName || 'their friend')}’s tab · Debt cleared`
      : `${actor} covered ${String(meta.partnerName || 'their friend')}’s tab · +48h grace gifted`; break;
    case 'WARM_SEAT_OVERLAP': text = meta.debtForgiven
      ? `${actor} pulled up a chair while ${String(meta.hostName || 'their friend')} was at the table · Warm Seat +${Number(meta.xp) || 10} Duo XP & 1d debt eased`
      : `${actor} pulled up a chair while ${String(meta.hostName || 'their friend')} was at the table · Warm Seat +${Number(meta.xp) || 10} Duo XP`; break;
    case 'MINIGAME_COMPLETED':
      text = meta.outcome === 'DRAW'
        ? `${String(meta.label || 'Quick game')} ended in a draw`
        : meta.outcome === 'WIN'
          ? `${actor} won ${String(meta.label || 'a quick game')}${meta.scoreSummary ? ` (${meta.scoreSummary})` : ''}`
          : `${String(meta.label || 'Mini-game')} finished`;
      break;
    case 'HANGOUT_CONFIRMED': text = `Hung out in real life: ${String(meta.label || 'together')}`; break;
    case 'SIGNAL_FLARE': text = `${actor} sent a Signal Flare`; break;
    case 'DUO_IDENTITY_CHANGED': text = meta.name ? `${actor} named your Duo ${meta.name}` : `${actor} refreshed your Duo’s look`; break;
    case 'CARD_TRADE_ACCEPTED': {
      const { CARD_CATALOG } = require('./cardCatalog');
      text = `Card swap · ${CARD_CATALOG[meta.offeredCardId]?.name || 'a card'} ↔ ${CARD_CATALOG[meta.requestedCardId]?.name || 'a card'}`;
      break;
    }
    case 'CHECKIN': case 'VOICE_CHECKIN':
      text = `${actor} ${event.type === 'VOICE_CHECKIN' ? 'sent a voice check-in' : 'checked in'}${meta.checkinStatus ? ` · ${String(meta.checkinStatus).toLowerCase().replace('_', ' ')}` : ''}${meta.note ? ` · ${meta.note}` : ''}`; break;
    case 'CHECKIN_REPLY': text = String(meta.text || ''); break;
    case 'CHECKIN_REACTION': text = `${actor} reacted ${meta.reaction || '👀'}`; break;
    case 'POKE': text = `${actor} poked ${mine ? 'your friend' : 'you'}`; break;
    case 'MUTUAL_POKE': text = 'You both hit Mutual Menace'; break;
    case 'CONTRACT_CREATED': text = 'Your contract began'; break;
    case 'CONTRACT_ACCEPTED': text = 'Your contract was accepted'; break;
    case 'SEASON_STARTED': text = `Season ${Number(meta.season) || 1} started`; break;
    case 'SEASON_COMPLETED': text = `Season ${Number(meta.season) || 1} completed`; break;
    case 'DUO_LEVEL_UP': text = `Your duo reached level ${Number(meta.level) || 1}${meta.title ? ` · ${meta.title}` : ''}`; break;
    case 'CHAOS_TRIGGERED': text = `${meta.name || 'An anomaly'} went live`; break;
    case 'CHAOS_SURVIVED': text = `${actor} survived ${meta.name || 'Chaos'}`; break;
    case 'CHAOS_FAILED': text = `${actor} lost to Chaos${meta.consequence ? ` · ${meta.consequence}` : ''}`; break;
    case 'BANKRUPTCY': text = `${actor} went bankrupt`; break;
    case 'BANKRUPTCY_RECOVERY_STARTED': text = `${actor} started recovery · one clean check-in remains`; break;
    case 'BANKRUPTCY_RECOVERED': text = `${actor} completed recovery`; break;
    case 'BOUNTY_REWARD': text = 'A bounty was claimed'; break;
    case 'BOUNTY_ESCAPED': text = 'A bounty was escaped'; break;
    default: {
      const label = event.type.startsWith('HOT_SEAT') ? 'Hot Seat' : event.type.startsWith('SPLIT_DECISION') ? 'Split Decision' : 'Double Dare';
      text = event.type.endsWith('REVEALED') ? `${label} revealed` : event.type.endsWith('ANSWERED') ? `${actor} locked a ${label} answer` : event.type.endsWith('SENT') ? `${actor} sent a ${label}` : `${label} opened`;
    }
  }
  const deleted = Boolean(meta.deletedAt);
  const committedVoice = !deleted && voice && (!voice.status || voice.status === 'COMMITTED')
    && id(voice.friendshipId) === id(friendship._id)
    && [id(friendship.user1), id(friendship.user2)].includes(id(voice.senderId));
  const committedImage = !deleted && image && image.status === 'COMMITTED'
    && id(image.friendshipId) === id(friendship._id)
    && [id(friendship.user1), id(friendship.user2)].includes(id(image.senderId));
  const reveal = event.type.endsWith('_REVEALED') && moment?.status === 'RESOLVED'
    && id(moment.friendshipId) === id(friendship._id);
  const messageKind = meta.kind === 'VOICE' ? 'VOICE' : meta.kind === 'IMAGE' ? 'IMAGE' : 'TEXT';
  return {
    id: id(event._id), type: deleted && event.type === 'CARE_POSTCARD' ? 'MESSAGE' : event.type, mine, actorName: actor, text: deleted ? '' : text,
    e2ee: !deleted && meta.e2ee ? meta.e2ee : null,
    deleted,
    deletedAt: deleted ? meta.deletedAt : null,
    editedAt: !deleted && meta.editedAt ? meta.editedAt : null,
    milestone: event.type === 'DUO_LEVEL_UP' ? { level: Number(meta.level) || 1, title: String(meta.title || '') } : event.type === 'SEASON_COMPLETED' ? { season: Number(meta.season) || 1 } : null,
    xp: Number(event.xp) || 0, createdAt: event.createdAt,
    kind: deleted ? 'TEXT' : (event.type === 'MESSAGE' ? messageKind : event.type === 'CARE_POSTCARD' ? 'POSTCARD' : null),
    kept: !deleted && Boolean(keptEventIds?.has(id(event._id))),
    reactions: !deleted && ['MESSAGE', 'CARE_POSTCARD', 'CHECKIN_REPLY'].includes(event.type) ? serializeReactions(meta.reactions, viewerId) : [],
    replyTo: !deleted && meta.replyTo?.id ? {
      id: String(meta.replyTo.id),
      mine: id(meta.replyTo.userId) === id(viewerId),
      actorName: actorName(meta.replyTo.userId, friendship, viewerId),
      kind: String(meta.replyTo.kind || 'TEXT'),
      text: String(meta.replyTo.text || ''),
      e2ee: meta.replyTo.e2ee || null,
      deleted: Boolean(meta.replyTo.deleted)
    } : null,
    postcard: !deleted && event.type === 'CARE_POSTCARD' ? {
      style: String(meta.style || 'THINKING'),
      label: String(meta.styleLabel || 'Thinking of you'),
      stamp: String(meta.stamp || 'Warm note'),
      tone: String(meta.tone || 'tangerine')
    } : null,
    peaceOffering: !deleted && event.type === 'PEACE_OFFERING' ? {
      accepted: Boolean(meta.acceptedAt),
      acceptedAt: meta.acceptedAt || null
    } : null,
    gift: event.type === 'DUO_GIFT' ? {
      id: String(meta.giftId || ''),
      label: String(meta.label || 'Duo treat'),
      tone: String(meta.tone || 'tangerine'),
      note: String(meta.note || ''),
      cost: Number(meta.cost) || 0
    } : null,
    receipt: !deleted && event.type === 'MESSAGE' && mine ? { status: meta.readAt ? 'READ' : 'SENT', readAt: meta.readAt || null } : null,
    checkin: !deleted && ['MESSAGE', 'CARE_POSTCARD'].includes(event.type) && meta.checkin?.status ? {
      status: meta.checkin.status,
      xp: Number(meta.checkin.xp) || 0,
      reason: String(meta.checkin.reason || '')
    } : null,
    voice: committedVoice ? {
      id: id(voice._id), audioUrl: `/api/voice-notes/${id(voice._id)}/audio`,
      duration: Number(voice.duration) || 0, listened: Boolean(voice.listened),
      isRecipient: id(voice.recipientId) === id(viewerId),
      encrypted: Boolean(voice.encrypted),
      e2ee: voice.encrypted ? (voice.e2ee || null) : null
    } : null,
    // Older voice check-ins did not store a note reference; expose that absence honestly.
    voiceUnavailable: !deleted && (event.type === 'VOICE_CHECKIN' || meta.kind === 'VOICE') && !committedVoice,
    image: committedImage ? {
      id: id(image._id),
      imageUrl: `/api/chat-images/${id(image._id)}/file`,
      width: image.width || null,
      height: image.height || null,
      encrypted: Boolean(image.encrypted),
      e2ee: image.encrypted ? (image.e2ee || null) : null
    } : null,
    imageUnavailable: !deleted && meta.kind === 'IMAGE' && !committedImage,
    moment: reveal ? {
      type: moment.type, prompt: moment.promptText,
      answers: (moment.responses || []).map((response) => ({ name: actorName(response.userId, friendship, viewerId), value: response.value }))
    } : null
  };
};

const enrichEvents = async (events, friendship, viewerId) => {
  const voiceIds = events.map((event) => event.metadata?.voiceNoteId).filter((value) => mongoose.isValidObjectId(value));
  const imageIds = events.map((event) => event.metadata?.imageId).filter((value) => mongoose.isValidObjectId(value));
  const momentIds = events.filter((event) => event.type.endsWith('_REVEALED')).map((event) => event.metadata?.momentId).filter((value) => mongoose.isValidObjectId(value));
  const [voices, images, moments] = await Promise.all([
    voiceIds.length ? VoiceNote.find({ _id: { $in: voiceIds }, friendshipId: friendship._id, $or: [{ status: 'COMMITTED' }, { status: { $exists: false } }] }).select('_id friendshipId senderId recipientId duration listened status encrypted e2ee').lean() : [],
    imageIds.length ? ChatImage.find({ _id: { $in: imageIds }, friendshipId: friendship._id, status: 'COMMITTED' }).select('_id friendshipId senderId width height status encrypted e2ee').lean() : [],
    momentIds.length ? ContractMoment.find({ _id: { $in: momentIds }, friendshipId: friendship._id, status: 'RESOLVED' }).select('friendshipId type status promptText responses').lean() : []
  ]);
  const voiceById = new Map(voices.map((voice) => [id(voice._id), voice]));
  const imageById = new Map(images.map((image) => [id(image._id), image]));
  const momentById = new Map(moments.map((moment) => [id(moment._id), moment]));
  const keptEventIds = new Set((friendship.keepsakes || []).map((item) => item.eventId ? id(item.eventId) : null).filter(Boolean));
  return events.map((event) => timelineView(
    event,
    friendship,
    viewerId,
    voiceById.get(id(event.metadata?.voiceNoteId)),
    momentById.get(id(event.metadata?.momentId)),
    keptEventIds,
    imageById.get(id(event.metadata?.imageId))
  )).filter(Boolean);
};

const checkinState = async (friendship, viewerId, source = 'TEXT') => {
  if (friendship.season?.status === 'COMPLETE') return { eligible: false, reason: 'Season complete. You can still talk here.' };
  if (!eligibleForCheckin(friendship, viewerId)) return { eligible: false, reason: 'Checked in. Keep the conversation going.' };
  if (await getBountyDecisionRequirement(friendship._id, viewerId)) return { eligible: false, needsAction: true, reason: 'Choose hunter credit or escape in Check in.' };
  const chaos = friendship.chaos?.activeEvent;
  if (id(chaos?.targetUserId) === id(viewerId) && chaos?.payload?.requiredSource && chaos.payload.requiredSource !== source) {
    return { eligible: false, needsVoice: true, reason: `${chaos.name} needs a voice check-in.` };
  }
  return { eligible: true, reason: 'Your next message also checks you in.' };
};

const loadTimeline = async (friendship, viewerId, { before, focus } = {}) => {
  const visibility = { $or: [{ type: { $ne: 'MESSAGE' } }, { userId: viewerId }, { 'metadata.notified': true }] };
  const filter = { friendshipId: friendship._id, type: { $in: TIMELINE_TYPES }, $and: [visibility] };
  if (before) {
    if (!mongoose.isValidObjectId(before)) fail(400, 'Invalid history cursor');
    const cursor = await ContractEvent.findOne({ _id: before, friendshipId: friendship._id, type: { $in: TIMELINE_TYPES } }).select('createdAt').lean();
    if (!cursor) fail(400, 'History cursor is no longer available');
    filter.$or = [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: before } }];
  }
  const events = await ContractEvent.find(filter).sort({ createdAt: -1, _id: -1 }).limit(PAGE_SIZE + 1).lean();
  const hasMore = events.length > PAGE_SIZE;
  const page = events.slice(0, PAGE_SIZE);
  let focused = null;
  if (focus) {
    if (!mongoose.isValidObjectId(focus)) fail(400, 'Invalid activity target');
    focused = await ContractEvent.findOne({ _id: focus, friendshipId: friendship._id, type: { $in: TIMELINE_TYPES }, $and: [visibility] }).lean();
  }
  const [items, focusItems, state] = await Promise.all([
    enrichEvents(page.slice().reverse(), friendship, viewerId),
    focused ? enrichEvents([focused], friendship, viewerId) : [],
    checkinState(friendship, viewerId)
  ]);
  return {
    items,
    hasMore,
    nextCursor: hasMore ? id(page[page.length - 1]._id) : null,
    focusItem: focusItems[0] || null,
    checkin: state,
    moods: serializeMoods(friendship, viewerId),
    pause: (() => {
      const nowMs = Date.now();
      const isUser1 = id(friendship.user1) === id(viewerId);
      const mineP = isUser1 ? friendship.user1Perspective : friendship.user2Perspective;
      const partnerP = isUser1 ? friendship.user2Perspective : friendship.user1Perspective;
      const side = (p) => {
        const untilMs = p?.pausedUntil ? new Date(p.pausedUntil).getTime() : 0;
        const active = Number.isFinite(untilMs) && untilMs > nowMs;
        return { active, pausedAt: active ? (p?.pausedAt || null) : null, pausedUntil: active ? new Date(untilMs) : null, remainingMs: active ? Math.max(0, untilMs - nowMs) : 0, note: active ? String(p?.pauseNote || '') : '' };
      };
      return { mine: side(mineP), partner: side(partnerP) };
    })(),
    weeklyReflection: serializeWeeklyReflection(friendship, viewerId),
    miniGame: serializeMiniGame(friendship, viewerId),
    plans: serializePlans(friendship, viewerId),
    muted: Boolean((friendship.mutedBy || []).some((entry) => id(entry) === id(viewerId))),
    presence: getRoomPresence(duoRoomKey(friendship), duoPartnerId(friendship, viewerId))
  };
};

const toggleDuoMute = async (friendship, viewerId) => {
  const viewerStr = id(viewerId);
  const currentlyMuted = (friendship.mutedBy || []).some((entry) => id(entry) === viewerStr);
  const update = currentlyMuted
    ? { $pull: { mutedBy: viewerId } }
    : { $addToSet: { mutedBy: viewerId } };
  await Friendship.updateOne({ _id: friendship._id }, update);
  return { success: true, muted: !currentlyMuted };
};

const updateDuoPresence = (friendship, viewerId, body = {}) => {
  const roomKey = duoRoomKey(friendship);
  const partnerId = duoPartnerId(friendship, viewerId);
  const prevViewerPresence = getRoomPresence(roomKey, viewerId);
  const nextTyping = Boolean(body?.typing);
  setRoomTyping(roomKey, viewerId, nextTyping);
  if (prevViewerPresence.typing !== nextTyping || !prevViewerPresence.online) {
    publishToUser(partnerId, 'duo:presence', {
      friendshipId: id(friendship._id),
      presence: getRoomPresence(roomKey, viewerId)
    });
  }
  return {
    presence: getRoomPresence(roomKey, partnerId)
  };
};

const editMessage = async (friendship, viewerId, eventId, body = {}) => {
  if (!mongoose.isValidObjectId(eventId)) fail(400, 'Choose a valid message to edit.');
  const nextE2ee = body?.e2ee ? validateE2eeEnvelope(body.e2ee) : null;
  const nextText = nextE2ee ? '' : (typeof body?.text === 'string' ? body.text.trim() : '');
  if (!nextE2ee && !nextText) fail(400, 'Message cannot be empty.');
  if (nextText.length > MESSAGE_MAX_LENGTH) fail(400, `Keep messages under ${MESSAGE_MAX_LENGTH} characters`);

  const event = await ContractEvent.findOne({
    _id: eventId,
    friendshipId: friendship._id,
    type: 'MESSAGE'
  });
  if (!event) fail(404, 'Message not found in this conversation.');
  if (id(event.userId) !== id(viewerId)) fail(403, 'You can only edit your own messages.');
  if (event.metadata?.deletedAt) fail(409, 'This message was deleted.');
  if (event.metadata?.kind === 'VOICE') fail(400, 'Voice messages cannot be edited.');
  if (Date.now() - new Date(event.createdAt).getTime() > MESSAGE_EDIT_WINDOW_MS) {
    fail(409, 'Messages can only be edited within 15 minutes of sending.');
  }

  const now = new Date();
  await ContractEvent.updateOne(
    { _id: event._id },
    {
      $set: {
        'metadata.text': nextE2ee ? null : nextText,
        'metadata.e2ee': nextE2ee,
        'metadata.editedAt': now
      }
    }
  );
  await ContractEvent.updateMany(
    { friendshipId: friendship._id, 'metadata.replyTo.id': id(event._id) },
    {
      $set: nextE2ee
        ? { 'metadata.replyTo.text': '', 'metadata.replyTo.e2ee': nextE2ee }
        : { 'metadata.replyTo.text': nextText.replace(/\s+/g, ' ').slice(0, 140), 'metadata.replyTo.e2ee': null }
    }
  ).catch(() => {});

  const fresh = await ContractEvent.findById(event._id).lean();
  const items = fresh ? await enrichEvents([fresh], friendship, viewerId) : [];
  publishToUsers([friendship.user1, friendship.user2], 'duo:edit', {
    friendshipId: id(friendship._id),
    eventId: id(event._id)
  });
  return { success: true, item: items[0] || null };
};

const normalizeMessage = (body) => {
  const clientId = String(body.clientId || '');
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(clientId)) fail(400, 'A message retry key is required');
  const e2ee = body.e2ee ? validateE2eeEnvelope(body.e2ee) : null;
  const text = e2ee ? '' : (typeof body.text === 'string' ? body.text.trim() : '');
  const voiceNoteId = body.voiceNoteId ? String(body.voiceNoteId) : null;
  const imageId = body.imageId ? String(body.imageId) : null;
  const replyToId = body.replyToId ? String(body.replyToId).trim() : null;
  if (voiceNoteId && !mongoose.isValidObjectId(voiceNoteId)) fail(400, 'Invalid voice note');
  if (imageId && !mongoose.isValidObjectId(imageId)) fail(400, 'Invalid photo');
  if (replyToId && !mongoose.isValidObjectId(replyToId)) fail(400, 'Invalid reply target');
  if (voiceNoteId && (text || e2ee || imageId)) fail(400, 'Send voice notes as separate messages');
  if (!text && !e2ee && !voiceNoteId && !imageId) fail(400, 'Write a message, add a photo, or record a voice note');
  if (text.length > MESSAGE_MAX_LENGTH) fail(400, `Keep messages under ${MESSAGE_MAX_LENGTH} characters`);
  return { clientId, text, e2ee, voiceNoteId, imageId, replyToId, kind: voiceNoteId ? 'VOICE' : imageId ? 'IMAGE' : 'TEXT' };
};

const sendMessage = async (friendship, viewerId, body) => {
  const input = normalizeMessage(body);
  const query = { friendshipId: friendship._id, userId: viewerId, type: 'MESSAGE', 'metadata.clientId': input.clientId };
  let event = await ContractEvent.findOne(query);
  let isNew = false;
  if (!event) {
    if (input.voiceNoteId) {
      const voice = await VoiceNote.findOne({ _id: input.voiceNoteId, friendshipId: friendship._id, senderId: viewerId, status: 'PENDING', expiresAt: { $gt: new Date() } });
      if (!voice) fail(409, 'Record a fresh voice message before sending');
    }
    if (input.imageId) {
      const img = await ChatImage.findOne({ _id: input.imageId, friendshipId: friendship._id, senderId: viewerId, status: 'PENDING', expiresAt: { $gt: new Date() } });
      if (!img) fail(409, 'Upload a fresh photo before sending');
    }
    let replyTo = null;
    if (input.replyToId) {
      const target = await ContractEvent.findOne({
        _id: input.replyToId,
        friendshipId: friendship._id,
        type: { $in: REPLYABLE_TYPES },
        $or: [{ type: { $ne: 'MESSAGE' } }, { userId: viewerId }, { 'metadata.notified': true }]
      }).select('_id userId type metadata').lean();
      if (!target) fail(404, 'That message is no longer available to reply to.');
      if (target.metadata?.deletedAt) fail(409, 'That message was deleted.');
      const isVoiceTarget = target.metadata?.kind === 'VOICE';
      const isImageTarget = target.metadata?.kind === 'IMAGE';
      const targetE2ee = target.metadata?.e2ee || null;
      const targetText = targetE2ee ? '' : String(target.metadata?.text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      replyTo = {
        id: id(target._id),
        userId: id(target.userId),
        kind: target.type === 'CARE_POSTCARD' ? 'POSTCARD' : (isVoiceTarget ? 'VOICE' : isImageTarget ? 'IMAGE' : 'TEXT'),
        text: targetE2ee
          ? ''
          : isVoiceTarget
            ? 'Voice message'
            : isImageTarget && !targetText
              ? 'Photo'
              : targetText,
        ...(targetE2ee ? { e2ee: targetE2ee } : {})
      };
    }
    try {
      event = await ContractEvent.create({ friendshipId: friendship._id, userId: viewerId, type: 'MESSAGE', metadata: {
        clientId: input.clientId, kind: input.kind, text: input.e2ee ? null : (input.text || null),
        ...(input.e2ee ? { e2ee: input.e2ee } : {}),
        voiceNoteId: input.voiceNoteId || null,
        imageId: input.imageId || null,
        ...(replyTo ? { replyTo } : {}),
        checkin: { status: 'PENDING' }
      } });
      isNew = true;
    } catch (error) {
      if (error.code !== 11000) throw error;
      event = await ContractEvent.findOne(query);
      if (!event) fail(409, 'This message is already in your conversation');
    }
  }
  if (isNew) {
    if (input.voiceNoteId) {
      const voice = await VoiceNote.findOneAndUpdate({ _id: input.voiceNoteId, friendshipId: friendship._id, senderId: viewerId, status: 'PENDING' }, { $set: { status: 'COMMITTED', expiresAt: null } }, { returnDocument: 'after' });
      if (!voice) {
        await ContractEvent.deleteOne({ _id: event._id });
        fail(409, 'Voice message expired. Record it again.');
      }
    }
    if (input.imageId) {
      const committedImg = await ChatImage.findOneAndUpdate({ _id: input.imageId, friendshipId: friendship._id, senderId: viewerId, status: 'PENDING' }, { $set: { status: 'COMMITTED', expiresAt: null } }, { returnDocument: 'after' });
      if (!committedImg) {
        await ContractEvent.deleteOne({ _id: event._id });
        fail(409, 'Photo expired. Choose it again.');
      }
    }
    let outcome = { status: 'SOCIAL_ONLY' };
    const source = input.kind === 'VOICE' ? 'VOICE' : 'TEXT';
    try {
      const state = await checkinState(friendship, viewerId, source);
      if (state.eligible) {
        const result = await performContractCheckin(friendship._id, viewerId, { source, voiceNoteId: input.voiceNoteId, messageEventId: event._id });
        outcome = { status: 'CHECKED_IN', xp: Number(result.game?.xp) || 0 };
      } else if (state.needsAction || state.needsVoice) outcome = { status: 'NEEDS_ACTION', reason: state.reason };
    } catch (error) {
      // Delivery survives a check-in conflict. Progression keeps the existing server rules.
      outcome = error.message === 'You already checked in today' ? { status: 'SOCIAL_ONLY' } : { status: 'NEEDS_ACTION', reason: Number(error.status) >= 400 && Number(error.status) < 500 ? error.message : 'Message sent. Check-in could not complete; use Check in to retry.' };
      if (!error.status) console.error('Message check-in failed:', error.message);
    }
    await ContractEvent.updateOne({ _id: event._id }, { $set: { 'metadata.checkin': outcome } });
    event.metadata = { ...event.metadata, checkin: outcome };
  }
  const recipientId = id(friendship.user1) === id(viewerId) ? friendship.user2 : friendship.user1;
  const sender = actorName(viewerId, friendship, recipientId);
  if (!event.metadata.notified) {
    const isEncrypted = Boolean(event.metadata.e2ee);
    const previewSnippet = event.metadata.kind === 'VOICE'
      ? 'Voice message'
      : event.metadata.kind === 'IMAGE'
        ? (isEncrypted ? 'Sent a photo' : (event.metadata.text ? `Photo: ${String(event.metadata.text).slice(0, 110)}` : 'Sent a photo'))
        : (isEncrypted ? 'Sent a message' : String(event.metadata.text || '').slice(0, 120));
    // Keep one unread notification per conversation, pointing at the latest message.
    try {
      await Notification.updateOne({
        toUserId: recipientId, friendshipId: friendship._id, type: 'CONTRACT_MESSAGE', read: false,
        createdAt: { $lte: event.createdAt }
      }, { $set: {
        fromUserId: viewerId, contractEventId: event._id, title: 'Message from your friend',
        message: `${sender}: ${previewSnippet}`,
        e2ee: event.metadata.e2ee || null,
        e2eeScopeId: isEncrypted ? id(friendship._id) : null,
        e2eeSenderId: isEncrypted ? id(viewerId) : null,
        e2eeActorName: sender,
        e2eeKind: event.metadata.kind || 'TEXT',
        createdAt: event.createdAt
      } }, { upsert: true });
    } catch (error) {
      // A newer unread message (or a concurrent retry) already owns the notification.
      if (error.code !== 11000) throw error;
    }
    await ContractEvent.updateOne({ _id: event._id }, { $set: { 'metadata.notified': true } });
    const recipientMuted = (friendship.mutedBy || []).some((entry) => id(entry) === id(recipientId));
    void sendPushToUser(recipientId, {
      title: sender,
      body: event.metadata.kind === 'VOICE'
        ? 'Sent a voice message'
        : event.metadata.kind === 'IMAGE'
          ? (isEncrypted ? 'Sent a photo' : (event.metadata.text ? `Sent a photo: ${String(event.metadata.text).slice(0, 140)}` : 'Sent a photo'))
          : (isEncrypted ? 'Sent a message' : String(event.metadata.text || '').slice(0, 160)),
      url: `/circle/${publicKey(friendship._id, 'contract')}?view=home&event=${id(event._id)}`,
      tag: `duo-${id(friendship._id)}-${id(event._id)}`,
      ...(isEncrypted ? {
        e2eePush: {
          envelope: event.metadata.e2ee,
          scopeId: id(friendship._id),
          senderId: id(viewerId),
          userId: id(recipientId),
          kind: event.metadata.kind || 'TEXT'
        }
      } : {})
    }, { muted: recipientMuted });
  }
  clearRoomTyping(duoRoomKey(friendship), viewerId);
  publishToUsers([friendship.user1, friendship.user2], 'duo:message', {
    friendshipId: id(friendship._id),
    eventId: id(event._id)
  });
  publishToUser(recipientId, 'notification:new', {
    type: 'CONTRACT_MESSAGE',
    friendshipId: id(friendship._id),
    eventId: id(event._id)
  });
  const items = await enrichEvents([event.toObject()], friendship, viewerId);
  return { success: true, item: items[0], duplicate: !isNew };
};
module.exports = { loadTimeline, sendMessage, editMessage, toggleDuoMute, updateDuoPresence, timelineView, enrichEvents, normalizeMessage, TIMELINE_TYPES, checkinState };
