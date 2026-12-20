const crypto = require('crypto');
const { partnerEscrowAmount, wantedStateFor } = require('./wantedBounty');
const { maskFor } = require('./quietIdentity');
const { isFounderEmail } = require('../middleware/founder');

const toPlain = (value) => {
  if (!value) return {};
  if (typeof value.toObject === 'function') return value.toObject();
  return value;
};



const publicKey = (value, prefix = 'item') => {
  const raw = String(value || '');
  if (!raw) return null;
  return `${prefix}-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
};

const currentUserView = (value) => {
  const data = toPlain(value);
  return {
    _id: data._id,
    displayName: data.displayName,
    username: data.username,
    email: data.email,
    avatar: data.avatar || null,
    avatarFrame: data.avatarFrame || 'plain',
    cardFinish: data.cardFinish || 'classic',
    profileDecoration: data.profileDecoration || 'none',
    inventory: Array.isArray(data.inventory) ? data.inventory : [],
    auraBalance: Number(data.auraBalance) || 0,
    plusInterestAt: data.plusInterestAt || null,
    isTestAccount: Boolean(data.isTestAccount),
    ...(data.email && !data.isTestAccount && isFounderEmail(data.email) ? { isFounder: true } : {}),
    publicMask: data._id ? maskFor(data._id) : null,
    privacySettings: {
      optOutPublicBankruptcy: Boolean(data.privacySettings?.optOutPublicBankruptcy)
    }
  };
};

const participantView = (value) => {
  if (!value) return null;
  const data = toPlain(value);
  const id = data?._id || value;
  return {
    _id: id,
    displayName: data?.displayName,
    username: data?.username || null,
    avatar: data?.avatar || null,
    avatarFrame: data?.avatarFrame || 'plain'
  };
};

const perspectiveView = (value) => {
  const data = toPlain(value);
  return {
    baseDebt: Number(data.baseDebt) || 0,
    limit: Number(data.limit) || 7,
    lastInteraction: data.lastInteraction || null,
    recoveryRequired: Boolean(data.recoveryRequired),
    pausedAt: data.pausedAt || null,
    pausedUntil: data.pausedUntil || null,
    pauseNote: data.pauseNote || ''
  };
};

const seasonView = (value) => {
  const data = toPlain(value);
  return {
    number: Number(data.number) || 1,
    status: data.status || 'PENDING',
    startedAt: data.startedAt || null,
    endsAt: data.endsAt || null
  };
};

const chaosView = (value) => {
  const data = toPlain(value);
  const active = data.activeEvent ? toPlain(data.activeEvent) : null;
  return {
    level: Number(data.level) || 0,
    nextEventAt: data.nextEventAt || null,
    activeEvent: active ? {
      name: active.name,
      description: active.description,
      targetUserId: active.targetUserId || null,
      expiresAt: active.expiresAt || null
    } : null,
    wantedUserId: data.wantedUserId || null,
    wantedStartedAt: data.wantedStartedAt || null,
    wantedUntil: data.wantedUntil || null,
    wantedState: data.wantedUserId ? wantedStateFor(data.wantedUntil) : null,
    lastConsequence: data.lastConsequence || null
  };
};

const { daysUntilDate } = require('./duoPlans');

const storySummary = (data, viewerId = null) => {
  const started = data.season?.startedAt || data.createdAt || null;
  const daysTogether = started
    ? Math.max(1, Math.floor((Date.now() - new Date(started).getTime()) / 86400000) + 1)
    : 1;
  const keepsakes = Array.isArray(data.keepsakes) ? data.keepsakes : [];
  const capsules = Array.isArray(data.capsules) ? data.capsules : [];
  const now = Date.now();
  let sealedCapsuleCount = 0;
  let readyCapsuleCount = 0;
  for (const capsule of capsules) {
    if (!capsule.openedAt) {
      if (new Date(capsule.unlockAt).getTime() <= now) readyCapsuleCount += 1;
      else sealedCapsuleCount += 1;
    }
  }
  let upcomingSpecialDate = null;
  if (viewerId && Array.isArray(data.specialDates) && data.specialDates.length) {
    const viewerStr = String(viewerId);
    const soon = data.specialDates
      .filter((item) => String(item.addedBy || '') === viewerStr)
      .map((item) => ({
        title: String(item.title || ''),
        dateKey: String(item.dateKey || ''),
        annual: Boolean(item.annual),
        daysUntil: daysUntilDate(item.dateKey, Boolean(item.annual))
      }))
      .filter((item) => item.daysUntil !== null && item.daysUntil >= 0 && item.daysUntil <= 3)
      .sort((a, b) => a.daysUntil - b.daysUntil);
    upcomingSpecialDate = soon[0] || null;
  }
  return {
    daysTogether,
    seasonsCount: Number(data.season?.number) || 1,
    keepsakeCount: keepsakes.length,
    sealedCapsuleCount,
    readyCapsuleCount,
    ...(upcomingSpecialDate ? { upcomingSpecialDate } : {})
  };
};

const contractView = (value, viewerId = null) => {
  const data = toPlain(value);
  return {
    _id: data._id,
    contractKey: publicKey(data._id, 'contract'),
    user1: participantView(data.user1),
    user2: participantView(data.user2),
    user1DisplayName: data.user1DisplayName,
    user2DisplayName: data.user2DisplayName,
    status: data.status,
    templateId: data.templateId,
    duoXP: Number(data.duoXP) || 0,
    duoLevel: Number(data.duoLevel) || 1,
    duoTitle: data.duoTitle || 'New Contract',
    identity: { name: data.identity?.name || '', palette: data.identity?.palette || 'citron', cover: data.identity?.cover || 'monolith' },
    story: storySummary(data, viewerId),
    season: seasonView(data.season),
    chaos: chaosView(data.chaos),
    user1Perspective: perspectiveView(data.user1Perspective),
    user2Perspective: perspectiveView(data.user2Perspective)
  };
};

const recapView = (value) => {
  const data = toPlain(value);
  const template = toPlain(data.template);
  const duo = toPlain(data.duo);
  const weekly = toPlain(data.weekly);
  const season = toPlain(data.season);
  const chaos = data.chaos ? toPlain(data.chaos) : null;

  return {
    template: {
      id: template.id,
      name: template.name,
      limit: Number(template.limit) || 0,
      seasonDays: Number(template.seasonDays) || 0,
      chaos: Boolean(template.chaos)
    },
    duo: {
      xp: Number(duo.xp) || 0,
      level: Number(duo.level) || 1,
      title: duo.title || 'New Contract',
      progress: Number(duo.progress) || 0
    },
    weekly: {
      checkins: Number(weekly.checkins) || 0,
      voiceNotes: Number(weekly.voiceNotes) || 0,
      messages: Number(weekly.messages) || 0,
      miniGames: Number(weekly.miniGames) || 0,
      warmSeats: Number(weekly.warmSeats) || 0,
      hangouts: Number(weekly.hangouts) || 0,
      chaosSurvived: Number(weekly.chaosSurvived) || 0,
      chaosFailed: Number(weekly.chaosFailed) || 0,
      xpGained: Number(weekly.xpGained) || 0,
      dailyRhythm: Array.isArray(weekly.dailyRhythm)
        ? weekly.dailyRhythm.slice(0, 7).map((entry) => ({
            dayKey: String(entry?.dayKey || ''),
            count: Number(entry?.count) || 0
          }))
        : [],
      line: weekly.line
    },
    season: {
      checkins: Number(season.checkins) || 0,
      voiceNotes: Number(season.voiceNotes) || 0,
      messages: Number(season.messages) || 0,
      miniGames: Number(season.miniGames) || 0,
      warmSeats: Number(season.warmSeats) || 0,
      hangouts: Number(season.hangouts) || 0,
      keepsakes: Number(season.keepsakes) || 0,
      chaosSurvived: Number(season.chaosSurvived) || 0,
      chaosFailed: Number(season.chaosFailed) || 0,
      bankruptcies: Number(season.bankruptcies) || 0,
      xpGained: Number(season.xpGained) || 0,
      number: Number(season.number) || 1,
      status: season.status || 'PENDING',
      startedAt: season.startedAt || null,
      endsAt: season.endsAt || null
    },
    chaos: chaos ? {
      level: Number(chaos.level) || 0,
      activeEvent: chaos.activeEvent ? { name: chaos.activeEvent.name } : null,
      lastConsequence: chaos.lastConsequence || null
    } : null,
    players: Array.isArray(data.players)
      ? data.players.map((player) => ({
          displayName: player?.displayName,
          username: player?.username || null,
          avatar: player?.avatar || null,
          avatarFrame: player?.avatarFrame || 'none'
        }))
      : []
  };
};

const notificationView = (value) => {
  const data = toPlain(value);
  return {
    _id: data._id,
    type: data.type,
    title: data.title,
    message: data.message,
    ...(data.e2ee ? {
      e2eePreview: {
        envelope: data.e2ee,
        scopeId: String(data.e2eeScopeId || data.friendshipId || data.connectionId || ''),
        senderId: String(data.e2eeSenderId || data.fromUserId || ''),
        actorName: String(data.e2eeActorName || ''),
        kind: String(data.e2eeKind || 'TEXT')
      }
    } : {}),
    contractKey: publicKey(data.friendshipId, 'contract'),
    focusEventId: data.contractEventId || null,
    cardTradeId: data.cardTradeId || null,
    duelId: data.duelId || null,
    duelMatchId: data.duelMatchId || null,
    duelRevision: data.duelRevision ?? null,
    connectionId: data.connectionId || null,
    connectionRevision: data.connectionRevision ?? null,
    wallPieceId: data.wallPieceId || null,
    wallWeekKey: data.wallWeekKey || null,
    afterHoursActivityId: data.afterHoursActivityId || null,
    sparkPostId: data.sparkPostId || null,
    sparkReplyId: data.sparkReplyId || null,
    cosmeticOrderId: data.cosmeticOrderId || null,
    read: Boolean(data.read),
    createdAt: data.createdAt
  };
};

const voiceNoteInboxView = (value) => {
  const data = toPlain(value);
  return {
    _id: data._id,
    senderName: data.senderName,
    filePath: data.filePath,
    duration: Number(data.duration) || 0,
    listened: Boolean(data.listened),
    listenedAt: data.listenedAt || null,
    createdAt: data.createdAt
  };
};

const bountyArenaView = (value, viewerId) => {
  const data = toPlain(value);
  const viewer = String(viewerId || '');
  let viewerRole = 'VIEWER';

  if (String(data.targetId || '') === viewer) viewerRole = 'TARGET';
  else if (String(data.senderId || '') === viewer) viewerRole = 'SENDER';
  else if (String(data.hunterId || '') === viewer) viewerRole = 'HUNTER';
  else if (Boolean(data.viewerIsPartner)) viewerRole = 'PARTNER';

  const chaosAmount = Number(data.chaosAmount) || 0;
  const partnerAmount = partnerEscrowAmount(data);
  const source = data.source || (chaosAmount > 0 ? (partnerAmount > 0 ? 'COMBINED' : 'CHAOS') : 'PLAYER');

  const view = {
    _id: data._id,
    targetName: data.targetName,
    targetAvatar: data.targetAvatar || null,
    targetMasked: Boolean(data.targetMasked),
    targetMaskSeed: data.targetMaskSeed || null,
    amount: Number(data.amount) || 0,
    source,
    chaosAmount,
    partnerAmount,
    chaosLevel: Number(data.chaosLevel) || null,
    wantedState: chaosAmount > 0 ? wantedStateFor(data.wantedUntil) : null,
    targetBankrupt: Boolean(data.targetBankrupt),
    message: data.message || '',
    status: data.status,
    hunterName: data.hunterName || null,
    hunterMasked: Boolean(data.hunterMasked),
    huntExpiresAt: data.huntExpiresAt || null,
    viewerRole
  };

  if (viewerRole === 'TARGET') view.targetId = data.targetId;
  if (viewerRole === 'SENDER') view.senderId = data.senderId;
  if (viewerRole === 'HUNTER') {
    view.hunterId = data.hunterId;
    view.hunterBond = Number(data.hunterBond) || 0;
  }
  return view;
};

const publicGrudgeView = (friendship, identities = {}) => {
  const data = toPlain(friendship);
  const grudge = data.grudge || {};
  return {
    friendshipId: publicKey(data._id, 'grudge'),
    claimantName: identities.claimantName || grudge.claimantName,
    claimantAvatar: identities.claimantAvatar || null,
    claimantMasked: Boolean(identities.claimantMasked),
    claimantMaskSeed: identities.claimantMaskSeed || null,
    victimName: identities.victimName || grudge.victimName,
    victimAvatar: identities.victimAvatar || null,
    victimMasked: Boolean(identities.victimMasked),
    victimMaskSeed: identities.victimMaskSeed || null,
    createdAt: grudge.createdAt,
    expiresAt: grudge.expiresAt,
    originalClaimAmount: Number(grudge.originalClaimAmount) || 0
  };
};

const auraTransactionView = (value) => {
  const data = toPlain(value);
  return {
    _id: data._id,
    amount: Number(data.amount) || 0,
    description: data.description,
    createdAt: data.createdAt
  };
};

module.exports = {
  publicKey,
  currentUserView,
  contractView,
  recapView,
  notificationView,
  voiceNoteInboxView,
  bountyArenaView,
  publicGrudgeView,
  auraTransactionView
};
