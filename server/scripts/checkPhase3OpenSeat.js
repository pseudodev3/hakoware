const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');

const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const {
  getOpenSeatState,
  openUserSeat,
  closeUserSeat,
  joinFriendSeat,
  WARM_SEAT_XP
} = require('../services/openSeat');
const { calculateDebtState } = require('../services/debtState');

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

test('Phase 3 Open Seat: silent default, privacy isolation, quiet nudge cooldown, Warm Seat bonus, and silent clear', async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const [alice, bob, stranger] = await User.create([
      { displayName: 'Alice', username: 'alice_p3', usernameNormalized: 'alice_p3', email: 'alice_p3@example.com', password: 'hashvalue1' },
      { displayName: 'Bob', username: 'bob_p3', usernameNormalized: 'bob_p3', email: 'bob_p3@example.com', password: 'hashvalue2' },
      { displayName: 'Stranger', username: 'stranger_p3', usernameNormalized: 'stranger_p3', email: 'stranger_p3@example.com', password: 'hashvalue3' }
    ]);

    const t0 = new Date('2026-12-20T18:00:00.000Z');
    // Put Bob 9 days past last interaction on a 7-day limit -> 2 days of debt (not bankrupt).
    const friendship = await Friendship.create({
      user1: alice._id,
      user2: bob._id,
      user1DisplayName: alice.displayName,
      user2DisplayName: bob.displayName,
      status: 'ACTIVE',
      duoXP: 40,
      user1Perspective: { limit: 7, lastInteraction: new Date(t0.getTime() - 2 * DAY_MS) },
      user2Perspective: { limit: 7, lastInteraction: new Date(t0.getTime() - 9 * DAY_MS) }
    });

    // 1. Alice opens a 30m seat with whisper-quiet default (quietNudge: false).
    const opened = await openUserSeat(alice._id, {
      durationMinutes: 30,
      tag: 'WALKING',
      note: 'Grabbing matcha\nnear the park',
      quietNudge: false
    }, t0);

    assert.equal(opened.self.tag, 'WALKING');
    assert.equal(opened.self.note, 'Grabbing matcha near the park');
    assert.equal(opened.self.remainingMinutes, 30);
    assert.equal(opened.nudgedCount, 0);

    const notifsAfterSilent = await Notification.countDocuments({ toUserId: bob._id, type: 'OPEN_SEAT' });
    assert.equal(notifsAfterSilent, 0, 'Silent default must never send notifications');

    // 2. Active Duo partner (Bob) sees Alice; non-friend (Stranger) sees nothing and cannot join.
    const bobView = await getOpenSeatState(bob._id, t0);
    assert.equal(bobView.seats.length, 1);
    assert.equal(bobView.seats[0].displayName, 'Alice');
    assert.equal(bobView.seats[0].tag, 'WALKING');

    const strangerView = await getOpenSeatState(stranger._id, t0);
    assert.equal(strangerView.seats.length, 0);
    await assert.rejects(
      () => joinFriendSeat(stranger._id, String(friendship._id), t0),
      (err) => err?.status === 404
    );

    // 3. Quiet nudge sends once, then enforces 2-hour cooldown on repeated toggles.
    const nudged = await openUserSeat(alice._id, {
      durationMinutes: 45,
      tag: 'COFFEE_BREAK',
      note: 'Cafe table',
      quietNudge: true
    }, new Date(t0.getTime() + 60 * 1000));
    assert.equal(nudged.nudgedCount, 1);

    const nudgedAgain = await openUserSeat(alice._id, {
      durationMinutes: 20,
      tag: 'UNWINDING',
      quietNudge: true
    }, new Date(t0.getTime() + 5 * 60 * 1000));
    assert.equal(nudgedAgain.nudgedCount, 0, 'Cooldown must prevent repeat nudges within 2 hours');

    // 4. Bob pulls up a chair -> Warm Seat awards +10 Duo XP & eases 1 day of Bob's debt, once per day.
    const beforeDebt = calculateDebtState(friendship.user2Perspective, new Date(t0.getTime() + 6 * 60 * 1000));
    assert.equal(beforeDebt.totalDebt, 2);

    const joined = await joinFriendSeat(bob._id, String(friendship._id), new Date(t0.getTime() + 6 * 60 * 1000));
    assert.equal(joined.hostActive, true);
    assert.equal(joined.warmSeatAwarded, true);
    assert.equal(joined.xpAwarded, WARM_SEAT_XP);
    assert.equal(joined.debtForgiven, true);
    assert.equal(joined.duoXP, 40 + WARM_SEAT_XP);

    const updatedFriendship = await Friendship.findById(friendship._id);
    const afterDebt = calculateDebtState(updatedFriendship.user2Perspective, new Date(t0.getTime() + 6 * 60 * 1000));
    assert.equal(afterDebt.totalDebt, 1, 'Warm Seat overlap should ease 1 day of debt');
    assert.equal(updatedFriendship.warmSeatCount, 1);

    const secondJoinSameDay = await joinFriendSeat(bob._id, String(friendship._id), new Date(t0.getTime() + 7 * 60 * 1000));
    assert.equal(secondJoinSameDay.warmSeatAwarded, false, 'Warm Seat bonus is strictly once per day');
    assert.equal(secondJoinSameDay.xpAwarded, 0);

    const overlapEvents = await ContractEvent.countDocuments({ friendshipId: friendship._id, type: 'WARM_SEAT_OVERLAP' });
    assert.equal(overlapEvents, 1);

    // 5. Silent expiry leaves zero extra logs and hides seat automatically.
    const expiredView = await getOpenSeatState(bob._id, new Date(t0.getTime() + 2 * HOUR_MS));
    assert.equal(expiredView.seats.length, 0);

    // 6. Early Step Away clears seat silently with zero penalty or event log.
    await openUserSeat(alice._id, { durationMinutes: 30, tag: 'QUIET_COMPANY' }, new Date(t0.getTime() + 3 * HOUR_MS));
    const cleared = await closeUserSeat(alice._id, new Date(t0.getTime() + 3 * HOUR_MS + 60 * 1000));
    assert.equal(cleared.self, null);
    const bobAfterClear = await getOpenSeatState(bob._id, new Date(t0.getTime() + 3 * HOUR_MS + 60 * 1000));
    assert.equal(bobAfterClear.seats.length, 0);

    const eventsAfterClear = await ContractEvent.countDocuments({ friendshipId: friendship._id });
    assert.equal(eventsAfterClear, 1, 'Empty seat / step away must never leave a log');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
});
