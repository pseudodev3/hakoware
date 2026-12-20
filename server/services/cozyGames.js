const { randomInt, randomUUID } = require('node:crypto');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const AuraTransaction = require('../models/AuraTransaction');
const { publicKey } = require('./clientViews');
const { sendPushToUser } = require('./webPush');
const { publishToUsers } = require('./realtimeHub');

const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const CHARM_PERKS = Object.freeze([
  { id: 'ORBIT', name: 'Orbit', title: 'Duo Booster', perk: '+20% Duo XP on check-ins & mini-games', tone: 'tangerine' },
  { id: 'GHOST', name: 'Ghost', title: 'Soft Landing', perk: 'Extra grace buffer on quiet days', tone: 'sky' },
  { id: 'EMBER', name: 'Ember', title: 'Warm Spark', perk: '+10 bonus Aura on mini-games & Daily Coaster flips', tone: 'honey' },
  { id: 'ECHO', name: 'Echo', title: 'Voice Resonance', perk: '+15 Duo XP on voice notes', tone: 'matcha' },
  { id: 'OATH', name: 'Oath', title: 'Keepsake Charm', perk: '+15 Duo XP on keepsakes & sealed notes', tone: 'berry' },
  { id: 'NO_SIGNAL', name: 'No Signal', title: 'Quiet Shield', perk: 'Cozy shield while on Low Battery mood', tone: 'sky' },
  { id: 'WATCHER', name: 'Watcher', title: 'Table Intel', perk: 'Highlights live card counts on the Duel table', tone: 'berry' },
  { id: 'MENACE', name: 'Menace', title: 'High Stakes', perk: '+10 bonus Aura on Card Duel finishes', tone: 'tangerine' }
]);

const CHARM_IDS = new Set(CHARM_PERKS.map((item) => item.id));

const COASTER_QUOTES = Object.freeze([
  'Small check-ins outlast grand promises.',
  'Good friends make ordinary Tuesdays feel warmer.',
  'Someone at your table is glad you exist.',
  'Low effort, real care. Always counts.',
  'The best friendships survive quiet weeks.'
]);

const GAME_KINDS = Object.freeze(['CONNECT_FOUR', 'TIC_TAC_TOE', 'RPS']);
const GAME_LABELS = Object.freeze({
  CONNECT_FOUR: 'Four in a Row',
  TIC_TAC_TOE: 'Tic-Tac-Toe',
  TIC_TAC_TOE_BOLT: 'Bolt Tic-Tac-Toe',
  RPS: 'Rock Paper Scissors'
});
const isBoltTtt = (mg) => Boolean(
  mg?.kind === 'TIC_TAC_TOE' &&
  (mg.variant === 'BOLT' || (!mg.variant && ((mg.p1Trail?.length || 0) > 0 || (mg.p2Trail?.length || 0) > 0)))
);
const labelForGame = (mg) => (isBoltTtt(mg) ? GAME_LABELS.TIC_TAC_TOE_BOLT : (GAME_LABELS[mg?.kind] || 'Quick game'));

const C4_COLS = 6;
const C4_ROWS = 5;
const TTT_LINES = Object.freeze([
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
]);
const RPS_CHOICES = new Set(['ROCK', 'PAPER', 'SCISSORS']);
const RPS_BEATS = Object.freeze({ ROCK: 'SCISSORS', PAPER: 'ROCK', SCISSORS: 'PAPER' });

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
    await AuraTransaction.create({
      userId,
      amount: auraGain,
      type: 'DAILY_COASTER',
      description: `Daily coaster · ${dropped.name} charm`,
      idempotencyKey: `coaster:${userId}:${key}`,
      metadata: { slot, cardId: dropped.id, emberBonus }
    }).catch(() => {});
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
    await AuraTransaction.create({
      userId,
      amount: auraGain,
      type: 'DAILY_COASTER',
      description: 'Daily cafe coaster flip',
      idempotencyKey: `coaster:${userId}:${key}`,
      metadata: { slot, emberBonus }
    }).catch(() => {});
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

