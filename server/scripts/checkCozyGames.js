const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server-core');

const User = require('../models/User');
const Friendship = require('../models/Friendship');
const AuraTransaction = require('../models/AuraTransaction');

async function main() {
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.0.12' } });
  let server;
  try {
    await mongoose.connect(mongo.getUri(), { autoIndex: false });
    process.env.JWT_SECRET = randomBytes(32).toString('hex');

    const [ari, maya] = await User.create([
      { displayName: 'Ari', username: 'ari', email: 'ari@example.test', password: 'pw', auraBalance: 300, inventory: ['EMBER'], notificationPreferences: { email: false } },
      { displayName: 'Maya', username: 'maya', email: 'maya@example.test', password: 'pw', auraBalance: 100, inventory: [], notificationPreferences: { email: false } }
    ]);
    const duo = await Friendship.create({
      user1: ari._id, user2: maya._id,
      user1DisplayName: 'Ari', user2DisplayName: 'Maya',
      status: 'ACTIVE'
    });

    const app = express();
    app.use(express.json());
    app.use(require('../middleware/requestGuard'));
    app.use('/api/cosmetics', require('../routes/cosmetics'));
    app.use('/api/cards', require('../routes/cards'));
    app.use('/api/friendships', require('../routes/contractTimeline'));

    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const req = async (user, urlPath, body, method = body ? 'POST' : 'GET') => {
      const token = jwt.sign({ user: { id: String(user._id), v: 0 } }, process.env.JWT_SECRET);
      const res = await fetch(base + urlPath, {
        method,
        headers: { 'content-type': 'application/json', 'x-auth-token': token },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      return { status: res.status, data: await res.json() };
    };

    // 1. Aura Theme Unlock
    assert.equal((await req(maya, '/cosmetics/unlock-aura', { packId: 'nocturne' })).status, 400);
    const unlocked = await req(ari, '/cosmetics/unlock-aura', { packId: 'nocturne' });
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.data.auraBalance, 80);
    assert.equal(unlocked.data.shop.packs.find((p) => p.id === 'nocturne').owned, true);
    const dupUnlock = await req(ari, '/cosmetics/unlock-aura', { packId: 'nocturne' });
    assert.equal(dupUnlock.data.duplicate, true);

    // 2. Equipable Collectible Power-Up Charms + Daily Cafe Coaster Flip
    assert.equal((await req(maya, '/cards/charm', { cardId: 'EMBER' })).status, 403);
    assert.equal((await req(ari, '/cards/charm', { cardId: 'EMBER' })).data.equippedCharm, 'EMBER');
    const flip1 = await req(ari, '/cards/coaster/flip', { slot: 1 });
    assert.equal(flip1.status, 200);
    assert.ok(flip1.data.reward.aura >= 20, 'EMBER charm adds +10 bonus Aura on Coaster flip');
    assert.equal((await req(ari, '/cards/coaster/flip', { slot: 0 })).status, 429);

    // 3. Real Game 1: Four in a Row (6x5 gravity drop + turn guard + win detection)
    const c4Start = await req(ari, `/friendships/${duo._id}/minigame/start`, { kind: 'CONNECT_FOUR' });
    assert.equal(c4Start.status, 200);
    assert.equal(c4Start.data.miniGame.board.length, 30);
    assert.equal(c4Start.data.miniGame.myTurn, true);
    assert.equal((await req(maya, `/friendships/${duo._id}/minigame/submit`, { col: 0 })).status, 409, 'blocks out-of-turn drop');

    await req(ari, `/friendships/${duo._id}/minigame/submit`, { col: 0 });
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { col: 1 });
    await req(ari, `/friendships/${duo._id}/minigame/submit`, { col: 0 });
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { col: 1 });
    await req(ari, `/friendships/${duo._id}/minigame/submit`, { col: 0 });
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { col: 1 });
    const c4Win = await req(ari, `/friendships/${duo._id}/minigame/submit`, { col: 0 });
    assert.equal(c4Win.status, 200);
    assert.equal(c4Win.data.miniGame.winner, 'YOU');
    assert.equal(c4Win.data.miniGame.winLine.length, 4);
    assert.equal(c4Win.data.rewards.xp, 15);

    // 4a. Real Game 2a: Classic Tic-Tac-Toe (marks stay permanently -> supports draws!)
    const classicStart = await req(ari, `/friendships/${duo._id}/minigame/start`, { kind: 'TIC_TAC_TOE', variant: 'CLASSIC' });
    assert.equal(classicStart.data.miniGame.variant, 'CLASSIC');
    // Draw sequence: Ari 0, Maya 4, Ari 2, Maya 1, Ari 7, Maya 3, Ari 5, Maya 8, Ari 6 -> Draw!
    for (const [player, cell] of [[ari, 0], [maya, 4], [ari, 2], [maya, 1], [ari, 7], [maya, 3], [ari, 5], [maya, 8]]) {
      const step = await req(player, `/friendships/${duo._id}/minigame/submit`, { cell });
      assert.equal(step.data.miniGame.fadingMine, null, 'Classic Tic-Tac-Toe never fades pieces');
    }
    const classicDraw = await req(ari, `/friendships/${duo._id}/minigame/submit`, { cell: 6 });
    assert.equal(classicDraw.data.miniGame.winner, 'DRAW');
    assert.equal(classicDraw.data.rewards.aura, 12);

    // 4b. Real Game 2b: Bolt Tic-Tac-Toe (3-piece FIFO vanishing rule -> zero draws!)
    const boltStart = await req(ari, `/friendships/${duo._id}/minigame/start`, { kind: 'TIC_TAC_TOE', variant: 'BOLT' });
    assert.equal(boltStart.data.miniGame.variant, 'BOLT');
    await req(ari, `/friendships/${duo._id}/minigame/submit`, { cell: 0 });
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { cell: 4 });
    await req(ari, `/friendships/${duo._id}/minigame/submit`, { cell: 1 });
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { cell: 8 });
    const ttt3 = await req(ari, `/friendships/${duo._id}/minigame/submit`, { cell: 5 });
    assert.equal(ttt3.data.miniGame.fadingMine, 0, 'oldest mark (cell 0) is queued to vanish on move 4');
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { cell: 6 });
    const ttt4 = await req(ari, `/friendships/${duo._id}/minigame/submit`, { cell: 2 });
    assert.equal(ttt4.data.miniGame.board[0], 0, 'oldest mark vanished when 4th mark was placed');
    const tttBlocked = await req(maya, `/friendships/${duo._id}/minigame/submit`, { cell: 2 });
    assert.equal(tttBlocked.status, 400, 'cannot overwrite occupied square');
    // Maya has [4, 8, 6]; placing at 7 removes oldest mark (4) -> [8, 6, 7] = winning bottom row [6, 7, 8]!
    const mayaFinal = await req(maya, `/friendships/${duo._id}/minigame/submit`, { cell: 7 });
    assert.equal(mayaFinal.data.miniGame.winner, 'YOU');
    assert.deepEqual(mayaFinal.data.miniGame.winLine, [6, 7, 8]);

    // 5. Real Game 3: Rock · Paper · Scissors (Best of 3 with strict choice secrecy!)
    await req(ari, `/friendships/${duo._id}/minigame/start`, { kind: 'RPS' });
    const rps1 = await req(ari, `/friendships/${duo._id}/minigame/submit`, { choice: 'ROCK' });
    assert.equal(rps1.data.miniGame.myChoice, 'ROCK');
    const mayaView = (await req(maya, `/friendships/${duo._id}/timeline`)).data.miniGame;
    assert.equal(mayaView.partnerLocked, true);
    assert.equal(mayaView.myChoice, null);
    assert.equal(mayaView.partnerChoice, undefined, 'partner throw stays hidden until both lock in');

    // Round 1: Ari ROCK beats Maya SCISSORS (1-0)
    const r1End = await req(maya, `/friendships/${duo._id}/minigame/submit`, { choice: 'SCISSORS' });
    assert.equal(r1End.data.miniGame.partnerWins, 1);
    assert.equal(r1End.data.miniGame.myWins, 0);
    assert.equal(r1End.data.miniGame.finished, false);

    // Round 2: Tie (PAPER vs PAPER)
    await req(ari, `/friendships/${duo._id}/minigame/submit`, { choice: 'PAPER' });
    const r2Tie = await req(maya, `/friendships/${duo._id}/minigame/submit`, { choice: 'PAPER' });
    assert.equal(r2Tie.data.miniGame.history.at(-1).winner, 'DRAW');
    assert.equal(r2Tie.data.miniGame.finished, false);

    // Round 3: Ari SCISSORS beats Maya PAPER -> Ari wins 2-0!
    await req(ari, `/friendships/${duo._id}/minigame/submit`, { choice: 'SCISSORS' });
    const r3End = await req(maya, `/friendships/${duo._id}/minigame/submit`, { choice: 'PAPER' });
    assert.equal(r3End.data.miniGame.finished, true);
    assert.equal(r3End.data.miniGame.winner, 'PARTNER');
    assert.equal(r3End.data.rewards.xp, 15);

    // 6. Verify all Aura mutations (theme unlock, daily coaster, tabletop mini-games) are recorded in AuraTransaction.
    const ariTx = await AuraTransaction.find({ userId: ari._id }).lean();
    assert.ok(ariTx.some((tx) => tx.type === 'COSMETIC_UNLOCK' && tx.amount < 0), 'cosmetic unlock recorded in Aura history');
    assert.ok(ariTx.some((tx) => tx.type === 'DAILY_COASTER' && tx.amount > 0), 'daily coaster flip recorded in Aura history');
    assert.equal(ariTx.filter((tx) => tx.type === 'MINIGAME_REWARD').length, 4, 'all 4 mini-game completions recorded in Aura history');

    console.log('PASS: Aura theme unlocks, Charms, Daily Coaster, Four in a Row, Bolt Tic-Tac-Toe, RPS Best-of-3, and Aura ledger passed.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
