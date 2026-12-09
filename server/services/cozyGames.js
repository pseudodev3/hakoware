const { randomInt, randomUUID } = require('node:crypto');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');

const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const CHARM_PERKS = Object.freeze([
  { id: 'ORBIT', name: 'Orbit', title: 'Duo Booster', perk: '+20% Duo XP on check-ins & mini-games', tone: 'tangerine' },
  { id: 'GHOST', name: 'Ghost', title: 'Soft Landing', perk: 'Extra grace buffer on quiet days', tone: 'sky' },
  { id: 'EMBER', name: 'Ember', title: 'Warm Spark', perk: '+10 bonus Aura on mini-games & Daily Coaster flips', tone: 'honey' },
  { id: 'ECHO', name: 'Echo', title: 'Voice Resonance', perk: '+15 Duo XP on voice notes', tone: 'matcha' },
  { id: 'OATH', name: 'Oath', title: 'Keepsake Charm', perk: '+15 Duo XP on reflections & sealed notes', tone: 'berry' },
  { id: 'NO_SIGNAL', name: 'No Signal', title: 'Quiet Shield', perk: 'Cozy shield while on Low Battery mood', tone: 'sky' },
  { id: 'WATCHER', name: 'Watcher', title: 'Table Intel', perk: 'Highlights live card counts on the Duel table', tone: 'berry' },
  { id: 'MENACE', name: 'Menace', title: 'High Stakes', perk: '+10 bonus Aura on Card Duel finishes', tone: 'tangerine' }
]);

const CHARM_IDS = new Set(CHARM_PERKS.map((item) => item.id));

const THIS_OR_THAT_DECKS = Object.freeze([
  {
    title: 'Cafe Vibe Check',
    pairs: [
      ['Iced coffee', 'Hot tea'],
      ['Window seat', 'Corner booth'],
      ['Sweet pastry', 'Savory snack'],
      ['Voice notes', 'Long texts'],
      ['Rainy Sunday', 'Sunny Saturday']
    ]
  },
  {
    title: 'After-Hours Energy',
    pairs: [
      ['Late night drive', 'Cozy movie in'],
      ['Spontaneous plan', 'Calendar invite'],
      ['Early bird', 'Night owl'],
      ['Cook at home', 'Midnight takeout'],
      ['Deep talk', 'Pure nonsense']
    ]
  },
  {
    title: 'Tiny Preferences',
    pairs: [
      ['Playlists', 'Podcasts'],
      ['Mountains', 'Ocean'],
      ['Bookstore', 'Arcade'],
      ['Cats', 'Dogs'],
      ['Overdressed', 'Hoodie forever']
    ]
  }
]);

const SAME_PAGE_PROMPTS = Object.freeze([
  { prompt: 'Our energy this week?', left: 'Sleepy cozy', right: 'Fully unhinged' },
  { prompt: 'Ideal Friday night together?', left: 'Couch & snacks', right: 'Out till 2am' },
  { prompt: 'How fast do we text back?', left: '0.2 seconds', right: '3 business days' },
  { prompt: 'Vacation vibe for us?', left: 'Zero itinerary', right: 'Color-coded spreadsheet' },
  { prompt: 'How dramatic are our stories?', left: 'Chill recap', right: 'Oscar-worthy' },
  { prompt: 'Cafe order energy?', left: 'Classic black coffee', right: '5-syrup iced creation' }
]);

const COASTER_QUOTES = Object.freeze([
  'Small check-ins outlast grand promises.',
  'Good friends make ordinary Tuesdays feel warmer.',
  'Someone at your table is glad you exist.',
  'Low effort, real care — always counts.',
  'The best friendships survive quiet weeks.'
]);

const todayKey = (now = new Date()) => now.toISOString().slice(0, 10);

const getPlayHub = async (userId) => {
  const user = await User.findById(userId).select('auraBalance inventory equippedCharm +lastCoasterFlipKey').lean();
  if (!user) fail(404, 'Account not found');
  const counts = {};
  for (const cardId of user.inventory || []) {
    if (CHARM_IDS.has(cardId)) counts[cardId] = (counts[cardId] || 0) + 1;
  }
  const ownedCharms = Object.keys(counts);
  const equippedCharm = user.equippedCharm && counts[user.equippedCharm] > 0 ? user.equippedCharm : null;
  return {
    auraBalance: Number(user.auraBalance) || 0,
    equippedCharm,
    ownedCharms,
    charmCounts: counts,
    perks: CHARM_PERKS,
    coasterFlippedToday: user.lastCoasterFlipKey === todayKey()
  };
};

