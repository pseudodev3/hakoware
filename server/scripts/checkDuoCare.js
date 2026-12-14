const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const User = require('../models/User');
const Friendship = require('../models/Friendship');

async function main() {
  mongoose.set('autoIndex', false);
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.0.12' } });
  let server;
  try {
    await mongoose.connect(mongo.getUri());
    const makeUser = (name) => User.create({
      displayName: name,
      username: name.toLowerCase(),
      usernameNormalized: name.toLowerCase(),
      email: `${name.toLowerCase()}@example.test`,
      password: 'fixture-only',
      auraBalance: 100
    });
    const [ari, maya, outsider] = await Promise.all([makeUser('Ari'), makeUser('Maya'), makeUser('Outside')]);
    const duo = await Friendship.create({
      user1: ari._id,
      user2: maya._id,
      user1DisplayName: 'Ari',
      user2DisplayName: 'Maya',
      status: 'ACTIVE',
      templateId: 'DONT_GHOST',
      season: { number: 1, status: 'ACTIVE', startedAt: new Date(Date.now() - 5 * 86400000), endsAt: new Date(Date.now() + 25 * 86400000) },
      user1Perspective: { limit: 3, lastInteraction: new Date(Date.now() - 2 * 86400000) },
      user2Perspective: { limit: 3, lastInteraction: new Date(Date.now() - 2 * 86400000) }
    });

    const app = express();
    app.use(express.json());
    app.use('/api/friendships', require('../routes/contractTimeline'));
    server = await new Promise((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const req = async (user, path, body, method = body ? 'POST' : 'GET') => {
      const token = jwt.sign({ user: { id: String(user._id), v: 0 } }, process.env.JWT_SECRET);
      const res = await fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      return { status: res.status, data: await res.json() };
    };

    // 1. Outsider is strictly blocked from accessing another Duo's story/keepsakes/capsules.
    assert.equal((await req(outsider, `/friendships/${duo._id}/story`)).status, 404);

    // 2. Send a Care Postcard and verify it lands in the timeline & triggers check-in.
    const postcardKey = randomUUID();
    const sent = await req(ari, `/friendships/${duo._id}/postcards`, {
      clientId: postcardKey,
      style: 'APPRECIATE',
      text: 'Grateful you always listen without rushing.'
    });
    assert.equal(sent.status, 200);
    assert.equal(sent.data.item.type, 'CARE_POSTCARD');
    assert.equal(sent.data.item.postcard.style, 'APPRECIATE');
    const replay = await req(ari, `/friendships/${duo._id}/postcards`, {
      clientId: postcardKey,
      style: 'APPRECIATE',
      text: 'Grateful you always listen without rushing.'
    });
    assert.equal(replay.data.duplicate, true);

    // 3. Keep the postcard on the shared Keepsake Shelf (idempotent by eventId).
    const kept = await req(maya, `/friendships/${duo._id}/keepsakes`, { eventId: sent.data.item.id });
    assert.equal(kept.status, 200);
    assert.equal(kept.data.keepsake.kind, 'POSTCARD');
    assert.equal(kept.data.keepsake.authorName, 'Ari');
    const dupKept = await req(maya, `/friendships/${duo._id}/keepsakes`, { eventId: sent.data.item.id });
    assert.equal(dupKept.data.duplicate, true);

    const timeline = (await req(maya, `/friendships/${duo._id}/timeline`)).data;
    const cardInTimeline = timeline.items.find((item) => item.id === sent.data.item.id);
    assert.equal(cardInTimeline.kept, true);

    // 4. Seal a future Time Capsule note — recipient cannot read text until unlockAt!
    const sealed = await req(ari, `/friendships/${duo._id}/capsules`, {
      title: 'For next week',
      text: 'Secret future note — proud of how far you came this month.',
      unlockInDays: 7
    });
    assert.equal(sealed.status, 200);
    const capsuleId = sealed.data.capsule.id;

    const mayaStoryBefore = (await req(maya, `/friendships/${duo._id}/story`)).data;
    assert.equal(mayaStoryBefore.story.keepsakeCount, 1);
    assert.equal(mayaStoryBefore.story.sealedCapsuleCount, 1);
    const mayaCap = mayaStoryBefore.capsules.find((c) => c.id === capsuleId);
    assert.equal(mayaCap.sealed, true);
    assert.equal(mayaCap.text, null, 'sealed capsule text must never leak before unlockAt');
    assert.equal((await req(maya, `/friendships/${duo._id}/capsules/${capsuleId}/open`, {})).status, 403);

    // Fast-forward unlockAt and verify Maya can now unseal and read it!
    await Friendship.updateOne(
      { _id: duo._id, 'capsules._id': capsuleId },
      { $set: { 'capsules.$.unlockAt': new Date(Date.now() - 60000) } }
    );
    const opened = await req(maya, `/friendships/${duo._id}/capsules/${capsuleId}/open`, {});
    assert.equal(opened.status, 200);
    assert.equal(opened.data.capsule.opened, true);
    assert.equal(opened.data.capsule.sealed, false);
    assert.equal(opened.data.capsule.text, 'Secret future note — proud of how far you came this month.');

    // 5. Remove keepsake works cleanly.
    const removed = await req(maya, `/friendships/${duo._id}/keepsakes/${kept.data.keepsake.id}`, null, 'DELETE');
    assert.equal(removed.status, 200);
    assert.equal(removed.data.keepsakeCount, 0);

    // 6. One-tap warm reactions on postcards/messages (add, partner stack, toggle off).
    const r1 = await req(maya, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '❤️' });
    assert.equal(r1.status, 200);
    assert.deepEqual(r1.data.reactions, [{ emoji: '❤️', count: 1, mine: true }]);
    const r2 = await req(ari, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '❤️' });
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.data.reactions, [{ emoji: '❤️', count: 2, mine: true }]);
    const r3 = await req(maya, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '❤️' });
    assert.deepEqual(r3.data.reactions, [{ emoji: '❤️', count: 1, mine: false }]);
    assert.equal((await req(outsider, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '❤️' })).status, 404);

    // 6b. Custom emoji reactions (ZWJ, skin-tone, arbitrary single emoji) + invalid input rejection.
    const rCustom = await req(maya, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '🫶' });
    assert.equal(rCustom.status, 200);
    assert.ok(rCustom.data.reactions.some((entry) => entry.emoji === '🫶' && entry.mine === true));
    const rZwj = await req(maya, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '❤️‍🔥' });
    assert.equal(rZwj.status, 200);
    assert.ok(rZwj.data.reactions.some((entry) => entry.emoji === '❤️‍🔥' && entry.mine === true));
    assert.equal((await req(maya, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: 'abc' })).status, 400);
    assert.equal((await req(maya, `/friendships/${duo._id}/messages/${sent.data.item.id}/react`, { emoji: '🔥🔥' })).status, 400);

    // 6c. Message deletion: partner cannot delete sender's message; sender wipes text & reactions cleanly.
    const msgToDelete = await req(ari, `/friendships/${duo._id}/messages`, { clientId: randomUUID(), text: 'Oops typo message' });
    assert.equal(msgToDelete.status, 200);
    const delId = msgToDelete.data.item.id;
    assert.equal((await req(maya, `/friendships/${duo._id}/messages/${delId}`, null, 'DELETE')).status, 403);
    assert.equal((await req(outsider, `/friendships/${duo._id}/messages/${delId}`, null, 'DELETE')).status, 404);
    const deleted = await req(ari, `/friendships/${duo._id}/messages/${delId}`, null, 'DELETE');
    assert.equal(deleted.status, 200);
    assert.equal(deleted.data.item.deleted, true);
    assert.equal(deleted.data.item.text, '');
    assert.deepEqual(deleted.data.item.reactions, []);
    assert.equal((await req(maya, `/friendships/${duo._id}/messages/${delId}/react`, { emoji: '🔥' })).status, 409);

    // 7. Shared Mood Coaster (set, partner sees it, clear).
    const m1 = await req(ari, `/friendships/${duo._id}/mood`, { mood: 'COZY' });
    assert.equal(m1.status, 200);
    assert.equal(m1.data.moods.mine.id, 'COZY');
    const mayaTimelineWithMood = (await req(maya, `/friendships/${duo._id}/timeline`)).data;
    assert.equal(mayaTimelineWithMood.moods.partner.id, 'COZY');
    const mClear = await req(ari, `/friendships/${duo._id}/mood`, { mood: null });
    assert.equal(mClear.data.moods.mine, null);

    // 8. Weekly Unlock-Together Reflection — partner answer stays strictly hidden until both answer!
    const ans1 = await req(ari, `/friendships/${duo._id}/reflection`, { text: 'Finally nailed homemade matcha lattes.' });
    assert.equal(ans1.status, 200);
    assert.equal(ans1.data.weeklyReflection.unlocked, false);
    assert.equal(ans1.data.weeklyReflection.myAnswer, 'Finally nailed homemade matcha lattes.');
    assert.equal(ans1.data.weeklyReflection.partnerAnswer, null);

    const mayaBeforeUnlock = (await req(maya, `/friendships/${duo._id}/timeline`)).data.weeklyReflection;
    assert.equal(mayaBeforeUnlock.partnerAnswered, true);
    assert.equal(mayaBeforeUnlock.unlocked, false);
    assert.equal(mayaBeforeUnlock.partnerAnswer, null, 'partner reflection answer must stay hidden before both answer');
    assert.equal((await req(maya, `/friendships/${duo._id}/reflection/pin`, {})).status, 403);

    const ans2 = await req(maya, `/friendships/${duo._id}/reflection`, { text: 'Long evening walk without checking my phone once.' });
    assert.equal(ans2.status, 200);
    assert.equal(ans2.data.weeklyReflection.unlocked, true);
    assert.equal(ans2.data.weeklyReflection.partnerAnswer, 'Finally nailed homemade matcha lattes.');

    const pinned = await req(maya, `/friendships/${duo._id}/reflection/pin`, {});
    assert.equal(pinned.status, 200);
    assert.equal(pinned.data.weeklyReflection.pinned, true);
    assert.equal((await req(ari, `/friendships/${duo._id}/story`)).data.story.keepsakeCount, 1);

    // 9. Aura -> Duo Gift (atomic Aura spend + Duo XP + insufficient balance rejection).
    await User.updateOne({ _id: ari._id }, { $set: { auraBalance: 40 } });
    const tooExpensive = await req(ari, `/friendships/${duo._id}/gifts`, { giftId: 'ESPRESSO_BOOTH' });
    assert.equal(tooExpensive.status, 400);
    const gifted = await req(ari, `/friendships/${duo._id}/gifts`, { giftId: 'MATCHA_DROP', note: 'For getting through Monday!' });
    assert.equal(gifted.status, 200);
    assert.equal(gifted.data.auraBalance, 15);
    assert.equal(gifted.data.item.type, 'DUO_GIFT');

    // 10. Leave a Coffee warm knock + 6h cooldown protection.
    const coffee1 = await req(maya, `/friendships/${duo._id}/coffee`, {});
    assert.equal(coffee1.status, 200);
    assert.equal(coffee1.data.item.type, 'COFFEE_LEFT');
    const coffee2 = await req(maya, `/friendships/${duo._id}/coffee`, {});
    assert.equal(coffee2.status, 429);

    console.log('PASS: Duo Care keepsakes, sealed capsules, postcards, warm reactions, mood coaster, weekly reflection, Aura Duo gifts, Leave a Coffee, and outsider isolation passed.');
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
