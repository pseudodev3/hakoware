const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const AuraTransaction = require('../models/AuraTransaction');
const { calculateDebtState, DAY } = require('../services/debtState');
const {
  COVER_TAB_COST,
  TWO_KEY_NOTE_COST,
  sendPeaceOffering,
  acceptPeaceOffering,
  startBreatherPause,
  coverPartnerTab,
  createCapsule,
  openCapsule
} = require('../services/duoCare');

const HOUR = 60 * 60 * 1000;

test('Phase 2 end-to-end: Peace Offering, 72h Breather, Cover Their Tab, and Two-Key Sealed Notes', async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  try {
    const [alice, bob] = await User.create([
      { displayName: 'Alice', username: 'alice_p2', usernameNormalized: 'alice_p2', email: 'alice_p2@example.com', password: 'hashed-password', auraBalance: 100 },
      { displayName: 'Bob', username: 'bob_p2', usernameNormalized: 'bob_p2', email: 'bob_p2@example.com', password: 'hashed-password', auraBalance: 5 }
    ]);
    const friendship = await Friendship.create({
      user1: alice._id,
      user2: bob._id,
      user1DisplayName: 'Alice',
      user2DisplayName: 'Bob',
      status: 'ACTIVE',
      templateId: 'DONT_GHOST',
      season: { number: 1, status: 'ACTIVE', lengthDays: 30, startedAt: new Date(Date.now() - 10 * DAY), endsAt: new Date(Date.now() + 20 * DAY) },
      user1Perspective: { limit: 3, baseDebt: 0, lastInteraction: new Date() },
      user2Perspective: { limit: 3, baseDebt: 2, lastInteraction: new Date(Date.now() - 5 * DAY) }
    });

    // 1. Peace Offering: send, idempotent retry, reject self-accept, recipient accepts (+10 Duo XP once)
    const sent = await sendPeaceOffering(friendship, alice._id, {
      clientId: 'peace_offer_test_key_0001',
      text: 'I have been off lately, can we reset?'
    });
    assert.equal(sent.success, true);
    assert.equal(sent.duplicate, false);
    assert.equal(sent.item.type, 'PEACE_OFFERING');
    assert.equal(sent.item.peaceOffering.accepted, false);

    const dup = await sendPeaceOffering(friendship, alice._id, {
      clientId: 'peace_offer_test_key_0001',
      text: 'I have been off lately, can we reset?'
    });
    assert.equal(dup.duplicate, true);
    assert.equal(dup.item.id, sent.item.id);

    await assert.rejects(
      () => acceptPeaceOffering(friendship, alice._id, sent.item.id),
      (err) => err.status === 403
    );

    const accepted = await acceptPeaceOffering(friendship, bob._id, sent.item.id);
    assert.equal(accepted.success, true);
    assert.equal(accepted.alreadyAccepted, false);
    assert.equal(accepted.item.peaceOffering.accepted, true);

    const acceptedAgain = await acceptPeaceOffering(friendship, bob._id, sent.item.id);
    assert.equal(acceptedAgain.alreadyAccepted, true);

    // 2. Cover Their Tab: Alice (100 Aura) wipes Bob's debt for 15 Aura; Bob (5 Aura) cannot afford
    await assert.rejects(
      () => coverPartnerTab(friendship, bob._id),
      (err) => err.status === 400
    );

    const wiped = await coverPartnerTab(friendship, alice._id);
    assert.equal(wiped.success, true);
    assert.equal(wiped.mode, 'WIPE_DEBT');
    assert.equal(wiped.auraBalance, 100 - COVER_TAB_COST);

    const afterWipe = await Friendship.findById(friendship._id).lean();
    assert.equal(afterWipe.user2Perspective.baseDebt, 0);
    assert.equal(calculateDebtState(afterWipe.user2Perspective).totalDebt, 0);

    // Second cover when Bob has 0 debt gifts +48h grace extension
    const grace = await coverPartnerTab(friendship, alice._id);
    assert.equal(grace.success, true);
    assert.equal(grace.mode, 'GRACE_EXTENSION');
    assert.equal(grace.auraBalance, 100 - 2 * COVER_TAB_COST);
    const afterGrace = await Friendship.findById(friendship._id).lean();
    assert.equal(calculateDebtState(afterGrace.user2Perspective).isPaused, true);

    // 3. Two-Key Sealed Note: costs 15 Aura, requires BOTH keys to open
    const sealed = await createCapsule(friendship, alice._id, {
      title: 'For our next meetup',
      text: 'Thanks for sticking around this year.',
      unlockInDays: 0,
      twoKey: true
    });
    assert.equal(sealed.success, true);
    assert.equal(sealed.capsule.twoKey, true);
    assert.equal(sealed.capsule.opened, false);
    assert.equal(sealed.auraBalance, 100 - 2 * COVER_TAB_COST - TWO_KEY_NOTE_COST);

    // Bob turns key 1 -> still waiting for Alice
    const key1 = await openCapsule(friendship, bob._id, sealed.capsule.id);
    assert.equal(key1.waitingForPartner, true);
    assert.equal(key1.capsule.opened, false);
    assert.equal(key1.capsule.myKeyTurned, true);
    assert.equal(key1.capsule.text, null);

    // Alice turns key 2 -> opens for both!
    const key2 = await openCapsule(friendship, alice._id, sealed.capsule.id);
    assert.equal(key2.waitingForPartner, false);
    assert.equal(key2.unlockedNow, true);
    assert.equal(key2.capsule.opened, true);
    assert.equal(key2.capsule.text, 'Thanks for sticking around this year.');

    // 4. 72-Hour Breather: freezes BOTH clocks for 72h and preserves full 72h grace credit
    const breather = await startBreatherPause(friendship, alice._id);
    assert.equal(breather.success, true);
    const afterBreather = await Friendship.findById(friendship._id).lean();
    const u1State = calculateDebtState(afterBreather.user1Perspective, new Date(Date.now() + 60 * HOUR));
    const u2State = calculateDebtState(afterBreather.user2Perspective, new Date(Date.now() + 60 * HOUR));
    assert.equal(u1State.isPaused, true);
    assert.equal(u2State.isPaused, true);
    assert.equal(u1State.totalDebt, 0);
    assert.equal(u2State.totalDebt, 0);
    assert.equal(afterBreather.mutedBy.map(String).includes(String(alice._id)), true);

    const txns = await AuraTransaction.find({ userId: alice._id }).lean();
    assert.equal(txns.length, 3);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
});