const equipCharm = async (userId, cardId) => {
  const clean = cardId == null || cardId === '' ? null : String(cardId).trim().toUpperCase();
  if (clean && !CHARM_IDS.has(clean)) fail(400, 'Choose a valid Collectible Charm.');
  const user = await User.findById(userId).select('inventory').lean();
  if (!user) fail(404, 'Account not found');
  if (clean && !(user.inventory || []).includes(clean)) {
    fail(403, 'Unlock or trade for this Collectible Charm before equipping it.');
  }
  await User.updateOne({ _id: userId }, { $set: { equippedCharm: clean } });
  return { success: true, equippedCharm: clean, hub: await getPlayHub(userId) };
};

const flipDailyCoaster = async (userId, body = {}) => {
  const slot = Number(body.slot);
  if (!Number.isInteger(slot) || slot < 0 || slot > 2) fail(400, 'Pick one of the three coasters.');
  const key = todayKey();
  const claimed = await User.findOneAndUpdate(
    { _id: userId, lastCoasterFlipKey: { $ne: key } },
    { $set: { lastCoasterFlipKey: key } },
    { returnDocument: 'after' }
  ).select('auraBalance inventory equippedCharm').lean();
  if (!claimed) fail(429, 'You already flipped today’s cafe coaster. Come back tomorrow!');

  const ownedSet = new Set((claimed.inventory || []).filter((c) => CHARM_IDS.has(c)));
  const missing = CHARM_PERKS.map((c) => c.id).filter((c) => !ownedSet.has(c));
  const emberBonus = claimed.equippedCharm === 'EMBER' ? 10 : 0;
  const roll = randomInt(100);
  const quote = COASTER_QUOTES[randomInt(COASTER_QUOTES.length)];

  let reward;
  if (missing.length > 0 && roll < 50) {
    const droppedId = missing[randomInt(missing.length)];
    const dropped = CHARM_PERKS.find((c) => c.id === droppedId);
    const auraGain = 10 + emberBonus;
    const updated = await User.findByIdAndUpdate(
      userId,
      { $inc: { auraBalance: auraGain }, $push: { inventory: droppedId }, $addToSet: { cardDiscoveries: droppedId } },
      { returnDocument: 'after' }
    ).select('auraBalance').lean();
    reward = {
      type: 'CHARM_DROP',
      cardId: dropped.id,
      cardName: dropped.name,
      perk: dropped.perk,
      aura: auraGain,
      quote,
      auraBalance: updated.auraBalance
    };
  } else {
    const baseAura = [20, 25, 30][randomInt(3)];
    const auraGain = baseAura + emberBonus;
    const updated = await User.findByIdAndUpdate(
      userId,
      { $inc: { auraBalance: auraGain } },
      { returnDocument: 'after' }
    ).select('auraBalance').lean();
    reward = {
      type: 'AURA_DROP',
      aura: auraGain,
      emberBonus,
      quote,
      auraBalance: updated.auraBalance
    };
  }

  return { success: true, slot, reward, hub: await getPlayHub(userId) };
};

const serializeMiniGame = (friendship, viewerId) => {
  const mg = friendship?.miniGame;
  if (!mg || !mg.kind || !mg.roundId) return null;
  const isUser1 = id(friendship.user1) === id(viewerId);
  const myDone = Boolean(isUser1 ? mg.user1DoneAt : mg.user2DoneAt);
  const partnerDone = Boolean(isUser1 ? mg.user2DoneAt : mg.user1DoneAt);
  const myAnswers = isUser1 ? (mg.user1Answers || []) : (mg.user2Answers || []);
  const partnerAnswers = isUser1 ? (mg.user2Answers || []) : (mg.user1Answers || []);
  const unlocked = Boolean(myDone && partnerDone);

  if (mg.kind === 'THIS_OR_THAT') {
    const deck = THIS_OR_THAT_DECKS[mg.promptIndex % THIS_OR_THAT_DECKS.length];
    return {
      roundId: mg.roundId,
      kind: 'THIS_OR_THAT',
      title: deck.title,
      pairs: deck.pairs,
      myDone,
      partnerDone,
      unlocked,
      myAnswers: myDone ? myAnswers : [],
      partnerAnswers: unlocked ? partnerAnswers : null,
      score: unlocked ? mg.score : null,
      completedAt: mg.completedAt || null
    };
  }

  const item = SAME_PAGE_PROMPTS[mg.promptIndex % SAME_PAGE_PROMPTS.length];
  return {
    roundId: mg.roundId,
    kind: 'SAME_PAGE',
    prompt: item.prompt,
    left: item.left,
    right: item.right,
    myDone,
    partnerDone,
    unlocked,
    myValue: myDone ? Number(myAnswers[0]) : null,
    partnerValue: unlocked ? Number(partnerAnswers[0]) : null,
    score: unlocked ? mg.score : null,
    completedAt: mg.completedAt || null
  };
};

