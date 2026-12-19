const mongoose = require('mongoose');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const { calculateDebtState } = require('./debtState');
const { duoStateFromXP } = require('./duoXp');
const { createNotification } = require('./notificationDelivery');
const { publishToUser, publishToUsers } = require('./realtimeHub');

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const NUDGE_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const WARM_SEAT_XP = 10;
const ALLOWED_DURATIONS = Object.freeze([20, 30, 45]);

const OPEN_SEAT_TAGS = Object.freeze([
  { id: 'WALKING', label: 'Walking, up for a call' },
  { id: 'UNWINDING', label: 'Just unwinding' },
  { id: 'COFFEE_BREAK', label: 'Coffee break' },
  { id: 'QUICK_GAME', label: 'Down for a quick game' },
  { id: 'QUIET_COMPANY', label: 'Quiet company' }
]);

const TAG_MAP = new Map(OPEN_SEAT_TAGS.map((item) => [item.id, item]));
const idStr = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const utcDayKey = (date = new Date()) => new Date(date).toISOString().slice(0, 10);

const sanitizeNote = (value) => String(value || '')
  .replace(/[\r\n\t]+/g, ' ')
  .replace(/\s{2,}/g, ' ')
  .trim()
  .slice(0, 60);

const normalizeDuration = (value) => {
  const num = Number(value);
  if (ALLOWED_DURATIONS.includes(num)) return num;
  return 30;
};

const normalizeTag = (value) => {
  const key = String(value || '').trim().toUpperCase();
  return TAG_MAP.has(key) ? key : 'UNWINDING';
};

const formatSeatPayload = (seat, now = new Date()) => {
  if (!seat?.activeUntil) return null;
  const until = new Date(seat.activeUntil);
  if (Number.isNaN(until.getTime()) || until.getTime() <= now.getTime()) return null;
  const tagId = TAG_MAP.has(seat.tag) ? seat.tag : 'UNWINDING';
  return {
    tag: tagId,
    tagLabel: TAG_MAP.get(tagId).label,
    note: String(seat.note || '').slice(0, 60),
    startedAt: seat.startedAt || null,
    activeUntil: until,
    quietNudge: Boolean(seat.quietNudge),
    remainingMinutes: Math.max(1, Math.ceil((until.getTime() - now.getTime()) / MINUTE_MS))
  };
};

const getActiveFriendshipsFor = async (userId) => Friendship.find({
  status: 'ACTIVE',
  $or: [{ user1: userId }, { user2: userId }]
})
  .select('_id user1 user2 user1DisplayName user2DisplayName mutedBy lastWarmSeatDayKey warmSeatCount')
  .lean();

