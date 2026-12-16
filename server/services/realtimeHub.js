const crypto = require('crypto');

const TICKET_TTL_MS = 30 * 1000;
const MAX_TICKETS = 4000;
const MAX_STREAMS_PER_USER = 6;
const HEARTBEAT_MS = 15 * 1000;

const tickets = new Map();
const clientsByUser = new Map();

const pruneExpiredTickets = (now = Date.now()) => {
  for (const [token, entry] of tickets.entries()) {
    if (!entry || entry.expiresAt <= now) tickets.delete(token);
  }
  while (tickets.size > MAX_TICKETS) {
    const oldest = tickets.keys().next().value;
    if (oldest === undefined) break;
    tickets.delete(oldest);
  }
};

const issueStreamTicket = (userId) => {
  const uid = String(userId || '').trim();
  if (!uid) return null;
  const now = Date.now();
  if (tickets.size > 128) pruneExpiredTickets(now);
  const ticket = crypto.randomBytes(24).toString('base64url');
  tickets.set(ticket, { userId: uid, expiresAt: now + TICKET_TTL_MS });
  return { ticket, expiresInMs: TICKET_TTL_MS };
};

const consumeStreamTicket = (rawTicket) => {
  const ticket = typeof rawTicket === 'string' ? rawTicket.trim() : '';
  if (!ticket || ticket.length > 96) return null;
  const entry = tickets.get(ticket);
  tickets.delete(ticket);
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.userId;
};

const safeWrite = (res, chunk) => {
  try {
    if (!res.writableEnded && !res.destroyed) {
      res.write(chunk);
      return true;
    }
  } catch {
    /* Dead client socket; caller will detach. */
  }
  return false;
};

const detachClient = (userId, client) => {
  if (client.heartbeat) {
    clearInterval(client.heartbeat);
    client.heartbeat = null;
  }
  const set = clientsByUser.get(userId);
  if (!set) return;
  set.delete(client);
  if (set.size === 0) clientsByUser.delete(userId);
};

const attachClient = (userId, req, res) => {
  const uid = String(userId || '').trim();
  if (!uid) return res.status(401).end();

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  let set = clientsByUser.get(uid);
  if (!set) {
    set = new Set();
    clientsByUser.set(uid, set);
  }
  while (set.size >= MAX_STREAMS_PER_USER) {
    const oldest = set.values().next().value;
    if (!oldest) break;
    detachClient(uid, oldest);
    try { oldest.res.end(); } catch { /* Best effort close. */ }
  }

  const client = { res, heartbeat: null };
  set.add(client);
  safeWrite(res, 'retry: 2000\nevent: ready\ndata: {"ok":true}\n\n');

  client.heartbeat = setInterval(() => {
    if (!safeWrite(res, 'event: ping\ndata: {}\n\n')) {
      detachClient(uid, client);
    }
  }, HEARTBEAT_MS);
  if (typeof client.heartbeat.unref === 'function') client.heartbeat.unref();

  req.on('close', () => detachClient(uid, client));
  res.on('error', () => detachClient(uid, client));
  return client;
};

const publishToUser = (userId, event, data = {}) => {
  const uid = String(userId || '').trim();
  if (!uid) return 0;
  const set = clientsByUser.get(uid);
  if (!set || set.size === 0) return 0;
  const frame = `event: ${String(event || 'update')}\ndata: ${JSON.stringify(data)}\n\n`;
  let delivered = 0;
  for (const client of [...set]) {
    if (safeWrite(client.res, frame)) {
      delivered += 1;
    } else {
      detachClient(uid, client);
    }
  }
  return delivered;
};

const publishToUsers = (userIds, event, data = {}) => {
  const unique = new Set((userIds || []).map((val) => String(val || '').trim()).filter(Boolean));
  let total = 0;
  for (const uid of unique) {
    total += publishToUser(uid, event, data);
  }
  return total;
};

const closeUserStreams = (userId) => {
  const uid = String(userId || '').trim();
  if (!uid) return;
  const set = clientsByUser.get(uid);
  if (set) {
    for (const client of [...set]) {
      detachClient(uid, client);
      try { client.res.end(); } catch { /* Best effort close. */ }
    }
  }
  for (const [token, entry] of tickets.entries()) {
    if (entry && entry.userId === uid) tickets.delete(token);
  }
};

const closeAllStreams = () => {
  for (const [uid, set] of clientsByUser.entries()) {
    for (const client of [...set]) {
      detachClient(uid, client);
      try { client.res.end(); } catch { /* Best effort shutdown. */ }
    }
  }
  tickets.clear();
};

const getConnectedUserIds = () => new Set(clientsByUser.keys());

const getRealtimeStats = () => {
  let activeStreams = 0;
  for (const set of clientsByUser.values()) activeStreams += set.size;
  return {
    activeUsers: clientsByUser.size,
    activeStreams,
    pendingTickets: tickets.size
  };
};

module.exports = {
  issueStreamTicket,
  consumeStreamTicket,
  attachClient,
  publishToUser,
  publishToUsers,
  closeUserStreams,
  closeAllStreams,
  getConnectedUserIds,
  getRealtimeStats
};
