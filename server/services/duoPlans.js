const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const AuraTransaction = require('../models/AuraTransaction');
const { sendPushToUser } = require('./webPush');
const { publishToUser, publishToUsers } = require('./realtimeHub');

const duoUrl = (friendshipId) => {
  const { publicKey } = require('./clientViews');
  return `/circle/${publicKey(friendshipId, 'contract')}?view=home`;
};

const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const MAX_OPEN_PLANS = 8;
const MAX_SPECIAL_DATES = 6;
const HANGOUT_XP = 50;
const HANGOUT_AURA = 40;
const MAX_REWARDED_HANGOUTS_PER_DAY = 2;
const HANGOUT_REWARD_WINDOW_MS = 24 * 60 * 60 * 1000;
const PENDING_TTL_MS = 72 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const daysUntilDate = (dateKey, annual = false, now = new Date()) => {
  const match = DATE_RE.exec(String(dateKey || ''));
  if (!match) return null;
  const [, rawYear, rawMonth, rawDay] = match;
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (annual) {
    let target = Date.UTC(now.getUTCFullYear(), month - 1, day);
    if (target < todayUtc) {
      target = Date.UTC(now.getUTCFullYear() + 1, month - 1, day);
    }
    return Math.round((target - todayUtc) / 86400000);
  }
  const target = Date.UTC(year, month - 1, day);
  return Math.round((target - todayUtc) / 86400000);
};

const formatDateShort = (dateKey, annual) => {
  const match = DATE_RE.exec(String(dateKey || ''));
  if (!match) return String(dateKey || '');
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(annual ? {} : { year: 'numeric' }),
    timeZone: 'UTC'
  });
};

const serializeSpecialDates = (friendship, viewerId, now = new Date()) => {
  const viewer = id(viewerId);
  if (!viewer) return [];
  const raw = Array.isArray(friendship?.specialDates) ? friendship.specialDates : [];
  return raw
    .filter((item) => id(item.addedBy) === viewer)
    .map((item) => {
      const daysUntil = daysUntilDate(item.dateKey, Boolean(item.annual), now);
      return {
        id: id(item._id),
        title: String(item.title || ''),
        dateKey: String(item.dateKey || ''),
        annual: Boolean(item.annual),
        daysUntil,
        displayDate: formatDateShort(item.dateKey, Boolean(item.annual))
      };
    })
    .filter((item) => item.daysUntil !== null && item.daysUntil >= 0)
    .sort((a, b) => a.daysUntil - b.daysUntil);
};

const serializePlans = (friendship, viewerId) => {
  const viewer = id(viewerId);
  const raw = Array.isArray(friendship?.plans) ? friendship.plans : [];
  const open = raw
    .filter((item) => !item.completedAt)
    .map((item) => {
      const confirmedIds = (item.confirmedBy || []).map((v) => id(v));
      return {
        id: id(item._id),
        title: String(item.title || ''),
        when: String(item.when || ''),
        pinned: Boolean(item.pinned),
        addedByMe: id(item.addedBy) === viewer,
        myConfirmed: confirmedIds.includes(viewer),
        partnerConfirmed: confirmedIds.some((uid) => uid !== viewer),
        createdAt: item.createdAt || null
      };
    });

  const pinned = open.find((item) => item.pinned) || null;
  const hc = friendship?.hangoutCheck;
  const freshCheck = hc?.initiatedBy && hc?.initiatedAt && (Date.now() - new Date(hc.initiatedAt).getTime() < PENDING_TTL_MS);
  const pendingHangout = freshCheck
    ? {
        label: String(hc.label || 'Hung out in real life'),
        initiatedByMe: id(hc.initiatedBy) === viewer,
        initiatedAt: hc.initiatedAt
      }
    : null;

  return {
    items: open,
    pinned,
    pendingHangout,
    hangoutCount: Number(friendship?.hangoutCount) || 0,
    specialDates: serializeSpecialDates(friendship, viewerId)
  };
};

