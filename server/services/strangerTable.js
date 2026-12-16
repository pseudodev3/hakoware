const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const Queue = require('../models/OpenTableQueue');
const Connection = require('../models/SocialConnection');
const people = require('./people');
const { maskFor } = require('./quietIdentity');
const { getOnlineUserIds } = require('./chatPresence');
const { getConnectedUserIds, publishToUsers } = require('./realtimeHub');

const WAIT_LEASE_MS = 90 * 1000;
const ROOM_IDLE_MS = 20 * 60 * 1000;
const MAX_ROOMS = 250;
const MAX_MESSAGES = 60;
const MAX_TEXT = 500;

const id = (value) => String(value?._id || value || '');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

const scope = async (userId) => {
  const user = await User.findById(userId).select('displayName username avatar avatarFrame isTestAccount testOwnerId').lean();
  if (!user) fail(404, 'Account unavailable.');
  return { user, key: user.isTestAccount ? `stranger-chat:lab:${id(user.testOwnerId)}` : 'stranger-chat:players' };
};

const ensureQueue = async (key) => {
  await Queue.updateOne({ _id: key }, { $setOnInsert: { revision: 0, seats: [] } }, { upsert: true })
    .catch((err) => { if (err.code !== 11000) throw err; });
};

const readQueue = (key) => Queue.findById(key).select('+seats').lean();

const isAliveSeat = (seat, now) => {
  if (!seat) return false;
  if (seat.kind === 'WAITING') return new Date(seat.expiresAt).getTime() > now;
  if (seat.kind === 'ROOM') return new Date(seat.expiresAt).getTime() > now;
  return false;
};

const computeLiveCounts = async (seats, uid, isTestAccount = false, now = Date.now()) => {
  const alive = (seats || []).filter((s) => isAliveSeat(s, now));
  const waitingOthers = alive.filter((s) => s.kind === 'WAITING' && s.userId !== uid).length;
  const atTableCount = alive.reduce(
    (sum, s) => sum + (s.kind === 'ROOM' ? (s.users?.length || 2) : s.kind === 'WAITING' ? 1 : 0),
    0
  );
  const candidateIds = new Set([uid]);
  for (const activeId of getConnectedUserIds()) candidateIds.add(activeId);
  for (const activeId of getOnlineUserIds(now)) candidateIds.add(activeId);
  for (const s of alive) {
    if (s.kind === 'WAITING' && s.userId) candidateIds.add(String(s.userId));
    if (s.kind === 'ROOM' && Array.isArray(s.users)) {
      for (const u of s.users) if (u) candidateIds.add(String(u));
    }
  }
  const validObjectIds = [...candidateIds].filter((v) => mongoose.isValidObjectId(v));
  let onlineCount = validObjectIds.length || 1;
  if (validObjectIds.length > 0) {
    try {
      const count = await User.countDocuments({
        _id: { $in: validObjectIds },
        ...(isTestAccount ? { isTestAccount: true } : { isTestAccount: { $ne: true } })
      });
      onlineCount = Math.max(1, count);
    } catch {
      onlineCount = Math.max(1, validObjectIds.length);
    }
  }
  return { onlineCount, waitingCount: waitingOthers, atTableCount };
};

const serializeState = async (seats, userId, isTestAccount = false) => {
  const uid = id(userId);
  const now = Date.now();
  const live = await computeLiveCounts(seats, uid, isTestAccount, now);
  const room = (seats || []).find((s) => s.kind === 'ROOM' && isAliveSeat(s, now) && (s.users || []).includes(uid));
  if (room) {
    const otherId = room.users.find((u) => u !== uid);
    const savedBy = room.savedBy || [];
    const mySaved = savedBy.includes(uid);
    const partnerSaved = savedBy.includes(otherId);
    if (room.friendshipId) {
      const otherUser = await User.findById(otherId).select('displayName username avatar avatarFrame').lean();
      return {
        status: 'GRADUATED',
        ...live,
        roomId: room.roomId,
        friendshipId: String(room.friendshipId),
        partner: otherUser ? { displayName: otherUser.displayName, username: otherUser.username || null } : { displayName: 'Your new Duo', username: null },
        strangerMask: maskFor(otherId),
        messages: (room.messages || []).map((m) => ({
          id: m.id,
          mine: m.senderId === uid,
          text: m.text,
          createdAt: m.createdAt
        }))
      };
    }
    return {
      status: 'CHATTING',
      ...live,
      roomId: room.roomId,
      strangerMask: maskFor(otherId),
      myMask: maskFor(uid),
      messages: (room.messages || []).map((m) => ({
        id: m.id,
        mine: m.senderId === uid,
        text: m.text,
        createdAt: m.createdAt
      })),
      mySaved,
      partnerSaved
    };
  }
  const waiting = (seats || []).find((s) => s.kind === 'WAITING' && isAliveSeat(s, now) && s.userId === uid);
  if (waiting) {
    return { status: 'WAITING', ...live, ticketId: waiting.ticketId, myMask: maskFor(uid) };
  }
  return { status: 'IDLE', ...live, myMask: maskFor(uid) };
};