const getOpenSeatState = async (userId, now = new Date()) => {
  const uid = idStr(userId);
  if (!uid) return { self: null, seats: [], tags: OPEN_SEAT_TAGS, durations: ALLOWED_DURATIONS };

  const [selfUser, friendships] = await Promise.all([
    User.findById(uid).select('_id openSeat').lean(),
    getActiveFriendshipsFor(uid)
  ]);

  const self = formatSeatPayload(selfUser?.openSeat, now);
  if (!friendships.length) {
    return { self, seats: [], tags: OPEN_SEAT_TAGS, durations: ALLOWED_DURATIONS };
  }

  const partnerById = new Map();
  for (const f of friendships) {
    const partnerId = idStr(f.user1) === uid ? idStr(f.user2) : idStr(f.user1);
    if (partnerId && partnerId !== uid) partnerById.set(partnerId, f);
  }

  const partnerIds = [...partnerById.keys()];
  if (!partnerIds.length) {
    return { self, seats: [], tags: OPEN_SEAT_TAGS, durations: ALLOWED_DURATIONS };
  }

  const seatedPartners = await User.find({
    _id: { $in: partnerIds },
    'openSeat.activeUntil': { $gt: now }
  })
    .select('_id displayName username avatar avatarFrame openSeat')
    .lean();

  const todayKey = utcDayKey(now);
  const seats = seatedPartners
    .map((partner) => {
      const seat = formatSeatPayload(partner.openSeat, now);
      const friendship = partnerById.get(idStr(partner._id));
      if (!seat || !friendship) return null;
      return {
        friendshipId: idStr(friendship._id),
        userId: idStr(partner._id),
        displayName: partner.displayName || 'Your friend',
        username: partner.username || null,
        avatar: partner.avatar || null,
        avatarFrame: partner.avatarFrame || 'plain',
        tag: seat.tag,
        tagLabel: seat.tagLabel,
        note: seat.note,
        startedAt: seat.startedAt,
        activeUntil: seat.activeUntil,
        remainingMinutes: seat.remainingMinutes,
        warmSeatClaimedToday: friendship.lastWarmSeatDayKey === todayKey
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(a.activeUntil).getTime() - new Date(b.activeUntil).getTime());

  return {
    self,
    seats,
    tags: OPEN_SEAT_TAGS,
    durations: ALLOWED_DURATIONS
  };
};

const openUserSeat = async (userId, body = {}, now = new Date()) => {
  const uid = idStr(userId);
  const user = await User.findById(uid).select('_id displayName username openSeat +openSeatLastNudgeAt');
  if (!user) fail(404, 'User not found');

  const durationMinutes = normalizeDuration(body.durationMinutes);
  const tag = normalizeTag(body.tag);
  const note = sanitizeNote(body.note);
  const quietNudge = Boolean(body.quietNudge);
  const activeUntil = new Date(now.getTime() + durationMinutes * MINUTE_MS);

  const lastNudgeAt = user.openSeatLastNudgeAt ? new Date(user.openSeatLastNudgeAt) : null;
  const canNudge = quietNudge && (!lastNudgeAt || now.getTime() - lastNudgeAt.getTime() >= NUDGE_COOLDOWN_MS);

  user.openSeat = {
    activeUntil,
    startedAt: now,
    tag,
    note,
    quietNudge
  };
  if (canNudge) user.openSeatLastNudgeAt = now;
  await user.save();

  const friendships = await getActiveFriendshipsFor(uid);
  const partnerIds = friendships
    .map((f) => (idStr(f.user1) === uid ? idStr(f.user2) : idStr(f.user1)))
    .filter((pid) => pid && pid !== uid);

  publishToUsers([uid, ...partnerIds], 'table:open-seat', {
    actorId: uid,
    active: true,
    activeUntil
  });

  let nudgedCount = 0;
  if (canNudge && friendships.length) {
    const actorName = user.displayName || (user.username ? `@${user.username}` : 'A friend');
    const tagLabel = TAG_MAP.get(tag).label;
    const message = note
      ? `${tagLabel} · “${note}” (${durationMinutes}m)`
      : `${tagLabel} · Open for ${durationMinutes}m`;

    for (const friendship of friendships) {
      const partnerId = idStr(friendship.user1) === uid ? idStr(friendship.user2) : idStr(friendship.user1);
      if (!partnerId || partnerId === uid) continue;
      const muted = Array.isArray(friendship.mutedBy) && friendship.mutedBy.some((m) => idStr(m) === partnerId);
      if (muted) continue;
      try {
        const notif = await createNotification({
          toUserId: partnerId,
          fromUserId: user._id,
          type: 'OPEN_SEAT',
          title: `${actorName} is at the table`,
          message,
          friendshipId: friendship._id
        });
        publishToUser(partnerId, 'notification:new', {
          notificationId: idStr(notif._id),
          type: 'OPEN_SEAT',
          friendshipId: idStr(friendship._id)
        });
        nudgedCount += 1;
      } catch {
        /* Best-effort whisper nudge; never fail opening the seat. */
      }
    }
  }

  const state = await getOpenSeatState(uid, now);
  return { ...state, nudgedCount };
};

const closeUserSeat = async (userId, now = new Date()) => {
  const uid = idStr(userId);
  const user = await User.findById(uid).select('_id openSeat');
  if (!user) fail(404, 'User not found');

  user.openSeat = {
    activeUntil: null,
    startedAt: null,
    tag: null,
    note: '',
    quietNudge: false
  };
  await user.save();

  const friendships = await getActiveFriendshipsFor(uid);
  const partnerIds = friendships
    .map((f) => (idStr(f.user1) === uid ? idStr(f.user2) : idStr(f.user1)))
    .filter((pid) => pid && pid !== uid);

  publishToUsers([uid, ...partnerIds], 'table:open-seat', {
    actorId: uid,
    active: false
  });

  return getOpenSeatState(uid, now);
};

const easeOneDayOfDebt = (perspective, now) => {
  if (!perspective) return false;
  const state = calculateDebtState(perspective, now);
  if (state.totalDebt <= 0 || state.isBankrupt) return false;
  if (perspective.lastInteraction) {
    const shifted = Math.min(now.getTime(), new Date(perspective.lastInteraction).getTime() + DAY_MS);
    perspective.lastInteraction = new Date(shifted);
    return true;
  }
  if ((Number(perspective.baseDebt) || 0) > 0) {
    perspective.baseDebt = Math.max(0, (Number(perspective.baseDebt) || 0) - 1);
    return true;
  }
  return false;
};

const joinFriendSeat = async (userId, friendshipId, now = new Date()) => {
  const uid = idStr(userId);
  if (!mongoose.Types.ObjectId.isValid(friendshipId)) fail(400, 'Invalid Duo id');

  const friendship = await Friendship.findOne({
    _id: friendshipId,
    status: 'ACTIVE',
    $or: [{ user1: uid }, { user2: uid }]
  });
  if (!friendship) fail(404, 'Duo not found');

  const isUser1 = idStr(friendship.user1) === uid;
  const hostId = isUser1 ? idStr(friendship.user2) : idStr(friendship.user1);
  const hostUser = await User.findById(hostId).select('_id displayName openSeat').lean();
  const hostSeat = formatSeatPayload(hostUser?.openSeat, now);
  const hostName = hostUser?.displayName || (isUser1 ? friendship.user2DisplayName : friendship.user1DisplayName) || 'Your friend';

  if (!hostSeat) {
    return {
      friendshipId: idStr(friendship._id),
      hostActive: false,
      hostName,
      warmSeatAwarded: false,
      xpAwarded: 0,
      debtForgiven: false,
      duoXP: friendship.duoXP || 0,
      duoLevel: friendship.duoLevel || 1,
      duoTitle: friendship.duoTitle || 'New Contract'
    };
  }

  const todayKey = utcDayKey(now);
  const claimed = await Friendship.findOneAndUpdate(
    {
      _id: friendship._id,
      status: 'ACTIVE',
      lastWarmSeatDayKey: { $ne: todayKey }
    },
    {
      $set: { lastWarmSeatDayKey: todayKey },
      $inc: { warmSeatCount: 1, duoXP: WARM_SEAT_XP }
    },
    { new: true }
  );

  if (!claimed) {
    return {
      friendshipId: idStr(friendship._id),
      hostActive: true,
      hostName,
      warmSeatAwarded: false,
      xpAwarded: 0,
      debtForgiven: false,
      duoXP: friendship.duoXP || 0,
      duoLevel: friendship.duoLevel || 1,
      duoTitle: friendship.duoTitle || 'New Contract'
    };
  }

  const duo = duoStateFromXP(claimed.duoXP || 0);
  claimed.duoLevel = duo.level;
  claimed.duoTitle = duo.title;

  const easedUser1 = easeOneDayOfDebt(claimed.user1Perspective, now);
  const easedUser2 = easeOneDayOfDebt(claimed.user2Perspective, now);
  const debtForgiven = easedUser1 || easedUser2;
  await claimed.save();

  await ContractEvent.create({
    friendshipId: claimed._id,
    userId: new mongoose.Types.ObjectId(uid),
    type: 'WARM_SEAT_OVERLAP',
    xp: WARM_SEAT_XP,
    metadata: {
      hostId,
      hostName,
      tag: hostSeat.tag,
      debtForgiven,
      xp: WARM_SEAT_XP
    }
  });

  publishToUsers([uid, hostId], 'duo:update', {
    friendshipId: idStr(claimed._id),
    kind: 'warm-seat'
  });
  publishToUsers([uid, hostId], 'table:open-seat', {
    actorId: uid,
    friendshipId: idStr(claimed._id),
    warmSeat: true
  });

  return {
    friendshipId: idStr(claimed._id),
    hostActive: true,
    hostName,
    warmSeatAwarded: true,
    xpAwarded: WARM_SEAT_XP,
    debtForgiven,
    duoXP: claimed.duoXP,
    duoLevel: claimed.duoLevel,
    duoTitle: claimed.duoTitle
  };
};

module.exports = {
  OPEN_SEAT_TAGS,
  ALLOWED_DURATIONS,
  WARM_SEAT_XP,
  NUDGE_COOLDOWN_MS,
  getOpenSeatState,
  openUserSeat,
  closeUserSeat,
  joinFriendSeat
};
