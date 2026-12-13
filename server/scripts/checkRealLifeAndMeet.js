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

    const [ari, maya, sam, kai] = await User.create([
      { displayName: 'Ari', username: 'ari', email: 'ari@example.test', password: 'pw', auraBalance: 100, inventory: ['EMBER'], equippedCharm: 'EMBER', notificationPreferences: { email: false } },
      { displayName: 'Maya', username: 'maya', email: 'maya@example.test', password: 'pw', auraBalance: 100, inventory: [], notificationPreferences: { email: false } },
      { displayName: 'Sam', username: 'sam', email: 'sam@example.test', password: 'pw', auraBalance: 50, inventory: [], notificationPreferences: { email: false } },
      { displayName: 'Kai', username: 'kai', email: 'kai@example.test', password: 'pw', auraBalance: 50, inventory: [], notificationPreferences: { email: false } }
    ]);
    const duo = await Friendship.create({
      user1: ari._id, user2: maya._id,
      user1DisplayName: 'Ari', user2DisplayName: 'Maya',
      status: 'ACTIVE'
    });

    const app = express();
    app.use(express.json());
    app.use(require('../middleware/requestGuard'));
    app.use('/api/friendships', require('../routes/contractTimeline'));
    app.use('/api/stranger-table', require('../routes/strangerTable'));

    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const req = async (user, urlPath, body, method = body !== undefined ? 'POST' : 'GET') => {
      const token = jwt.sign({ user: { id: String(user._id), v: 0 } }, process.env.JWT_SECRET);
      const res = await fetch(base + urlPath, {
        method,
        headers: { 'content-type': 'application/json', 'x-auth-token': token },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      return { status: res.status, data: await res.json() };
    };

    // 1. Real-Life Plans + Pinning + Mutual "We did this!" reward & Keepsake stamp
    const p1 = await req(ari, `/friendships/${duo._id}/plans`, { title: 'Coffee at Blue Bottle', when: 'Sat 2pm', pin: true });
    assert.equal(p1.status, 200);
    assert.equal(p1.data.plans.pinned.title, 'Coffee at Blue Bottle');
    const planId = p1.data.plans.items[0].id;

    // Ari confirms first -> pending Maya
    const c1 = await req(ari, `/friendships/${duo._id}/plans/${planId}/complete`, {});
    assert.equal(c1.status, 200);
    assert.equal(c1.data.completed, false);
    assert.equal(c1.data.plans.items[0].myConfirmed, true);

    // Maya confirms -> both rewarded (+40 Aura + 10 Ember for Ari, +40 for Maya, +50 Duo XP) + Keepsake stamped!
    const c2 = await req(maya, `/friendships/${duo._id}/plans/${planId}/complete`, {});
    assert.equal(c2.status, 200);
    assert.equal(c2.data.completed, true);
    assert.equal(c2.data.rewards.xp, 50);
    assert.equal(c2.data.rewards.aura, 40);
    assert.equal(c2.data.plans.hangoutCount, 1);

    const ariFresh = await User.findById(ari._id).lean();
    const mayaFresh = await User.findById(maya._id).lean();
    assert.equal(ariFresh.auraBalance, 150, 'Ari gets +40 base + 10 Ember bonus');
    assert.equal(mayaFresh.auraBalance, 140, 'Maya gets +40 base');

    const duoAfter = await Friendship.findById(duo._id).lean();
    assert.equal(duoAfter.duoXP, 50);
    assert.ok(duoAfter.keepsakes.some((k) => k.text.includes('Coffee at Blue Bottle')), 'Real-life hangout stamped on Shelf');

    // 2. Standalone "We hung out!" mutual confirmation
    const h1 = await req(ari, `/friendships/${duo._id}/hangout`, { label: 'Sunday catch-up call' });
    assert.equal(h1.data.completed, false);
    assert.equal(h1.data.plans.pendingHangout.label, 'Sunday catch-up call');
    const h2 = await req(maya, `/friendships/${duo._id}/hangout`, {});
    assert.equal(h2.data.completed, true);
    assert.equal(h2.data.plans.hangoutCount, 2);

    // 2a. Daily Aura reward cap prevents hangout farming (3rd hangout in 24h stamps memory with 0 Aura/XP)
    const auraBeforeCap = (await User.findById(maya._id).lean()).auraBalance;
    await req(ari, `/friendships/${duo._id}/hangout`, { label: 'Late night snack' });
    const h3 = await req(maya, `/friendships/${duo._id}/hangout`, {});
    assert.equal(h3.data.completed, true);
    assert.equal(h3.data.rewards.aura, 0, '3rd hangout in 24h must not mint extra Aura');
    assert.equal(h3.data.rewards.xp, 0, '3rd hangout in 24h must not mint extra XP');
    assert.equal((await User.findById(maya._id).lean()).auraBalance, auraBeforeCap);

    // 2b. Private Special Dates (visible ONLY to creator, computes today countdown!)
    const todayKey = new Date().toISOString().slice(0, 10);
    const sd1 = await req(ari, `/friendships/${duo._id}/special-dates`, { title: 'Maya’s birthday', dateKey: todayKey, annual: true });
    assert.equal(sd1.status, 200);
    assert.equal(sd1.data.plans.specialDates.length, 1);
    assert.equal(sd1.data.plans.specialDates[0].daysUntil, 0);
    const sdId = sd1.data.plans.specialDates[0].id;

    // Maya CANNOT see Ari's private special date in timeline or contractView
    const mayaTimeline = await req(maya, `/friendships/${duo._id}/timeline`);
    assert.equal(mayaTimeline.data.plans.specialDates.length, 0, 'special dates stay strictly private to who added them');
    const { contractView } = require('../services/clientViews');
    const latestDuo = await Friendship.findById(duo._id).lean();
    assert.equal(contractView(latestDuo, String(ari._id)).story.upcomingSpecialDate.title, 'Maya’s birthday');
    assert.equal(contractView(latestDuo, String(maya._id)).story.upcomingSpecialDate, undefined);
    // Maya cannot delete Ari's date; Ari can
    assert.equal((await req(maya, `/friendships/${duo._id}/special-dates/${sdId}`, undefined, 'DELETE')).status, 404);
    assert.equal((await req(ari, `/friendships/${duo._id}/special-dates/${sdId}`, undefined, 'DELETE')).status, 200);

    // 3. TwoStrangers-style Ephemeral Anonymous Table -> chat -> wipe on leave -> mutual Save a Seat!
    const sEnter = await req(sam, '/stranger-table/enter', {});
    assert.equal(sEnter.status, 200);
    assert.equal(sEnter.data.status, 'WAITING');

    const kEnter = await req(kai, '/stranger-table/enter', {});
    assert.equal(kEnter.status, 200);
    assert.equal(kEnter.data.status, 'CHATTING');
    assert.equal(kEnter.data.strangerMask.masked, true, 'real name stays hidden under veil');
    assert.equal(kEnter.data.strangerMask.username, null);

    const m1 = await req(sam, '/stranger-table/message', { text: 'hey! how is your night going?' });
    assert.equal(m1.data.messages.length, 1);
    const kSee = await req(kai, '/stranger-table');
    assert.equal(kSee.data.messages[0].text, 'hey! how is your night going?');
    assert.equal(kSee.data.messages[0].mine, false);

    // Leave wipes room immediately
    const left = await req(sam, '/stranger-table/leave', {});
    assert.equal(left.data.status, 'IDLE');
    assert.equal((await req(kai, '/stranger-table')).data.status, 'IDLE');

    // Re-enter & mutually click "Save a seat" -> veils lift & creates ACTIVE Duo!
    await req(sam, '/stranger-table/enter', {});
    await req(kai, '/stranger-table/enter', {});
    const keep1 = await req(sam, '/stranger-table/keep', {});
    assert.equal(keep1.data.status, 'CHATTING');
    assert.equal(keep1.data.mySaved, true);
    assert.equal(keep1.data.partnerSaved, false);

    const keep2 = await req(kai, '/stranger-table/keep', {});
    assert.equal(keep2.data.status, 'GRADUATED');
    assert.ok(keep2.data.friendshipId);
    assert.equal(keep2.data.partner.displayName, 'Sam');

    const createdDuo = await Friendship.findById(keep2.data.friendshipId).lean();
    assert.equal(createdDuo.status, 'ACTIVE');

    console.log('PASS: Real-Life Plans, We Hung Out rewards + Keepsake stamp, and TwoStrangers-style Stranger Table + Seat Graduation passed.');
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