const getStrangerTable = async (userId) => {
  const { user, key } = await scope(userId);
  const queue = await readQueue(key);
  const uid = id(userId);
  const now = Date.now();
  const waiting = (queue?.seats || []).find((s) => s.kind === 'WAITING' && s.userId === uid && isAliveSeat(s, now));
  if (waiting && new Date(waiting.expiresAt).getTime() - now < WAIT_LEASE_MS / 2) {
    await Queue.updateOne(
      { _id: key, revision: queue.revision, seats: { $elemMatch: { kind: 'WAITING', userId: uid } } },
      { $set: { 'seats.$.expiresAt': new Date(now + WAIT_LEASE_MS).toISOString() }, $inc: { revision: 1 } }
    );
  }
  return serializeState(queue?.seats || [], uid, Boolean(user.isTestAccount));
};

const enterStrangerTable = async (userId) => {
  const { user, key } = await scope(userId);
  const uid = id(userId);
  await ensureQueue(key);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const queue = await readQueue(key);
    const now = Date.now();
    const seats = (queue?.seats || []).filter((s) => isAliveSeat(s, now));

    const existingRoom = seats.find((s) => s.kind === 'ROOM' && (s.users || []).includes(uid));
    if (existingRoom) return serializeState(seats, uid, Boolean(user.isTestAccount));

    const existingWait = seats.find((s) => s.kind === 'WAITING' && s.userId === uid);
    if (existingWait) return serializeState(seats, uid, Boolean(user.isTestAccount));

    const waitingOthers = seats.filter((s) => s.kind === 'WAITING' && s.userId !== uid);
    let partnerSeat = null;
    if (waitingOthers.length > 0) {
      const candidateIds = waitingOthers.map((s) => s.userId);
      const [candidateUsers, blocks] = await Promise.all([
        User.find({ _id: { $in: candidateIds } }).select('isTestAccount testOwnerId').lean(),
        Connection.find({ participants: uid, 'blockedBy.0': { $exists: true } }).select('_id').lean()
      ]);
      const blockedPairs = new Set(blocks.map((b) => id(b)));
      const validUsers = new Set(candidateUsers.filter((u) => people.sameScope(user, u)).map((u) => id(u)));
      partnerSeat = waitingOthers.find((s) => validUsers.has(s.userId) && !blockedPairs.has(people.pairId(uid, s.userId)));
    }

    let nextSeats;
    if (partnerSeat) {
      const room = {
        kind: 'ROOM',
        roomId: randomUUID(),
        users: [partnerSeat.userId, uid],
        messages: [],
        savedBy: [],
        friendshipId: null,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + ROOM_IDLE_MS).toISOString()
      };
      nextSeats = seats.filter((s) => !(s.kind === 'WAITING' && s.userId === partnerSeat.userId));
      nextSeats.push(room);
    } else {
      if (seats.length >= MAX_ROOMS) fail(503, 'Tables are full right now. Try again in a moment.');
      nextSeats = [...seats, {
        kind: 'WAITING',
        userId: uid,
        ticketId: randomUUID(),
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + WAIT_LEASE_MS).toISOString()
      }];
    }

    const updated = await Queue.updateOne(
      { _id: key, revision: queue.revision },
      { $set: { seats: nextSeats }, $inc: { revision: 1 } }
    );
    if (updated.matchedCount) {
      if (partnerSeat) {
        publishToUsers([partnerSeat.userId, uid], 'stranger:update', { action: 'matched' });
      }
      return serializeState(nextSeats, uid, Boolean(user.isTestAccount));
    }
  }
  fail(409, 'Table shifted. Tap again to sit down.');
};

const sendStrangerMessage = async (userId, body = {}) => {
  const text = String(body.text || '').trim();
  if (!text || text.length > MAX_TEXT) fail(400, `Write a message (up to ${MAX_TEXT} characters).`);
  const { user, key } = await scope(userId);
  const uid = id(userId);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const queue = await readQueue(key);
    const now = Date.now();
    const seats = (queue?.seats || []).filter((s) => isAliveSeat(s, now));
    const idx = seats.findIndex((s) => s.kind === 'ROOM' && (s.users || []).includes(uid));
    if (idx === -1) fail(404, 'Your table closed. Start a new chat whenever you’re ready.');

    const room = { ...seats[idx] };
    const msgs = [...(room.messages || []), {
      id: randomUUID(),
      senderId: uid,
      text,
      createdAt: new Date(now).toISOString()
    }].slice(-MAX_MESSAGES);
    room.messages = msgs;
    room.expiresAt = new Date(now + ROOM_IDLE_MS).toISOString();
    seats[idx] = room;

    const updated = await Queue.updateOne(
      { _id: key, revision: queue.revision },
      { $set: { seats }, $inc: { revision: 1 } }
    );
    if (updated.matchedCount) {
      publishToUsers(room.users || [], 'stranger:update', { roomId: room.roomId, action: 'message' });
      return serializeState(seats, uid, Boolean(user.isTestAccount));
    }
  }
  fail(409, 'Could not send message. Try once more.');
};