const startDuoMiniGame = async (friendship, viewerId, body = {}) => {
  const kind = String(body.kind || '').trim().toUpperCase();
  if (!['THIS_OR_THAT', 'SAME_PAGE'].includes(kind)) fail(400, 'Choose This or That or Same Page.');
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');

  const poolSize = kind === 'THIS_OR_THAT' ? THIS_OR_THAT_DECKS.length : SAME_PAGE_PROMPTS.length;
  const prevIndex = fresh.miniGame?.kind === kind ? Number(fresh.miniGame.promptIndex || 0) : -1;
  const nextIndex = (prevIndex + 1 + randomInt(Math.max(1, poolSize - 1))) % poolSize;

  fresh.miniGame = {
    roundId: randomUUID(),
    kind,
    promptIndex: nextIndex,
    startedBy: viewerId,
    user1Answers: [],
    user2Answers: [],
    user1DoneAt: null,
    user2DoneAt: null,
    score: null,
    completedAt: null,
    createdAt: new Date()
  };
  await fresh.save();
  return { success: true, miniGame: serializeMiniGame(fresh, viewerId) };
};

const submitDuoMiniGame = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  if (!fresh.miniGame?.kind || !fresh.miniGame?.roundId) fail(400, 'Start a mini-game round first.');

  const isUser1 = id(fresh.user1) === id(viewerId);
  const now = new Date();
  let parsed;
  if (fresh.miniGame.kind === 'THIS_OR_THAT') {
    const answers = body.answers;
    if (!Array.isArray(answers) || answers.length !== 5 || answers.some((v) => v !== 0 && v !== 1)) {
      fail(400, 'Tap all 5 quick picks to lock in your round.');
    }
    parsed = answers;
  } else {
    const val = Number(body.value);
    if (!Number.isFinite(val) || val < 0 || val > 100) fail(400, 'Slide between 0 and 100.');
    parsed = [Math.round(val)];
  }

  const alreadyComplete = Boolean(fresh.miniGame.completedAt);
  if (isUser1) {
    fresh.miniGame.user1Answers = parsed;
    fresh.miniGame.user1DoneAt = now;
  } else {
    fresh.miniGame.user2Answers = parsed;
    fresh.miniGame.user2DoneAt = now;
  }

  const bothDone = Boolean(fresh.miniGame.user1DoneAt && fresh.miniGame.user2DoneAt);
  let rewards = null;
  if (bothDone && !alreadyComplete) {
    let score = 0;
    if (fresh.miniGame.kind === 'THIS_OR_THAT') {
      let matches = 0;
      for (let i = 0; i < 5; i += 1) {
        if (fresh.miniGame.user1Answers[i] === fresh.miniGame.user2Answers[i]) matches += 1;
      }
      score = Math.round((matches / 5) * 100);
    } else {
      const diff = Math.abs(Number(fresh.miniGame.user1Answers[0]) - Number(fresh.miniGame.user2Answers[0]));
      score = Math.max(0, Math.round(100 - diff));
    }
    fresh.miniGame.score = score;
    fresh.miniGame.completedAt = now;

    const participants = await User.find({ _id: { $in: [fresh.user1, fresh.user2] } }).select('equippedCharm').lean();
    const hasOrbit = participants.some((u) => u.equippedCharm === 'ORBIT');
    const xpGain = hasOrbit ? 18 : 15;
    fresh.duoXP = (Number(fresh.duoXP) || 0) + xpGain;

    for (const participant of participants) {
      const auraGain = 10 + (participant.equippedCharm === 'EMBER' ? 10 : 0);
      await User.updateOne({ _id: participant._id }, { $inc: { auraBalance: auraGain } });
    }
    rewards = { xp: xpGain, aura: 10 };

    const label = fresh.miniGame.kind === 'THIS_OR_THAT' ? 'This or That' : 'Same Page';
    await ContractEvent.create({
      friendshipId: fresh._id,
      userId: viewerId,
      type: 'MINIGAME_COMPLETED',
      xp: xpGain,
      metadata: { kind: fresh.miniGame.kind, label, score }
    }).catch(() => {});

    const recipientId = isUser1 ? fresh.user2 : fresh.user1;
    await Notification.create({
      toUserId: recipientId,
      fromUserId: viewerId,
      friendshipId: fresh._id,
      type: 'CONTRACT_MESSAGE',
      title: `${label}: ${score}% in sync!`,
      message: `Both of you locked in — open your Duo booth to see the match.`
    }).catch(() => {});
  }

  await fresh.save();
  return {
    success: true,
    miniGame: serializeMiniGame(fresh, viewerId),
    rewards
  };
};

module.exports = {
  CHARM_PERKS,
  THIS_OR_THAT_DECKS,
  SAME_PAGE_PROMPTS,
  getPlayHub,
  equipCharm,
  flipDailyCoaster,
  serializeMiniGame,
  startDuoMiniGame,
  submitDuoMiniGame
};
