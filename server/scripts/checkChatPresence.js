const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ONLINE_WINDOW_MS,
  TYPING_TTL_MS,
  LAST_ACTIVE_TTL_MS,
  markUserActive,
  setRoomTyping,
  clearRoomTyping,
  getRoomPresence,
  resetPresenceForTest
} = require('../services/chatPresence');

test('marks user active within online window and transitions to lastActiveAt after expiry', () => {
  resetPresenceForTest();
  const base = 1_700_000_000_000;
  markUserActive('u1', base);

  const fresh = getRoomPresence('duo:1', 'u1', base + 10_000);
  assert.equal(fresh.online, true);
  assert.equal(fresh.typing, false);
  assert.equal(fresh.lastActiveAt, new Date(base).toISOString());

  const recent = getRoomPresence('duo:1', 'u1', base + ONLINE_WINDOW_MS + 5_000);
  assert.equal(recent.online, false);
  assert.equal(recent.typing, false);
  assert.equal(recent.lastActiveAt, new Date(base).toISOString());

  const stale = getRoomPresence('duo:1', 'u1', base + LAST_ACTIVE_TTL_MS + 1);
  assert.equal(stale.online, false);
  assert.equal(stale.lastActiveAt, null);
});

test('tracks per-room typing indicator, auto-expires, and clears on message send', () => {
  resetPresenceForTest();
  const base = 1_700_000_000_000;
  setRoomTyping('duo:roomA', 'u2', true, base);

  const activeInRoomA = getRoomPresence('duo:roomA', 'u2', base + 2000);
  assert.equal(activeInRoomA.typing, true);
  assert.equal(activeInRoomA.online, true);

  const otherRoom = getRoomPresence('duo:roomB', 'u2', base + 2000);
  assert.equal(otherRoom.typing, false);
  assert.equal(otherRoom.online, true);

  const expired = getRoomPresence('duo:roomA', 'u2', base + TYPING_TTL_MS + 10);
  assert.equal(expired.typing, false);

  setRoomTyping('duo:roomA', 'u2', true, base + 10_000);
  clearRoomTyping('duo:roomA', 'u2');
  const cleared = getRoomPresence('duo:roomA', 'u2', base + 10_500);
  assert.equal(cleared.typing, false);
});