const rewardRealLifeHangout = async (fresh, viewerId, label) => {
  const recentRewarded = await ContractEvent.countDocuments({
    friendshipId: fresh._id,
    type: 'HANGOUT_CONFIRMED',
    aura: { $gt: 0 },
    createdAt: { $gte: new Date(Date.now() - HANGOUT_REWARD_WINDOW_MS) }
  });
  const canReward = recentRewarded < MAX_REWARDED_HANGOUTS_PER_DAY;
  const participants = await User.find({ _id: { $in: [fresh.user1, fresh.user2] } })
    .select('displayName equippedCharm')
    .lean();
  const hasOrbit = participants.some((u) => u.equippedCharm === 'ORBIT');
  const xpGain = canReward ? (hasOrbit ? Math.round(HANGOUT_XP * 1.2) : HANGOUT_XP) : 0;
  const baseAuraGain = canReward ? HANGOUT_AURA : 0;
  fresh.duoXP = (Number(fresh.duoXP) || 0) + xpGain;
  fresh.hangoutCount = (Number(fresh.hangoutCount) || 0) + 1;

  const cleanLabel = String(label || 'Hung out in real life').trim().slice(0, 100) || 'Hung out in real life';
  if (canReward) {
    for (const participant of participants) {
      const auraGain = HANGOUT_AURA + (participant.equippedCharm === 'EMBER' ? 10 : 0);
      await User.updateOne({ _id: participant._id }, { $inc: { auraBalance: auraGain } });
      await AuraTransaction.create({
        userId: participant._id,
        amount: auraGain,
        type: 'HANGOUT_CONFIRMED',
        description: `Hung out in real life: ${cleanLabel}`,
        metadata: { friendshipId: id(fresh._id) }
      }).catch(() => {});
    }
  }

  const dateStamp = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  fresh.keepsakes = [
    ...(fresh.keepsakes || []).slice(-39),
    {
      savedBy: viewerId,
      authorName: 'Together in real life',
      text: `${cleanLabel} · ${dateStamp}`,
      kind: 'NOTE',
      style: 'HANGOUT',
      createdAt: new Date()
    }
  ];

  await ContractEvent.create({
    friendshipId: fresh._id,
    userId: viewerId,
    type: 'HANGOUT_CONFIRMED',
    xp: xpGain,
    aura: baseAuraGain,
    metadata: { label: cleanLabel }
  }).catch(() => {});

  const recipientId = id(fresh.user1) === id(viewerId) ? fresh.user2 : fresh.user1;
  const memoryBody = canReward
    ? `${cleanLabel} · +${baseAuraGain} Aura & +${xpGain} Duo XP saved to your shelf.`
    : `${cleanLabel} saved to your shelf.`;
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    type: 'CONTRACT_MESSAGE',
    title: 'Real-life memory stamped!',
    message: memoryBody
  }).catch(() => {});
  void sendPushToUser(recipientId, {
    title: 'Real-life memory stamped!',
    body: memoryBody,
    url: duoUrl(fresh._id),
    tag: `plan-${id(fresh._id)}`
  });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });

  return { xp: xpGain, aura: baseAuraGain };
};

const addDuoPlan = async (friendship, viewerId, body = {}) => {
  const title = String(body.title || '').trim();
  const when = String(body.when || '').trim().slice(0, 40);
  const pin = Boolean(body.pin);
  if (!title || title.length > 100) fail(400, 'Add a short plan (up to 100 characters).');

  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const openCount = (fresh.plans || []).filter((item) => !item.completedAt).length;
  if (openCount >= MAX_OPEN_PLANS) fail(400, `Keep up to ${MAX_OPEN_PLANS} open plans at a time.`);

  if (pin) {
    for (const item of fresh.plans || []) item.pinned = false;
  }
  fresh.plans.push({
    title,
    when,
    addedBy: viewerId,
    pinned: pin || openCount === 0,
    confirmedBy: [],
    completedAt: null,
    createdAt: new Date()
  });
  await fresh.save();
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'plans' });
  return { success: true, plans: serializePlans(fresh, viewerId) };
};

const togglePinDuoPlan = async (friendship, viewerId, planId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const target = (fresh.plans || []).find((item) => id(item._id) === id(planId) && !item.completedAt);
  if (!target) fail(404, 'Plan not found.');
  const nextPinned = !target.pinned;
  for (const item of fresh.plans || []) item.pinned = false;
  target.pinned = nextPinned;
  await fresh.save();
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'plans' });
  return { success: true, plans: serializePlans(fresh, viewerId) };
};

const removeDuoPlan = async (friendship, viewerId, planId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const before = (fresh.plans || []).length;
  fresh.plans = (fresh.plans || []).filter((item) => id(item._id) !== id(planId));
  if (fresh.plans.length === before) fail(404, 'Plan not found.');
  await fresh.save();
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'plans' });
  return { success: true, plans: serializePlans(fresh, viewerId) };
};

const confirmDuoPlan = async (friendship, viewerId, planId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const target = (fresh.plans || []).find((item) => id(item._id) === id(planId) && !item.completedAt);
  if (!target) fail(404, 'Plan not found.');

  const viewer = id(viewerId);
  const confirmed = new Set((target.confirmedBy || []).map((v) => id(v)));
  confirmed.add(viewer);
  target.confirmedBy = [...confirmed];

  const bothConfirmed = confirmed.has(id(fresh.user1)) && confirmed.has(id(fresh.user2));
  let rewards = null;
  if (bothConfirmed) {
    const claimed = await Friendship.findOneAndUpdate(
      { _id: fresh._id, plans: { $elemMatch: { _id: target._id, completedAt: null } } },
      { $set: { 'plans.$.completedAt': new Date(), 'plans.$.pinned': false, 'plans.$.confirmedBy': [...confirmed] } },
      { returnDocument: 'after' }
    );
    if (!claimed) fail(409, 'This plan was already confirmed.');
    rewards = await rewardRealLifeHangout(claimed, viewerId, target.title);
    await claimed.save();
    publishToUsers([claimed.user1, claimed.user2], 'duo:update', { friendshipId: id(claimed._id), kind: 'plans' });
    return { success: true, completed: true, rewards, plans: serializePlans(claimed, viewerId) };
  } else {
    const recipientId = id(fresh.user1) === viewer ? fresh.user2 : fresh.user1;
    const planBody = `Confirm “${target.title}” in Plans to stamp the memory and both earn +${HANGOUT_AURA} Aura.`;
    await Notification.create({
      toUserId: recipientId,
      fromUserId: viewerId,
      friendshipId: fresh._id,
      type: 'CONTRACT_MESSAGE',
      title: 'Confirm you hung out!',
      message: planBody
    }).catch(() => {});
    void sendPushToUser(recipientId, {
      title: 'Confirm you hung out!',
      body: planBody,
      url: duoUrl(fresh._id),
      tag: `plan-${id(fresh._id)}`
    });
    publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });
  }

  await fresh.save();
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'plans' });
  return { success: true, completed: false, rewards, plans: serializePlans(fresh, viewerId) };
};

