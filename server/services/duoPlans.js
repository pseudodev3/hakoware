const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');

const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const MAX_OPEN_PLANS = 8;
const HANGOUT_XP = 50;
const HANGOUT_AURA = 40;
const PENDING_TTL_MS = 72 * 60 * 60 * 1000;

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
    hangoutCount: Number(friendship?.hangoutCount) || 0
  };
};

const rewardRealLifeHangout = async (fresh, viewerId, label) => {
  const participants = await User.find({ _id: { $in: [fresh.user1, fresh.user2] } })
    .select('displayName equippedCharm')
    .lean();
  const hasOrbit = participants.some((u) => u.equippedCharm === 'ORBIT');
  const xpGain = hasOrbit ? Math.round(HANGOUT_XP * 1.2) : HANGOUT_XP;
  fresh.duoXP = (Number(fresh.duoXP) || 0) + xpGain;
  fresh.hangoutCount = (Number(fresh.hangoutCount) || 0) + 1;

  for (const participant of participants) {
    const auraGain = HANGOUT_AURA + (participant.equippedCharm === 'EMBER' ? 10 : 0);
    await User.updateOne({ _id: participant._id }, { $inc: { auraBalance: auraGain } });
  }

  const cleanLabel = String(label || 'Hung out in real life').trim().slice(0, 100) || 'Hung out in real life';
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
    aura: HANGOUT_AURA,
    metadata: { label: cleanLabel }
  }).catch(() => {});

  const recipientId = id(fresh.user1) === id(viewerId) ? fresh.user2 : fresh.user1;
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    type: 'CONTRACT_MESSAGE',
    title: 'Real-life memory stamped!',
    message: `${cleanLabel} — +${HANGOUT_AURA} Aura & +${xpGain} Duo XP saved to your shelf.`
  }).catch(() => {});

  return { xp: xpGain, aura: HANGOUT_AURA };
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
  return { success: true, plans: serializePlans(fresh, viewerId) };
};

const removeDuoPlan = async (friendship, viewerId, planId) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const before = (fresh.plans || []).length;
  fresh.plans = (fresh.plans || []).filter((item) => id(item._id) !== id(planId));
  if (fresh.plans.length === before) fail(404, 'Plan not found.');
  await fresh.save();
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
    target.completedAt = new Date();
    target.pinned = false;
    rewards = await rewardRealLifeHangout(fresh, viewerId, target.title);
  } else {
    const recipientId = id(fresh.user1) === viewer ? fresh.user2 : fresh.user1;
    await Notification.create({
      toUserId: recipientId,
      fromUserId: viewerId,
      friendshipId: fresh._id,
      type: 'CONTRACT_MESSAGE',
      title: 'Confirm you hung out!',
      message: `Confirm “${target.title}” in Plans to stamp the memory and both earn +${HANGOUT_AURA} Aura.`
    }).catch(() => {});
  }

  await fresh.save();
  return { success: true, completed: bothConfirmed, rewards, plans: serializePlans(fresh, viewerId) };
};

const confirmStandaloneHangout = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const viewer = id(viewerId);
  const label = String(body.label || '').trim().slice(0, 80);
  const hc = fresh.hangoutCheck;
  const activePending = hc?.initiatedBy && hc?.initiatedAt && (Date.now() - new Date(hc.initiatedAt).getTime() < PENDING_TTL_MS);

  let completed = false;
  let rewards = null;

  if (activePending && id(hc.initiatedBy) !== viewer) {
    const finalLabel = hc.label || label || 'Hung out in real life';
    fresh.hangoutCheck = { initiatedBy: null, label: '', initiatedAt: null };
    rewards = await rewardRealLifeHangout(fresh, viewerId, finalLabel);
    completed = true;
  } else {
    const finalLabel = label || (activePending ? hc.label : '') || 'Hung out in real life';
    fresh.hangoutCheck = { initiatedBy: viewerId, label: finalLabel, initiatedAt: new Date() };
    const recipientId = id(fresh.user1) === viewer ? fresh.user2 : fresh.user1;
    await Notification.create({
      toUserId: recipientId,
      fromUserId: viewerId,
      friendshipId: fresh._id,
      type: 'CONTRACT_MESSAGE',
      title: 'We hung out!',
      message: `Tap confirm in Plans for “${finalLabel}” — both earn +${HANGOUT_AURA} Aura & +${HANGOUT_XP} Duo XP.`
    }).catch(() => {});
  }

  await fresh.save();
  return { success: true, completed, rewards, plans: serializePlans(fresh, viewerId) };
};

module.exports = {
  serializePlans,
  addDuoPlan,
  togglePinDuoPlan,
  removeDuoPlan,
  confirmDuoPlan,
  confirmStandaloneHangout
};