const findTttWin = (board, mark) => {
  for (const line of TTT_LINES) {
    if (board[line[0]] === mark && board[line[1]] === mark && board[line[2]] === mark) return line;
  }
  return null;
};

const findC4Win = (board, mark) => {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r += 1) {
    for (let c = 0; c < C4_COLS; c += 1) {
      if (board[r * C4_COLS + c] !== mark) continue;
      for (const [dr, dc] of dirs) {
        const line = [r * C4_COLS + c];
        for (let step = 1; step < 4; step += 1) {
          const nr = r + dr * step;
          const nc = c + dc * step;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS) break;
          if (board[nr * C4_COLS + nc] !== mark) break;
          line.push(nr * C4_COLS + nc);
        }
        if (line.length === 4) return line;
      }
    }
  }
  return null;
};

const mapWinner = (rawWinner, isUser1) => {
  if (!rawWinner) return null;
  if (rawWinner === 'DRAW') return 'DRAW';
  if (rawWinner === 'P1') return isUser1 ? 'YOU' : 'PARTNER';
  if (rawWinner === 'P2') return isUser1 ? 'PARTNER' : 'YOU';
  return null;
};

const serializeMiniGame = (friendship, viewerId) => {
  const mg = friendship?.miniGame;
  if (!mg || !mg.roundId || !GAME_KINDS.includes(mg.kind)) return null;
  const isUser1 = id(friendship.user1) === id(viewerId);
  const myNum = isUser1 ? 1 : 2;
  const finished = Boolean(mg.winner);
  const winner = mapWinner(mg.winner, isUser1);

  if (mg.kind === 'RPS') {
    const myChoice = isUser1 ? mg.p1Choice : mg.p2Choice;
    const partnerChoice = isUser1 ? mg.p2Choice : mg.p1Choice;
    const history = (mg.rpsHistory || []).map((entry) => ({
      round: entry.round,
      myChoice: isUser1 ? entry.p1 : entry.p2,
      partnerChoice: isUser1 ? entry.p2 : entry.p1,
      winner: mapWinner(entry.winner, isUser1)
    }));
    return {
      roundId: mg.roundId,
      kind: 'RPS',
      label: GAME_LABELS.RPS,
      round: Number(mg.rpsRound) || 1,
      myWins: Number(isUser1 ? mg.p1Wins : mg.p2Wins) || 0,
      partnerWins: Number(isUser1 ? mg.p2Wins : mg.p1Wins) || 0,
      myChoice: myChoice || null,
      partnerLocked: Boolean(partnerChoice),
      myTurn: !finished && !myChoice,
      history,
      winner,
      finished,
      completedAt: mg.completedAt || null
    };
  }

  const normalizedBoard = (mg.board || []).map((cell) => {
    if (!cell) return 0;
    return cell === myNum ? 1 : 2;
  });
  const myTrail = isUser1 ? (mg.p1Trail || []) : (mg.p2Trail || []);
  const partnerTrail = isUser1 ? (mg.p2Trail || []) : (mg.p1Trail || []);

  const bolt = isBoltTtt(mg);
  return {
    roundId: mg.roundId,
    kind: mg.kind,
    variant: mg.kind === 'TIC_TAC_TOE' ? (bolt ? 'BOLT' : 'CLASSIC') : null,
    label: labelForGame(mg),
    cols: mg.kind === 'CONNECT_FOUR' ? C4_COLS : 3,
    rows: mg.kind === 'CONNECT_FOUR' ? C4_ROWS : 3,
    board: normalizedBoard,
    myTurn: !finished && Number(mg.turn) === myNum,
    lastMove: mg.lastMove ?? null,
    winLine: mg.winLine || [],
    fadingMine: bolt && !finished && myTrail.length >= 3 ? myTrail[0] : null,
    fadingPartner: bolt && !finished && partnerTrail.length >= 3 ? partnerTrail[0] : null,
    winner,
    finished,
    completedAt: mg.completedAt || null
  };
};

