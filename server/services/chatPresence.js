const ONLINE_WINDOW_MS = 45 * 1000;
const TYPING_TTL_MS = 5500;
const LAST_ACTIVE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_USERS = 5000;
const MAX_ROOMS = 5000;

const userLastActive = new Map();
const roomTyping = new Map();

const trimOldest = (map, maxSize) => {
  while (map.size > maxSize) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
};

const pruneStale = (now = Date.now()) => {
  for (const [uid, ts] of userLastActive) {
    if (now - ts > LAST_ACTIVE_TTL_MS) userLastActive.delete(uid);
  }
  for (const [roomKey, typers] of roomTyping) {
    for (const [uid, until] of typers) {
      if (until <= now) typers.delete(uid);
    }
    if (typers.size === 0) roomTyping.delete(roomKey);
  }
};

const markUserActive = (userId, now = Date.now()) => {
  const key = String(userId || '');
  if (!key) return;
  if (userLastActive.has(key)) userLastActive.delete(key);
  userLastActive.set(key, now);
  if (userLastActive.size > MAX_USERS) {
    pruneStale(now);
    trimOldest(userLastActive, MAX_USERS);
  }
};

const setRoomTyping = (roomKey, userId, isTyping, now = Date.now()) => {
  const rKey = String(roomKey || '');
  const uKey = String(userId || '');
  if (!rKey || !uKey) return;
  markUserActive(uKey, now);
  if (!isTyping) {
    const existing = roomTyping.get(rKey);
    if (existing) {
      existing.delete(uKey);
      if (existing.size === 0) roomTyping.delete(rKey);
    }
    return;
  }
  let typers = roomTyping.get(rKey);
  if (!typers) {
    typers = new Map();
    roomTyping.set(rKey, typers);
    if (roomTyping.size > MAX_ROOMS) {
      pruneStale(now);
      trimOldest(roomTyping, MAX_ROOMS);
    }
  } else {
    roomTyping.delete(rKey);
    roomTyping.set(rKey, typers);
  }
  typers.set(uKey, now + TYPING_TTL_MS);
};

const clearRoomTyping = (roomKey, userId) => {
  const rKey = String(roomKey || '');
  const uKey = String(userId || '');
  if (!rKey || !uKey) return;
  const existing = roomTyping.get(rKey);
  if (!existing) return;
  existing.delete(uKey);
  if (existing.size === 0) roomTyping.delete(rKey);
};

const getUserActive = (userId, now = Date.now()) => {
  const key = String(userId || '');
  if (!key) return { online: false, lastActiveAt: null };
  const ts = userLastActive.get(key);
  if (!ts) return { online: false, lastActiveAt: null };
  const age = now - ts;
  if (age > LAST_ACTIVE_TTL_MS) {
    userLastActive.delete(key);
    return { online: false, lastActiveAt: null };
  }
  return {
    online: age <= ONLINE_WINDOW_MS,
    lastActiveAt: new Date(ts).toISOString()
  };
};

const getRoomPresence = (roomKey, partnerId, now = Date.now()) => {
  const rKey = String(roomKey || '');
  const pKey = String(partnerId || '');
  const active = getUserActive(pKey, now);
  let typing = false;
  if (rKey && pKey) {
    const typers = roomTyping.get(rKey);
    if (typers) {
      const until = typers.get(pKey);
      if (until && until > now) {
        typing = true;
      } else if (until !== undefined) {
        typers.delete(pKey);
        if (typers.size === 0) roomTyping.delete(rKey);
      }
    }
  }
  return {
    online: active.online || typing,
    lastActiveAt: active.lastActiveAt,
    typing
  };
};

const getOnlineUserIds = (now = Date.now(), windowMs = 2 * 60 * 1000) => {
  const ids = new Set();
  for (const [uid, ts] of userLastActive) {
    if (now - ts <= windowMs) ids.add(uid);
  }
  return ids;
};

const resetPresenceForTest = () => {
  userLastActive.clear();
  roomTyping.clear();
};

module.exports = {
  ONLINE_WINDOW_MS,
  TYPING_TTL_MS,
  LAST_ACTIVE_TTL_MS,
  markUserActive,
  setRoomTyping,
  clearRoomTyping,
  getUserActive,
  getRoomPresence,
  getOnlineUserIds,
  resetPresenceForTest
};
