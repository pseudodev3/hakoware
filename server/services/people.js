const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const User = require('../models/User');
const Connection = require('../models/SocialConnection');
const Message = require('../models/SocialMessage');
const ChatImage = require('../models/ChatImage');
const { deleteObject } = require('./bucketStorage');
const Report = require('../models/CommunityReport');
const Notification = require('../models/Notification');
const DuelRoom = require('../models/DuelRoom');
const GroupTable = require('../models/GroupTable');
const { maskFor, personFor, isActiveFriend, knownUserIdsFor } = require('./quietIdentity');
const { clearRoomTyping, getRoomPresence, setRoomTyping } = require('./chatPresence');
const { validateE2eeEnvelope } = require('./e2eeValidation');
const { normalizeReactionEmoji, serializeReactions } = require('./duoRituals');
const { sendPushToUser } = require('./webPush');
const { publishToUser, publishToUsers } = require('./realtimeHub');
const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
const connRoomKey = (key) => `conn:${String(key || '')}`;
const FIELDS = 'displayName username usernameNormalized avatar avatarFrame isTestAccount testOwnerId';
const id = value => String(value?._id || value || '');
const digest = value => createHash('sha256').update(value).digest('hex');
const pairId = (a, b) => digest(`social:${[id(a), id(b)].sort().join(':')}`).slice(0, 24);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const sameScope = (a, b) => a && b && id(a) !== id(b) && Boolean(a.isTestAccount) === Boolean(b.isTestAccount) && (!a.isTestAccount || id(a.testOwnerId) === id(b.testOwnerId));
const metAtTable = (one, two, finished = false) => {
  const pair = [id(one), id(two)];
  return GroupTable.exists({ $or: [
    { members: { $all: pair }, status: { $in: finished ? ['FINISHED'] : ['WAITING', 'ACTIVE', 'FINISHED'] }, ...(finished ? { 'state.current.forfeited': { $nin: pair } } : {}) },
    { 'state.history': { $elemMatch: { players: { $all: pair }, forfeited: { $nin: pair } } } },
  ] });
};
const publicPerson = user => ({ displayName: user.displayName, username: user.username, avatar: user.avatar || null, avatarFrame: user.avatarFrame || 'plain' });
const read = key => Connection.findById(key).select('+blockedBy +receipts +outbox').lean();
const ensure = async (a, b) => {
  const key = pairId(a, b);
  await Connection.updateOne({ _id: key }, { $setOnInsert: { participants: [a._id, b._id], revision: 0, status: 'NONE', blockedBy: [], receipts: [], outbox: [], sequence: 0 } }, { upsert: true }).catch(error => { if (error.code !== 11000) throw error; });
  return read(key);
};
const visibleRelation = async (userId, key, { allowOwnBlock = false } = {}) => {
  if (!mongoose.isValidObjectId(key)) fail(404, 'Connection unavailable.');
  const connection = await read(key);
  if (!connection || !connection.participants.some(value => id(value) === userId)) fail(404, 'Connection unavailable.');
  const users = await User.find({ _id: { $in: connection.participants } }).select(FIELDS).lean();
  const actor = users.find(value => id(value) === userId), other = users.find(value => id(value) !== userId);
  if (!sameScope(actor, other) || connection.blockedBy.length && !(allowOwnBlock && connection.blockedBy.includes(userId))) fail(404, 'Connection unavailable.');
  return { connection, actor, other };
};
const byUsername = async (userId, username, { allowOwnBlock = false } = {}) => {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_]{3,20}$/.test(username)) fail(404, 'Person unavailable.');
  const [actor, other] = await Promise.all([User.findById(userId).select(FIELDS).lean(), User.findOne({ usernameNormalized: username.toLowerCase() }).select(FIELDS).lean()]);
  if (!sameScope(actor, other)) fail(404, 'Person unavailable.');
  const connection = await read(pairId(actor, other));
  if (connection?.blockedBy.length && !(allowOwnBlock && connection.blockedBy.includes(userId))) fail(404, 'Person unavailable.');
  if ((!connection || !['CONNECTED', 'PENDING'].includes(connection.status)) && !await DuelRoom.exists({ _id: pairId(actor, other), 'state.current.id': { $exists: true } }) && !await metAtTable(actor, other)) fail(404, 'Meet at an open table first.');
  return { actor, other, connection };
};
const view = (connection, other, userId, revealed = false) => ({
  id: id(connection),
  revision: connection.revision,
  status: connection.status,
  requestedByMe: connection.requestedBy === userId,
  partner: personFor(other, { revealed: Boolean(revealed || connection?.status === 'CONNECTED') }),
  updatedAt: connection.updatedAt
});
const closeCasualDuel = async key => {
  const connection = await Connection.findById(key).lean();
  if (connection) {
    const tables = await GroupTable.find({ members: { $all: connection.participants.map(id) }, status: { $in: ['ACTIVE', 'WAITING'] } }).select('_id').lean();
    await GroupTable.updateMany({ _id: { $in: tables.map(table => table._id) }, status: { $in: ['ACTIVE', 'WAITING'] } }, { $set: { status: 'CANCELLED', noticeQueue: [] }, $inc: { revision: 1 } });
    await Notification.deleteMany({ duelId: { $in: tables.map(table => `table_${table._id}`) } });
  }
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const room = await DuelRoom.findById(key).select('+state').lean();
    if (!room) {
      const inserted = await DuelRoom.updateOne({ _id: key }, { $setOnInsert: { revision: 1, state: { current: null, wins: {}, draws: 0, lastStarterId: null, history: [], receipts: [] }, noticeQueue: [] } }, { upsert: true }).catch(error => { if (error.code === 11000) return {}; throw error; });
      if (inserted.upsertedId) return;
      continue;
    }
    const state = structuredClone(room.state);
    if (['INVITED', 'ACTIVE'].includes(state.current?.status)) { state.current.status = 'ABANDONED'; state.current.currentPlayerId = null; state.current.updatedAt = new Date().toISOString(); }
    const result = await DuelRoom.updateOne({ _id: key, revision: room.revision }, { $set: { state, noticeQueue: [] }, $inc: { revision: 1 } });
    if (result.matchedCount) return;
  }
  fail(503, 'The contact block is saved. Round cleanup is retrying.');
};
// Message authorization and its durable delivery job commit on the same document.
// Block and accept races therefore cannot admit a post-consent message.
const flush = async connection => {
  for (const job of connection.outbox || []) {
    if (job.kind === 'message') await Message.updateOne({ _id: job.data._id }, { $setOnInsert: job.data }, { upsert: true });
    else if (job.kind === 'close-duel') { await closeCasualDuel(id(connection)); await Notification.deleteMany({ $or: [{ connectionId: id(connection) }, { duelId: id(connection) }] }); }
    else {
      const latest = await Connection.findById(connection._id).select('+blockedBy').lean();
      if (latest && latest.blockedBy.length === 0 && job.revision === latest.revision) await Notification.updateOne({ _id: job.data._id }, { $setOnInsert: job.data }, { upsert: true });
    }
    await Connection.updateOne({ _id: connection._id }, { $pull: { outbox: { key: job.key } } });
  }
};
const getPerson = async (userId, username) => {
  const context = await byUsername(userId, username);
  const revealed = context.connection?.status === 'CONNECTED' || await isActiveFriend(context.actor, context.other);
  return { person: personFor(context.other, { revealed }), connection: context.connection ? view(context.connection, context.other, userId, revealed) : null };
};
const getConnection = async (userId, key) => {
  const { connection, actor, other } = await visibleRelation(userId, key);
  const revealed = connection.status === 'CONNECTED' || await isActiveFriend(actor, other);
  return { person: personFor(other, { revealed }), connection: view(connection, other, userId, revealed) };
};
const byTablePeer = async (userId, code, peerId, { allowOwnBlock = false } = {}) => {
  if (typeof code !== 'string' || !/^[A-F0-9]{12}$/i.test(code) || !mongoose.isValidObjectId(peerId) || String(peerId) === String(userId)) fail(404, 'Person unavailable.');
  const [actor, other] = await Promise.all([User.findById(userId).select(FIELDS).lean(), User.findById(peerId).select(FIELDS).lean()]);
  if (!sameScope(actor, other)) fail(404, 'Person unavailable.');
  const tableKey = code.toUpperCase();
  const atThisTable = await GroupTable.exists({ _id: tableKey, $or: [{ members: { $all: [id(actor), id(other)] } }, { 'state.history': { $elemMatch: { players: { $all: [id(actor), id(other)] } } } }] });
  if (!atThisTable) fail(404, 'Meet at a table first.');
  const connection = await read(pairId(actor, other));
  if (connection?.blockedBy.length && !(allowOwnBlock && connection.blockedBy.includes(userId))) fail(404, 'Person unavailable.');
  return { actor, other, connection };
};
const getTablePeer = async (userId, code, peerId) => {
  const { actor, other, connection } = await byTablePeer(userId, code, peerId);
  const revealed = connection?.status === 'CONNECTED' || await isActiveFriend(actor, other);
  return { person: personFor(other, { revealed }), connection: connection ? view(connection, other, userId, revealed) : null };
};
const prepareDuel = async (userId, username) => {
  const { actor, other, connection } = await byUsername(userId, username);
  const row = connection || await ensure(actor, other);
  return { id: id(row) };
};
const listConnections = async userId => {
  const actor = await User.findById(userId).select(FIELDS).lean();
  if (!actor) fail(404, 'Account unavailable.');
  const [connections, known] = await Promise.all([
    Connection.find({ participants: userId, status: { $in: ['CONNECTED', 'PENDING'] } }).select('+blockedBy +outbox').sort({ updatedAt: -1 }).limit(100).lean(),
    knownUserIdsFor(userId)
  ]);
  const users = await User.find({ _id: { $in: connections.flatMap(value => value.participants) } }).select(FIELDS).lean();
  const result = [];
  for (const connection of connections) {
    const other = users.find(value => connection.participants.some(part => id(part) === id(value)) && id(value) !== userId);
    if (connection.blockedBy.length || !sameScope(actor, other)) continue;
    await flush(connection); result.push(view(connection, other, userId, known.has(id(other))));
  }
  return { connections: result };
};
const mutate = async (userId, key, action, body) => {
  const { connection: initial, actor, other } = await visibleRelation(userId, key, { allowOwnBlock: ['BLOCK', 'UNBLOCK'].includes(action) });
  if (!/^[a-zA-Z0-9_-]{16,80}$/.test(body?.clientId || '') || !Number.isSafeInteger(body.revision) || body.revision < 0) fail(400, 'Refresh this connection before trying again.');
  const e2ee = action === 'MESSAGE' && body.e2ee ? validateE2eeEnvelope(body.e2ee) : null;
  const text = action === 'MESSAGE' && !e2ee && typeof body.text === 'string' ? body.text.trim() : '';
  const imageId = action === 'MESSAGE' && body.imageId ? String(body.imageId).trim() : null;
  if (imageId && !mongoose.isValidObjectId(imageId)) fail(400, 'Invalid photo.');
  if (action === 'MESSAGE' && ((!text && !e2ee && !imageId) || text.length > 1000)) fail(400, 'Write a message or attach a photo.');
  const replyToId = action === 'MESSAGE' && body.replyToId ? String(body.replyToId).trim() : null;
  if (replyToId && !mongoose.isValidObjectId(replyToId)) fail(400, 'Invalid reply target.');
  const signature = digest(JSON.stringify([action, body.revision, text, e2ee?.ct || '', imageId || '', replyToId || '']));
  await flush(initial);
  const connection = await read(key);
  const prior = connection.receipts.find(value => value.userId === userId && value.key === body.clientId);
  const friendAlready = await isActiveFriend(actor, other);
  if (prior) { if (prior.signature !== signature) fail(409, 'This retry key belongs to another action.'); return { success: true, connection: view(connection, other, userId, friendAlready) }; }
  if (connection.revision !== body.revision) fail(409, 'This connection changed. Refresh and try again.');
  const stamp = new Date(); let status = connection.status, requestedBy = connection.requestedBy;
  let blockedBy = [...connection.blockedBy], sequence = connection.sequence;
  const outbox = [];
  if (action === 'REQUEST') {
    if (!await DuelRoom.exists({ _id: key, $or: [{ 'state.current.status': 'FINISHED' }, { 'state.history.0': { $exists: true } }] }) && !await metAtTable(actor, other, true)) fail(403, 'Finish a round together before connecting.');
    if (['CONNECTED', 'PENDING'].includes(status)) fail(409, 'A connection or invitation already exists.');
    if (connection.requestedAt && stamp - new Date(connection.requestedAt) < 86400000) fail(429, 'Give this person a day before inviting them again.');
    if (await Connection.countDocuments({ participants: userId, requestedBy: userId, status: 'PENDING' }) >= 5) fail(429, 'You have five invitations waiting. Let people respond first.');
    status = 'PENDING'; requestedBy = userId;
  } else if (['ACCEPT', 'DECLINE', 'CANCEL'].includes(action)) {
    if (status !== 'PENDING' || (action === 'CANCEL') !== (requestedBy === userId)) fail(409, 'This invitation is no longer yours to answer.');
    status = action === 'ACCEPT' ? 'CONNECTED' : 'DECLINED';
  } else if (action === 'BLOCK') {
    if (blockedBy.includes(userId)) fail(409, 'This person is already blocked.');
    blockedBy.push(userId); status = 'NONE'; requestedBy = null;
    outbox.push({ key: `close-duel:${connection.revision + 1}`, kind: 'close-duel' });
  }
  else if (action === 'UNBLOCK') { blockedBy = blockedBy.filter(value => value !== userId); status = 'NONE'; }
  else if (action === 'MESSAGE') {
    if (status !== 'CONNECTED' || blockedBy.length) fail(403, 'Chat opens after you both accept a connection.');
    let pendingImg = null;
    if (imageId) {
      pendingImg = await ChatImage.findOne({ _id: imageId, connectionId: key, senderId: userId, status: 'PENDING', expiresAt: { $gt: new Date() } }).lean();
      if (!pendingImg) fail(409, 'Upload a fresh photo before sending.');
    }
    let replyTo = null;
    if (replyToId) {
      const target = await Message.findOne({ _id: replyToId, connectionId: key }).select('_id senderId text e2ee imageId deletedAt').lean();
      if (!target) fail(404, 'That message is no longer available to reply to.');
      if (target.deletedAt) fail(409, 'That message was deleted.');
      const targetE2ee = target.e2ee || null;
      const cleanTargetText = targetE2ee ? '' : String(target.text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      replyTo = {
        id: id(target),
        senderId: String(target.senderId),
        text: targetE2ee ? '' : (cleanTargetText || (target.imageId ? 'Photo' : '')),
        ...(targetE2ee ? { e2ee: targetE2ee } : {})
      };
    }
    sequence += 1;
    outbox.push({
      key: `message:${sequence}`,
      kind: 'message',
      data: {
        _id: digest(`message:${key}:${userId}:${body.clientId}`).slice(0, 24),
        connectionId: key,
        senderId: userId,
        sequence,
        text: e2ee ? '' : text,
        ...(e2ee ? { e2ee } : {}),
        ...(pendingImg ? {
          imageId: pendingImg._id,
          imageWidth: pendingImg.width || null,
          imageHeight: pendingImg.height || null,
          imageEncrypted: Boolean(pendingImg.encrypted),
          ...(pendingImg.encrypted && pendingImg.e2ee ? { imageE2ee: pendingImg.e2ee } : {})
        } : {}),
        ...(replyTo ? { replyTo } : {}),
        createdAt: stamp
      }
    });
  } else fail(400, 'Choose a valid connection action.');
  if (['REQUEST', 'ACCEPT', 'MESSAGE'].includes(action)) {
    const maskLabel = maskFor(actor).displayName;
    const senderLabel = friendAlready ? actor.displayName : maskLabel;
    const notification = {
      _id: digest(`connection:${key}:${connection.revision + 1}`).slice(0, 24),
      toUserId: id(other),
      fromUserId: userId,
      type: action === 'MESSAGE' ? 'CONNECTION_MESSAGE' : action === 'REQUEST' ? 'CONNECTION_INVITE' : 'CONNECTION_ACCEPTED',
      title: action === 'MESSAGE' ? 'A new message' : action === 'REQUEST' ? 'Stay in touch?' : 'You’re connected',
      message: action === 'MESSAGE'
        ? (imageId ? (text ? `${actor.displayName} sent a photo: ${text.slice(0, 110)}` : `${actor.displayName} sent you a photo.`) : `${actor.displayName} sent you a message.`)
        : action === 'REQUEST'
          ? `${senderLabel} would like to stay in touch. Accept to reveal identities and open chat.`
          : `${maskLabel} revealed themselves as ${actor.displayName}. You can talk now.`,
      ...(action === 'MESSAGE' && e2ee ? {
        e2ee,
        e2eeScopeId: key,
        e2eeSenderId: userId,
        e2eeActorName: actor.displayName || 'Connected',
        e2eeKind: imageId ? 'IMAGE' : 'TEXT'
      } : {}),
      connectionId: key,
      connectionRevision: connection.revision + 1,
      createdAt: stamp
    };
    outbox.push({ key: `notice:${connection.revision + 1}`, kind: 'notice', revision: connection.revision + 1, data: notification });
  }
  const receipt = { userId, key: body.clientId, signature };
  const result = await Connection.updateOne({ _id: key, revision: connection.revision, blockedBy: connection.blockedBy }, { $set: { status, requestedBy, blockedBy, sequence, ...(action === 'REQUEST' ? { requestedAt: stamp } : {}) }, $inc: { revision: 1 }, $push: { receipts: { $each: [receipt], $slice: -64 }, outbox: { $each: outbox } } });
  if (!result.matchedCount) {
    const latest = await read(key), replay = latest.receipts.find(value => value.userId === userId && value.key === body.clientId);
    if (replay?.signature === signature && !latest.blockedBy.length) { await flush(latest); return { success: true, connection: view(latest, other, userId, friendAlready) }; }
    fail(409, 'This connection changed. Refresh and try again.');
  }
  const committed = await read(key); await flush(committed);
  if (action === 'MESSAGE' && imageId) {
    await ChatImage.updateOne(
      { _id: imageId, connectionId: key, senderId: userId, status: 'PENDING' },
      { $set: { status: 'COMMITTED', expiresAt: null } }
    ).catch(() => {});
  }
  if (action === 'MESSAGE') {
    clearRoomTyping(connRoomKey(key), userId);
    publishToUsers([userId, id(other)], 'conn:message', { connectionId: key });
    publishToUser(id(other), 'notification:new', { type: 'CONNECTION_MESSAGE', connectionId: key });
    void sendPushToUser(id(other), {
      title: actor.displayName || 'Hakoware',
      body: imageId
        ? (e2ee ? 'Sent a photo' : (text ? `Sent a photo: ${text.slice(0, 140)}` : 'Sent a photo'))
        : (e2ee ? 'Sent a message' : text.slice(0, 160)),
      url: `/?view=contracts&section=connections&connection=${key}`,
      tag: `conn-${key}-${Date.now()}`,
      ...(e2ee ? {
        e2eePush: {
          envelope: e2ee,
          scopeId: key,
          senderId: userId,
          userId: id(other),
          kind: imageId ? 'IMAGE' : 'TEXT'
        }
      } : {})
    });
  } else if (action === 'REQUEST') {
    publishToUsers([userId, id(other)], 'conn:invite', { connectionId: key, action: 'REQUEST' });
    publishToUser(id(other), 'notification:new', { type: 'CONNECTION_INVITE', connectionId: key });
    const senderLabel = friendAlready ? actor.displayName : maskFor(actor).displayName;
    void sendPushToUser(id(other), {
      title: 'Stay in touch?',
      body: `${senderLabel} wants to stay connected on Hakoware.`,
      url: `/?view=contracts&section=connections&connection=${key}`,
      tag: `conn-${key}-${Date.now()}`
    });
  } else if (action === 'ACCEPT') {
    publishToUsers([userId, id(other)], 'conn:invite', { connectionId: key, action: 'ACCEPT' });
    publishToUser(id(other), 'notification:new', { type: 'CONNECTION_ACCEPTED', connectionId: key });
    const maskLabel = maskFor(actor).displayName;
    void sendPushToUser(id(other), {
      title: 'You’re connected',
      body: `${maskLabel} revealed themselves as ${actor.displayName}. You can talk now.`,
      url: `/?view=contracts&section=connections&connection=${key}`,
      tag: `conn-${key}-${Date.now()}`
    });
  } else if (['DECLINE', 'CANCEL', 'BLOCK', 'UNBLOCK'].includes(action)) {
    publishToUsers([userId, id(other)], 'conn:invite', { connectionId: key, action });
  }
  return { success: true, connection: view(committed, other, userId, friendAlready) };
};
const requestConnection = async (userId, username, body) => {
  const { actor, other, connection } = await byUsername(userId, username);
  const row = connection || await ensure(actor, other);
  return mutate(userId, id(row), 'REQUEST', body);
};
const requestByConnection = async (userId, key, body) => mutate(userId, key, 'REQUEST', body);
const requestTablePeer = async (userId, code, peerId, body) => {
  const { actor, other, connection } = await byTablePeer(userId, code, peerId);
  const row = connection || await ensure(actor, other);
  return mutate(userId, id(row), 'REQUEST', body);
};
const getChat = async (userId, key, before) => {
  const { connection, other } = await visibleRelation(userId, key);
  if (connection.status !== 'CONNECTED') fail(403, 'Chat opens after you both accept a connection.');
  if (before !== undefined && (!/^\d{1,10}$/.test(before) || Number(before) < 1)) fail(400, 'Invalid message cursor.');
  await flush(connection);
  const messages = await Message.find({ connectionId: key, ...(before ? { sequence: { $lt: Number(before) } } : {}) }).sort({ sequence: -1 }).limit(31).lean();
  // Recheck consent after I/O. A concurrent block prevents the response too.
  await visibleRelation(userId, key);
  return {
    connection: view(connection, other, userId, true),
    messages: messages.slice(0, 30).reverse().map(value => {
      const deleted = Boolean(value.deletedAt);
      return {
        id: id(value),
        sequence: value.sequence,
        fromMe: value.senderId === userId,
        deleted,
        editedAt: !deleted && value.editedAt ? value.editedAt : null,
        text: deleted ? '' : (value.text || ''),
        e2ee: !deleted && value.e2ee ? value.e2ee : null,
        image: !deleted && value.imageId ? {
          id: id(value.imageId),
          imageUrl: `/api/chat-images/${id(value.imageId)}/file`,
          width: value.imageWidth || null,
          height: value.imageHeight || null,
          encrypted: Boolean(value.imageEncrypted),
          e2ee: value.imageEncrypted ? (value.imageE2ee || null) : null
        } : null,
        reactions: deleted ? [] : serializeReactions(value.reactions, userId),
        replyTo: !deleted && value.replyTo?.id ? {
          id: String(value.replyTo.id),
          fromMe: value.replyTo.senderId === userId,
          actorName: value.replyTo.senderId === userId ? 'You' : (other.displayName || 'Connected'),
          text: String(value.replyTo.text || ''),
          e2ee: value.replyTo.e2ee || null
        } : null,
        createdAt: value.createdAt
      };
    }),
    next: messages.length > 30 ? messages[29].sequence : null,
    presence: getRoomPresence(connRoomKey(key), id(other))
  };
};
const reactToChatMessage = async (userId, key, messageId, body = {}) => {
  if (!mongoose.isValidObjectId(messageId)) fail(400, 'Choose a valid message to react to.');
  const emoji = normalizeReactionEmoji(body.emoji);
  if (!emoji) fail(400, 'Choose a single emoji reaction.');
  const { connection } = await visibleRelation(userId, key);
  if (connection.status !== 'CONNECTED') fail(403, 'Chat opens after you both accept a connection.');
  await flush(connection);
  const message = await Message.findOne({ _id: messageId, connectionId: key }).select('_id deletedAt reactions').lean();
  if (!message) fail(404, 'Message not found in this conversation.');
  if (message.deletedAt) fail(409, 'This message was deleted.');
  const viewerKey = id(userId);
  const current = message.reactions?.[viewerKey] || null;
  const fieldPath = `reactions.${viewerKey}`;
  if (current === emoji) {
    await Message.updateOne({ _id: message._id }, { $unset: { [fieldPath]: '' } });
  } else {
    await Message.updateOne({ _id: message._id }, { $set: { [fieldPath]: emoji } });
  }
  const updated = await Message.findById(message._id).select('reactions').lean();
  publishToUsers(connection.participants, 'conn:update', { connectionId: key, messageId: id(message._id) });
  return { success: true, messageId: id(message._id), reactions: serializeReactions(updated?.reactions, userId) };
};
const editChatMessage = async (userId, key, messageId, body = {}) => {
  if (!mongoose.isValidObjectId(messageId)) fail(400, 'Choose a valid message to edit.');
  const nextE2ee = body?.e2ee ? validateE2eeEnvelope(body.e2ee) : null;
  const nextText = nextE2ee ? '' : (typeof body?.text === 'string' ? body.text.trim() : '');
  if (!nextE2ee && !nextText) fail(400, 'Message cannot be empty.');
  if (nextText.length > 1000) fail(400, 'Keep messages under 1000 characters.');
  const { connection } = await visibleRelation(userId, key);
  if (connection.status !== 'CONNECTED') fail(403, 'Chat opens after you both accept a connection.');
  await flush(connection);
  const message = await Message.findOne({ _id: messageId, connectionId: key }).select('_id senderId deletedAt createdAt').lean();
  if (!message) fail(404, 'Message not found in this conversation.');
  if (String(message.senderId) !== String(userId)) fail(403, 'You can only edit your own messages.');
  if (message.deletedAt) fail(409, 'This message was deleted.');
  if (Date.now() - new Date(message.createdAt).getTime() > MESSAGE_EDIT_WINDOW_MS) {
    fail(409, 'Messages can only be edited within 15 minutes of sending.');
  }
  const now = new Date();
  await Message.updateOne({ _id: message._id }, { $set: { text: nextE2ee ? '' : nextText, e2ee: nextE2ee, editedAt: now } });
  await Message.updateMany(
    { connectionId: key, 'replyTo.id': id(message._id) },
    {
      $set: nextE2ee
        ? { 'replyTo.text': '', 'replyTo.e2ee': nextE2ee }
        : { 'replyTo.text': nextText.replace(/\s+/g, ' ').slice(0, 140), 'replyTo.e2ee': null }
    }
  ).catch(() => {});
  publishToUsers(connection.participants, 'conn:update', { connectionId: key, messageId: id(message._id) });
  return { success: true, messageId: id(message._id), text: nextText, e2ee: nextE2ee, editedAt: now };
};
const deleteChatMessage = async (userId, key, messageId) => {
  if (!mongoose.isValidObjectId(messageId)) fail(400, 'Choose a valid message to delete.');
  const { connection } = await visibleRelation(userId, key);
  if (connection.status !== 'CONNECTED') fail(403, 'Chat opens after you both accept a connection.');
  await flush(connection);
  const message = await Message.findOne({ _id: messageId, connectionId: key }).select('_id senderId imageId deletedAt').lean();
  if (!message) fail(404, 'Message not found in this conversation.');
  if (String(message.senderId) !== String(userId)) fail(403, 'You can only delete your own messages.');
  if (!message.deletedAt) {
    if (message.imageId && mongoose.isValidObjectId(message.imageId)) {
      const img = await ChatImage.findOne({ _id: message.imageId, connectionId: key }).select('storageKey').lean();
      if (img?.storageKey) await deleteObject(img.storageKey).catch(() => {});
      await ChatImage.deleteOne({ _id: message.imageId, connectionId: key }).catch(() => {});
    }
    await Message.updateOne(
      { _id: message._id },
      { $set: { deletedAt: new Date(), text: '', e2ee: null, imageId: null, imageWidth: null, imageHeight: null, reactions: {} }, $unset: { replyTo: '' } }
    );
    await Message.updateMany(
      { connectionId: key, 'replyTo.id': id(message._id) },
      { $set: { 'replyTo.text': 'Message deleted', 'replyTo.e2ee': null } }
    ).catch(() => {});
  }
  publishToUsers(connection.participants, 'conn:update', { connectionId: key, messageId: id(message._id) });
  return { success: true, messageId: id(message._id), deleted: true };
};
const updateChatPresence = async (userId, key, body = {}) => {
  const { connection, other } = await visibleRelation(userId, key);
  if (connection.status !== 'CONNECTED') fail(403, 'Chat opens after you both accept a connection.');
  const roomKey = connRoomKey(key);
  const prevViewerPresence = getRoomPresence(roomKey, userId);
  const nextTyping = Boolean(body?.typing);
  setRoomTyping(roomKey, userId, nextTyping);
  if (prevViewerPresence.typing !== nextTyping || !prevViewerPresence.online) {
    publishToUser(id(other), 'conn:presence', {
      connectionId: key,
      presence: getRoomPresence(roomKey, userId)
    });
  }
  return { presence: getRoomPresence(roomKey, id(other)) };
};
const seen = async (userId, key, revision) => {
  const { connection } = await visibleRelation(userId, key);
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > connection.revision) fail(400, 'Invalid connection view.');
  await Notification.updateMany({ toUserId: userId, connectionId: key, connectionRevision: { $lte: revision } }, { $set: { read: true } });
  return { success: true };
};
const blockPerson = async (userId, username, body) => {
  const { actor, other, connection } = await byUsername(userId, username, { allowOwnBlock: true });
  const row = connection || await ensure(actor, other);
  return mutate(userId, id(row), 'BLOCK', body);
};
const blockTablePeer = async (userId, code, peerId, body) => {
  const { actor, other, connection } = await byTablePeer(userId, code, peerId, { allowOwnBlock: true });
  const row = connection || await ensure(actor, other);
  return mutate(userId, id(row), 'BLOCK', body);
};
const saveReport = async (userId, actor, other, body) => {
  if (!['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'OTHER'].includes(body?.reason) || typeof body.note !== 'string' || body.note.trim().length > 500) fail(400, 'Choose a reason and keep your note under 500 characters.');
  const key = digest(`report:${userId}:${id(other)}:${new Date().toISOString().slice(0, 10)}`).slice(0, 24);
  await Report.updateOne({ _id: key }, { $setOnInsert: { reporterId: userId, targetId: other._id, reason: body.reason, note: body.note.trim(), status: 'OPEN', isTestReport: Boolean(actor.isTestAccount) } }, { upsert: true });
  return { success: true };
};
const reportPerson = async (userId, username, body) => {
  const { actor, other } = await byUsername(userId, username);
  return saveReport(userId, actor, other, body);
};
const reportByConnection = async (userId, key, body) => {
  const { actor, other } = await visibleRelation(userId, key);
  return saveReport(userId, actor, other, body);
};
const reportTablePeer = async (userId, code, peerId, body) => {
  const { actor, other } = await byTablePeer(userId, code, peerId);
  return saveReport(userId, actor, other, body);
};
const blocked = async (a, b) => Boolean(await Connection.exists({ _id: pairId(a, b), 'blockedBy.0': { $exists: true } }));
const listBlocked = async userId => {
  const [rows, known] = await Promise.all([
    Connection.find({ participants: userId, blockedBy: userId }).select('+blockedBy +outbox').limit(100).lean(),
    knownUserIdsFor(userId)
  ]);
  for (const row of rows) await flush(row);
  const users = await User.find({ _id: { $in: rows.flatMap(value => value.participants) } }).select(FIELDS).lean();
  return { connections: rows.map(value => {
    const other = users.find(person => id(person) !== userId && value.participants.some(part => id(part) === id(person)));
    return view(value, other || { displayName: 'Unavailable account' }, userId, other ? known.has(id(other)) : true);
  }) };
};
module.exports = { ensure, getPerson, getConnection, getTablePeer, prepareDuel, listConnections, listBlocked, mutate, requestConnection, requestByConnection, requestTablePeer, getChat, reactToChatMessage, editChatMessage, deleteChatMessage, updateChatPresence, seen, blockPerson, blockTablePeer, reportPerson, reportByConnection, reportTablePeer, visibleRelation, blocked, pairId, publicPerson, sameScope };