const startDuoMiniGame = async (friendship, viewerId, body = {}) => {
  const kind = String(body.kind || '').trim().toUpperCase();
  if (!GAME_KINDS.includes(kind)) fail(400, 'Choose Four in a Row, Tic-Tac-Toe, or Rock Paper Scissors.');
  const rawVariant = String(body.variant || '').trim().toUpperCase();
  const variant = kind === 'TIC_TAC_TOE' ? (rawVariant === 'BOLT' ? 'BOLT' : 'CLASSIC') : null;
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const isUser1 = id(fresh.user1) === id(viewerId);
  const starterNum = isUser1 ? 1 : 2;

  fresh.miniGame = {
    roundId: randomUUID(),
    kind,
    variant,
    startedBy: viewerId,
    turn: starterNum,
    board: kind === 'CONNECT_FOUR' ? Array(C4_COLS * C4_ROWS).fill(0) : kind === 'TIC_TAC_TOE' ? Array(9).fill(0) : [],
    p1Trail: [],
    p2Trail: [],
    lastMove: null,
    winLine: [],
    rpsRound: 1,
    p1Wins: 0,
    p2Wins: 0,
    p1Choice: null,
    p2Choice: null,
    rpsHistory: [],
    winner: null,
    completedAt: null,
    createdAt: new Date()
  };
  fresh.markModified('miniGame');
  await fresh.save();
  return { success: true, miniGame: serializeMiniGame(fresh, viewerId) };
};

const finishMatchRewards = async (fresh, viewerId, winnerCode) => {
  const mg = fresh.miniGame;
  const participants = await User.find({ _id: { $in: [fresh.user1, fresh.user2] } }).select('equippedCharm').lean();
  const hasOrbit = participants.some((u) => u.equippedCharm === 'ORBIT');
  const xpGain = hasOrbit ? 18 : 15;
  fresh.duoXP = (Number(fresh.duoXP) || 0) + xpGain;

  const label = labelForGame(mg);
  const winnerId = winnerCode === 'P1' ? id(fresh.user1) : winnerCode === 'P2' ? id(fresh.user2) : null;
  for (const participant of participants) {
    const isWin = id(participant._id) === winnerId;
    const baseAura = winnerCode === 'DRAW' ? 12 : isWin ? 15 : 10;
    const auraGain = baseAura + (participant.equippedCharm === 'EMBER' ? 10 : 0);
    await User.updateOne({ _id: participant._id }, { $inc: { auraBalance: auraGain } });
    const outcomeLabel = winnerCode === 'DRAW' ? 'Draw' : isWin ? 'Win' : 'Match played';
    await AuraTransaction.create({
      userId: participant._id,
      amount: auraGain,
      type: 'MINIGAME_REWARD',
      description: `${label} · ${outcomeLabel}`,
      idempotencyKey: `minigame:${mg.roundId}:${participant._id}`,
      metadata: { friendshipId: fresh._id, kind: mg.kind, outcome: winnerCode === 'DRAW' ? 'DRAW' : isWin ? 'WIN' : 'PLAYED' }
    }).catch(() => {});
  }

  const scoreSummary = mg.kind === 'RPS' ? `${Math.max(mg.p1Wins, mg.p2Wins)}–${Math.min(mg.p1Wins, mg.p2Wins)}` : null;
  await ContractEvent.create({
    friendshipId: fresh._id,
    userId: winnerId || viewerId,
    type: 'MINIGAME_COMPLETED',
    xp: xpGain,
    metadata: {
      kind: mg.kind,
      label,
      outcome: winnerCode === 'DRAW' ? 'DRAW' : 'WIN',
      scoreSummary
    }
  }).catch(() => {});

  const recipientId = id(fresh.user1) === id(viewerId) ? fresh.user2 : fresh.user1;
  const finishBody = winnerCode === 'DRAW'
    ? `It’s a draw in ${label} (+${xpGain} Duo XP).`
    : `Match over in ${label}. Open your Duo booth for a rematch.`;
  await Notification.create({
    toUserId: recipientId,
    fromUserId: viewerId,
    friendshipId: fresh._id,
    type: 'CONTRACT_MESSAGE',
    title: `${label} finished!`,
    message: finishBody
  }).catch(() => {});
  void sendPushToUser(recipientId, {
    title: `${label} finished!`,
    body: finishBody,
    url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
    tag: `game-${id(fresh._id)}`
  });

  const viewerWon = winnerId && id(viewerId) === winnerId;
  return { xp: xpGain, aura: winnerCode === 'DRAW' ? 12 : viewerWon ? 15 : 10 };
};

