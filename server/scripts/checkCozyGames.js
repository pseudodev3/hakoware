const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server-core');

const User = require('../models/User');
const Friendship = require('../models/Friendship');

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

    // 1. Aura Theme Unlock (Maya lacks Aura -> 400; Ari has 300 -> unlocks Nocturne for 220 -> 80 left)
    assert.equal((await req(maya, '/cosmetics/unlock-aura', { packId: 'nocturne' })).status, 400);
    const unlocked = await req(ari, '/cosmetics/unlock-aura', { packId: 'nocturne' });
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.data.auraBalance, 80);
    assert.equal(unlocked.data.shop.packs.find((p) => p.id === 'nocturne').owned, true);
    const dupUnlock = await req(ari, '/cosmetics/unlock-aura', { packId: 'nocturne' });
    assert.equal(dupUnlock.data.duplicate, true);
    assert.equal(dupUnlock.data.auraBalance, 80);

    // 2. Equipable Collectible Power-Up Charms + Daily Cafe Coaster Flip
    assert.equal((await req(maya, '/cards/charm', { cardId: 'EMBER' })).status, 403);
    const eq = await req(ari, '/cards/charm', { cardId: 'EMBER' });
    assert.equal(eq.status, 200);
    assert.equal(eq.data.equippedCharm, 'EMBER');

    const flip1 = await req(ari, '/cards/coaster/flip', { slot: 1 });
    assert.equal(flip1.status, 200);
    assert.ok(flip1.data.reward.aura >= 20, 'EMBER charm adds +10 bonus Aura on Coaster flip');
    assert.equal((await req(ari, '/cards/coaster/flip', { slot: 0 })).status, 429);

    // 3. Zero-Brain-Power Mini-Game 1: This or That (strict secrecy until both submit!)
    const start1 = await req(ari, `/friendships/${duo._id}/minigame/start`, { kind: 'THIS_OR_THAT' });
    assert.equal(start1.status, 200);
    assert.equal(start1.data.miniGame.pairs.length, 5);
    const sub1 = await req(ari, `/friendships/${duo._id}/minigame/submit`, { answers: [0, 1, 0, 1, 0] });
    assert.equal(sub1.status, 200);
    assert.equal(sub1.data.miniGame.unlocked, false);

    const mayaPeek = (await req(maya, `/friendships/${duo._id}/timeline`)).data.miniGame;
    assert.equal(mayaPeek.partnerDone, true);
    assert.equal(mayaPeek.partnerAnswers, null, 'partner picks stay hidden until both lock in');

    const sub2 = await req(maya, `/friendships/${duo._id}/minigame/submit`, { answers: [0, 1, 0, 1, 1] });
    assert.equal(sub2.status, 200);
    assert.equal(sub2.data.miniGame.unlocked, true);
    assert.equal(sub2.data.miniGame.score, 80);

    // 4. Zero-Brain-Power Mini-Game 2: Same Page Sync Slider!
    const start2 = await req(maya, `/friendships/${duo._id}/minigame/start`, { kind: 'SAME_PAGE' });
    assert.equal(start2.status, 200);
    await req(maya, `/friendships/${duo._id}/minigame/submit`, { value: 75 });
    const sp2 = await req(ari, `/friendships/${duo._id}/minigame/submit`, { value: 83 });
    assert.equal(sp2.status, 200);
    assert.equal(sp2.data.miniGame.unlocked, true);
    assert.equal(sp2.data.miniGame.score, 92);

    console.log('PASS: Aura theme unlocks, Collectible Power-Up Charms, Daily Cafe Coaster Flip, This or That, and Same Page passed.');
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