const confirmStandaloneHangout = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const viewer = id(viewerId);
  const label = String(body.label || '').trim().slice(0, 80);
  const hc = fresh.hangoutCheck;
  const activePending = hc?.initiatedBy && hc?.initiatedAt && (Date.now() - new Date(hc.initiatedAt).getTime() < PENDING_TTL_MS);

  if (activePending && id(hc.initiatedBy) !== viewer) {
    const finalLabel = hc.label || label || 'Hung out in real life';
    const claimed = await Friendship.findOneAndUpdate(
      { _id: fresh._id, 'hangoutCheck.initiatedBy': hc.initiatedBy, 'hangoutCheck.initiatedAt': hc.initiatedAt },
      { $set: { hangoutCheck: { initiatedBy: null, label: '', initiatedAt: null } } },
      { returnDocument: 'after' }
    );
    if (!claimed) fail(409, 'This hangout was already confirmed.');
    const rewards = await rewardRealLifeHangout(claimed, viewerId, finalLabel);
    await claimed.save();
    publishToUsers([claimed.user1, claimed.user2], 'duo:update', { friendshipId: id(claimed._id), kind: 'plans' });
    return { success: true, completed: true, rewards, plans: serializePlans(claimed, viewerId) };
  }

  const finalLabel = label || (activePending ? hc.label : '') || 'Hung out in real life';
  fresh.hangoutCheck = { initiatedBy: viewerId, label: finalLabel, initiatedAt: new Date() };
  const recipientId = id(fresh.user1) === viewer ? fresh.user2 : fresh.user1;
  const hangoutBody = `Tap confirm in Plans for “${finalLabel}”. Both earn +${HANGOUT_AURA} Aura & +${HANGOUT_XP} Duo XP.`;
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    type: 'CONTRACT_MESSAGE',
    title: 'We hung out!',
    message: hangoutBody
  }).catch(() => {});
  void sendPushToUser(recipientId, {
    title: 'We hung out!',
    body: hangoutBody,
    url: duoUrl(fresh._id),
    tag: `plan-${id(fresh._id)}`
  });

  await fresh.save();
  publishToUsers([fresh.user1, fresh.user2], 'duo:update', { friendshipId: id(fresh._id), kind: 'plans' });
  publishToUser(recipientId, 'notification:new', { type: 'CONTRACT_MESSAGE', friendshipId: id(fresh._id) });
  return { success: true, completed: false, rewards: null, plans: serializePlans(fresh, viewerId) };
};

const addSpecialDate = async (friendship, viewerId, body = {}) => {
  const title = String(body.title || '').trim();
  const dateKey = String(body.dateKey || '').trim();
  const annual = Boolean(body.annual);
  if (!title || title.length > 60) fail(400, 'Add a short label (up to 60 characters).');
  const days = daysUntilDate(dateKey, annual);
  if (days === null) fail(400, 'Choose a valid date.');
  if (!annual && days < 0) fail(400, 'Choose today or a future date.');

  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const mine = (fresh.specialDates || []).filter((item) => id(item.addedBy) === id(viewerId));
  if (mine.length >= MAX_SPECIAL_DATES) fail(400, `Keep up to ${MAX_SPECIAL_DATES} special dates per friend.`);

  fresh.specialDates.push({
    title,
    dateKey,
    annual,
    addedBy: viewerId,
    createdAt: new Date()
  });
  await fresh.save();
  return { success: true, plans: serializePlans(fresh, viewerId) };
};

const removeSpecialDate = async (friendship, viewerId, dateId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const viewer = id(viewerId);
  const before = (fresh.specialDates || []).length;
  fresh.specialDates = (fresh.specialDates || []).filter(
    (item) => !(id(item._id) === id(dateId) && id(item.addedBy) === viewer)
  );
  if (fresh.specialDates.length === before) fail(404, 'Special date not found.');
  await fresh.save();
  return { success: true, plans: serializePlans(fresh, viewerId) };
};

module.exports = {
  daysUntilDate,
  serializeSpecialDates,
  serializePlans,
  addDuoPlan,
  togglePinDuoPlan,
  removeDuoPlan,
  confirmDuoPlan,
  confirmStandaloneHangout,
  addSpecialDate,
  removeSpecialDate
};