const keepStrangerAtTable = async (userId) => {
  const { user, key } = await scope(userId);
  const uid = id(userId);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const queue = await readQueue(key);
    const now = Date.now();
    const seats = (queue?.seats || []).filter((s) => isAliveSeat(s, now));
    const idx = seats.findIndex((s) => s.kind === 'ROOM' && (s.users || []).includes(uid));
    if (idx === -1) fail(404, 'This table has already closed.');

    const room = { ...seats[idx] };
    const saved = new Set(room.savedBy || []);
    saved.add(uid);
    room.savedBy = [...saved];
    room.expiresAt = new Date(now + ROOM_IDLE_MS).toISOString();

    const [u1, u2] = room.users;
    if (!room.friendshipId && saved.has(u1) && saved.has(u2)) {
      let friendship = await Friendship.findOne({
        $or: [
          { user1: u1, user2: u2 },
          { user1: u2, user2: u1 }
        ]
      });
      if (friendship && friendship.status !== 'BLOCKED') {
        if (friendship.status !== 'ACTIVE') {
          friendship.status = 'ACTIVE';
          await friendship.save();
        }
      } else if (!friendship) {
        const users = await User.find({ _id: { $in: [u1, u2] } }).select('displayName isTestAccount testOwnerId').lean();
        const map = new Map(users.map((u) => [id(u._id), u]));
        const p1 = map.get(u1);
        const p2 = map.get(u2);
        const nowDate = new Date();
        friendship = await Friendship.create({
          user1: u1,
          user2: u2,
          user1DisplayName: p1?.displayName || 'Friend',
          user2DisplayName: p2?.displayName || 'Friend',
          status: 'ACTIVE',
          templateId: 'DONT_GHOST',
          isTestData: Boolean(p1?.isTestAccount || p2?.isTestAccount),
          testOwnerId: p1?.testOwnerId || p2?.testOwnerId || null,
          user1Perspective: { lastInteraction: nowDate, limit: 3 },
          user2Perspective: { lastInteraction: nowDate, limit: 3 },
          season: { number: 1, status: 'ACTIVE', startedAt: nowDate, targetDays: 30 }
        });
      }
      if (friendship) room.friendshipId = id(friendship._id);
    }

    seats[idx] = room;
    const updated = await Queue.updateOne(
      { _id: key, revision: queue.revision },
      { $set: { seats }, $inc: { revision: 1 } }
    );
    if (updated.matchedCount) {
      publishToUsers(room.users || [], 'stranger:update', { roomId: room.roomId, action: 'keep' });
      if (room.friendshipId) {
        publishToUsers(room.users || [], 'duo:joined', { friendshipId: String(room.friendshipId) });
      }
      return serializeState(seats, uid, Boolean(user.isTestAccount));
    }
  }
  fail(409, 'Could not update your seat. Try again.');
};

const leaveStrangerTable = async (userId) => {
  const { user, key } = await scope(userId);
  const uid = id(userId);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const queue = await readQueue(key);
    if (!queue) return serializeState([], uid, Boolean(user.isTestAccount));
    const now = Date.now();
    const leavingRooms = (queue.seats || []).filter((s) => isAliveSeat(s, now) && s.kind === 'ROOM' && (s.users || []).includes(uid));
    const seats = (queue.seats || []).filter((s) => {
      if (!isAliveSeat(s, now)) return false;
      if (s.kind === 'WAITING' && s.userId === uid) return false;
      if (s.kind === 'ROOM' && (s.users || []).includes(uid)) return false;
      return true;
    });
    const updated = await Queue.updateOne(
      { _id: key, revision: queue.revision },
      { $set: { seats }, $inc: { revision: 1 } }
    );
    if (updated.matchedCount) {
      for (const room of leavingRooms) {
        publishToUsers((room.users || []).filter((u) => u !== uid), 'stranger:update', { roomId: room.roomId, action: 'leave' });
      }
      return serializeState(seats, uid, Boolean(user.isTestAccount));
    }
  }
  return serializeState([], uid, Boolean(user.isTestAccount));
};

module.exports = {
  getStrangerTable,
  enterStrangerTable,
  sendStrangerMessage,
  keepStrangerAtTable,
  leaveStrangerTable
};