const submitDuoMiniGame = async (friendship, viewerId, body = {}) => {
  const fresh = await Friendship.findById(friendship._id);
  if (!fresh) fail(404, 'Contract not found');
  const mg = fresh.miniGame;
  if (!mg?.roundId || !GAME_KINDS.includes(mg.kind)) fail(400, 'Start a game first.');
  if (mg.winner) fail(409, 'This match is finished. Start a rematch!');

  const isUser1 = id(fresh.user1) === id(viewerId);
  const myNum = isUser1 ? 1 : 2;
  const partnerId = isUser1 ? fresh.user2 : fresh.user1;
  const now = new Date();
  let rewards = null;

  if (mg.kind === 'CONNECT_FOUR') {
    if (Number(mg.turn) !== myNum) fail(409, 'Wait for your friend’s drop first.');
    const col = Number(body.col);
    if (!Number.isInteger(col) || col < 0 || col >= C4_COLS) fail(400, 'Tap a valid column.');
    const board = [...(mg.board || Array(C4_COLS * C4_ROWS).fill(0))];
    let placedIdx = -1;
    for (let r = C4_ROWS - 1; r >= 0; r -= 1) {
      const idx = r * C4_COLS + col;
      if (!board[idx]) {
        board[idx] = myNum;
        placedIdx = idx;
        break;
      }
    }
    if (placedIdx === -1) fail(400, 'That column is full. Pick another!');
    mg.board = board;
    mg.lastMove = placedIdx;

    const winLine = findC4Win(board, myNum);
    if (winLine) {
      mg.winLine = winLine;
      mg.winner = myNum === 1 ? 'P1' : 'P2';
      mg.completedAt = now;
      rewards = await finishMatchRewards(fresh, viewerId, mg.winner);
    } else if (board.every((cell) => cell !== 0)) {
      mg.winner = 'DRAW';
      mg.completedAt = now;
      rewards = await finishMatchRewards(fresh, viewerId, 'DRAW');
    } else {
      mg.turn = myNum === 1 ? 2 : 1;
      await Notification.create({
        toUserId: partnerId,
        fromUserId: viewerId,
        friendshipId: fresh._id,
        type: 'CONTRACT_MESSAGE',
        title: 'Your turn · Four in a Row',
        message: 'A disc just dropped. Tap a column in your Duo booth!'
      }).catch(() => {});
      void sendPushToUser(partnerId, {
        title: 'Your turn · Four in a Row',
        body: 'A disc just dropped. Tap a column in your Duo booth!',
        url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
        tag: `game-${id(fresh._id)}`
      });
    }
  } else if (mg.kind === 'TIC_TAC_TOE') {
    if (Number(mg.turn) !== myNum) fail(409, 'Wait for your friend’s move first.');
    const cell = Number(body.cell);
    if (!Number.isInteger(cell) || cell < 0 || cell > 8) fail(400, 'Tap an empty square.');
    const board = [...(mg.board || Array(9).fill(0))];
    if (board[cell] !== 0) fail(400, 'That square is already taken.');
    const bolt = isBoltTtt(mg);
    if (bolt) {
      const trail = isUser1 ? [...(mg.p1Trail || [])] : [...(mg.p2Trail || [])];
      if (trail.length >= 3) {
        const oldest = trail.shift();
        if (oldest >= 0 && oldest < 9 && board[oldest] === myNum) board[oldest] = 0;
      }
      trail.push(cell);
      if (isUser1) mg.p1Trail = trail;
      else mg.p2Trail = trail;
    }
    board[cell] = myNum;
    mg.board = board;
    mg.lastMove = cell;

    const winLine = findTttWin(board, myNum);
    if (winLine) {
      mg.winLine = winLine;
      mg.winner = myNum === 1 ? 'P1' : 'P2';
      mg.completedAt = now;
      rewards = await finishMatchRewards(fresh, viewerId, mg.winner);
    } else if (!bolt && board.every((value) => value !== 0)) {
      mg.winner = 'DRAW';
      mg.completedAt = now;
      rewards = await finishMatchRewards(fresh, viewerId, 'DRAW');
    } else {
      mg.turn = myNum === 1 ? 2 : 1;
      const tttTitle = `Your turn · ${labelForGame(mg)}`;
      await Notification.create({
        toUserId: partnerId,
        fromUserId: viewerId,
        friendshipId: fresh._id,
        type: 'CONTRACT_MESSAGE',
        title: tttTitle,
        message: 'Your friend made their move. Tap a square in your Duo booth!'
      }).catch(() => {});
      void sendPushToUser(partnerId, {
        title: tttTitle,
        body: 'Your friend made their move. Tap a square in your Duo booth!',
        url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
        tag: `game-${id(fresh._id)}`
      });
    }
  } else {
    const choice = String(body.choice || '').trim().toUpperCase();
    if (!RPS_CHOICES.has(choice)) fail(400, 'Pick Rock, Paper, or Scissors.');
    if (isUser1) {
      if (mg.p1Choice) fail(409, 'Your throw is already locked for this round.');
      mg.p1Choice = choice;
    } else {
      if (mg.p2Choice) fail(409, 'Your throw is already locked for this round.');
      mg.p2Choice = choice;
    }

    if (mg.p1Choice && mg.p2Choice) {
      const p1 = mg.p1Choice;
      const p2 = mg.p2Choice;
      let roundWinner = 'DRAW';
      if (p1 !== p2) {
        roundWinner = RPS_BEATS[p1] === p2 ? 'P1' : 'P2';
      }
      if (roundWinner === 'P1') mg.p1Wins = (Number(mg.p1Wins) || 0) + 1;
      if (roundWinner === 'P2') mg.p2Wins = (Number(mg.p2Wins) || 0) + 1;
      mg.rpsHistory = [...(mg.rpsHistory || []), { round: Number(mg.rpsRound) || 1, p1, p2, winner: roundWinner }];
      mg.p1Choice = null;
      mg.p2Choice = null;

      if (mg.p1Wins >= 2 || mg.p2Wins >= 2) {
        mg.winner = mg.p1Wins >= 2 ? 'P1' : 'P2';
        mg.completedAt = now;
        rewards = await finishMatchRewards(fresh, viewerId, mg.winner);
      } else {
        mg.rpsRound = (Number(mg.rpsRound) || 1) + 1;
      }
    } else {
      const rpsBody = `Round ${Number(mg.rpsRound) || 1} throw locked. Tap yours to clash!`;
      await Notification.create({
        toUserId: partnerId,
        fromUserId: viewerId,
        friendshipId: fresh._id,
        type: 'CONTRACT_MESSAGE',
        title: 'Rock · Paper · Scissors',
        message: rpsBody
      }).catch(() => {});
      void sendPushToUser(partnerId, {
        title: 'Rock · Paper · Scissors',
        body: rpsBody,
        url: `/circle/${publicKey(fresh._id, 'contract')}?view=home`,
        tag: `game-${id(fresh._id)}`
      });
    }
  }

  fresh.markModified('miniGame');
  await fresh.save();
  publishToUsers([fresh.user1, fresh.user2], 'duo:game', { friendshipId: id(fresh._id) });
  return {
    success: true,
    miniGame: serializeMiniGame(fresh, viewerId),
    rewards
  };
};

module.exports = {
  CHARM_PERKS,
  GAME_KINDS,
  GAME_LABELS,
  getPlayHub,
  equipCharm,
  flipDailyCoaster,
  serializeMiniGame,
  startDuoMiniGame,
  submitDuoMiniGame
};
