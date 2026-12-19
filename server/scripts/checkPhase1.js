const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ContractEvent = require('../models/ContractEvent');
const Notification = require('../models/Notification');
const { calculateDebtState, DAY } = require('../services/debtState');
const { activateLowBatteryPause, resumeFromLowBatteryPause } = require('../services/duoCare');

const HOUR = 60 * 60 * 1000;

test('Low Battery 48h pause freezes elapsed time during pause and preserves grace afterward without jumping', () => {
  const start = new Date('2026-01-01T00:00:00.000Z');
  const pausedAt = new Date(start.getTime() + 2 * DAY); // Day 2.0 on a 3-day limit
  const pausedUntil = new Date(pausedAt.getTime() + 48 * HOUR); // Day 4.0
  const perspective = {
    limit: 3,
    baseDebt: 0,
    lastInteraction: start,
    pausedAt,
    pausedUntil,
    pauseNote: 'Recharging, not mad at you'
  };

  // Mid-pause (Day 3.5): clock stays frozen at Day 2 -> 0 debt, isPaused true
  const during = calculateDebtState(perspective, new Date(start.getTime() + 3.5 * DAY));
  assert.equal(during.isPaused, true);
  assert.equal(during.daysMissed, 2);
  assert.equal(during.totalDebt, 0);
  assert.equal(during.pauseNote, 'Recharging, not mad at you');

  // Right after pause ends (Day 4.5): 4.5 - 2.0 = 2.5 days elapsed -> still 2 days missed, 0 debt!
  const after = calculateDebtState(perspective, new Date(start.getTime() + 4.5 * DAY));
  assert.equal(after.isPaused, false);
  assert.equal(after.daysMissed, 2);
  assert.equal(after.totalDebt, 0);

  // Day 6.2: 6.2 - 2.0 = 4.2 days elapsed -> 4 days missed -> 1 debt (exact 48h grace preserved)
  const later = calculateDebtState(perspective, new Date(start.getTime() + 6.2 * DAY));
  assert.equal(later.isPaused, false);
  assert.equal(later.daysMissed, 4);
  assert.equal(later.totalDebt, 1);

  // Early resume after 12h preserves exact 12h pause credit
  const earlyEnded = {
    ...perspective,
    pausedUntil: new Date(pausedAt.getTime() + 12 * HOUR)
  };
  const postEarly = calculateDebtState(earlyEnded, new Date(start.getTime() + 3.4 * DAY));
  assert.equal(postEarly.isPaused, false);
  assert.equal(postEarly.daysMissed, 2); // 3.4 - 0.5 = 2.9 days -> 2 days missed
  assert.equal(postEarly.totalDebt, 0);
});

test('activateLowBatteryPause and resumeFromLowBatteryPause persist pause state, notify partner, and enforce cooldown', async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  try {
    const [alice, bob] = await User.create([
      { displayName: 'Alice', username: 'alice_p1', usernameNormalized: 'alice_p1', email: 'alice_p1@example.com', password: 'hashed-password' },
      { displayName: 'Bob', username: 'bob_p1', usernameNormalized: 'bob_p1', email: 'bob_p1@example.com', password: 'hashed-password' }
    ]);
    const friendship = await Friendship.create({
      user1: alice._id,
      user2: bob._id,
      user1DisplayName: 'Alice',
      user2DisplayName: 'Bob',
      status: 'ACTIVE',
      templateId: 'DONT_GHOST',
      season: { number: 1, status: 'ACTIVE', lengthDays: 30, startedAt: new Date(), endsAt: new Date(Date.now() + 30 * DAY) },
      user1Perspective: { limit: 3, baseDebt: 0, lastInteraction: new Date(Date.now() - 2 * DAY) },
      user2Perspective: { limit: 3, baseDebt: 0, lastInteraction: new Date() }
    });

    const activated = await activateLowBatteryPause(friendship, alice._id, { note: 'Heads down for a couple days, back soon' });
    assert.equal(activated.success, true);
    assert.equal(activated.pause.mine.active, true);
    assert.equal(activated.pause.mine.note, 'Heads down for a couple days, back soon');
    assert.equal(activated.moods.mine?.id, 'LOW_BATTERY');

    const events = await ContractEvent.find({ friendshipId: friendship._id, type: 'LOW_BATTERY_PAUSED' }).lean();
    assert.equal(events.length, 1);

    const notifs = await Notification.find({ toUserId: bob._id, friendshipId: friendship._id }).lean();
    assert.equal(notifs.length, 1);
    assert.match(notifs[0].title, /recharging/i);

    // Updating note while already paused succeeds without extending beyond 48h
    const updated = await activateLowBatteryPause(friendship, alice._id, { note: 'Recharging, not mad at you' });
    assert.equal(updated.updated, true);
    assert.equal(updated.pause.mine.note, 'Recharging, not mad at you');

    // Early resume clears active pause and LOW_BATTERY mood
    const resumed = await resumeFromLowBatteryPause(friendship, alice._id);
    assert.equal(resumed.pause.mine.active, false);
    assert.equal(resumed.moods.mine, null);

    // Immediate second pause triggers gentle cooldown (429)
    await assert.rejects(
      () => activateLowBatteryPause(friendship, alice._id, {}),
      (err) => err.status === 429
    );
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
});
