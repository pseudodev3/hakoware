const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const User = require('../models/User');
const Friendship = require('../models/Friendship');
const DuelRoom = require('../models/DuelRoom');
const Bounty = require('../models/Bounty');
const Notification = require('../models/Notification');
const { deal } = require('../services/duelRules');
const { maskFor } = require('../services/quietIdentity');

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
      avatar: `/uploads/${name.toLowerCase()}.png`,
      auraBalance: 200,
      privacySettings: { optOutPublicBankruptcy: false }
    });
    const [ari, maya, sol] = await Promise.all([makeUser('Ari'), makeUser('Maya'), makeUser('Sol')]);
    const app = express();
    app.use(express.json());
    app.use(require('../middleware/requestGuard'));
    app.use('/api/duels', require('../routes/duels'));
    app.use('/api/people', require('../routes/people'));
    app.use('/api/bounties', require('../routes/bounties'));
    app.use('/api/aura', require('../routes/aura'));
    app.use('/api/users', require('../routes/users'));
    server = await new Promise((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const req = async (user, path, body) => {
      const token = jwt.sign({ user: { id: String(user._id), v: 0 } }, process.env.JWT_SECRET);
      const res = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'x-auth-token': token },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      return { status: res.status, data: await res.json() };
    };

    // 1. Open Table stays veiled before mutual connection.
    assert.equal((await req(ari, '/duels/open-table/enter', { clientId: randomUUID() })).data.status, 'WAITING');
    const matched = await req(sol, '/duels/open-table/enter', { clientId: randomUUID() });
    assert.equal(matched.data.status, 'MATCHED');
    const duelId = matched.data.duelId;
    const ariDuel = (await req(ari, `/duels/${duelId}`)).data;
    assert.equal(ariDuel.partner.masked, true);
    assert.equal(ariDuel.partner.username, null);
    assert.equal(ariDuel.partner.avatar, null);
    assert.equal(ariDuel.partner.displayName, maskFor(sol._id).displayName);

    const openNotices = await Notification.find({ duelId }).lean();
    assert.ok(openNotices.every((n) => !n.message.includes('Ari') && !n.message.includes('Sol')));

    // Finish the round so connection can be requested via opaque connectionId.
    const room = await DuelRoom.findById(duelId).select('+state').lean();
    room.state.current = {
      ...room.state.current,
      ...deal([String(ari._id), String(sol._id)], String(ari._id), [
        'OATH', 'WATCHER', 'SIGNAL_FLARE', 'WATCHER', 'GHOST', 'GHOST',
        'SIGNAL_FLARE', 'ORBIT', 'PURIFY', 'SIGNAL_FLARE', 'PURIFY', 'SIGNAL_FLARE'
      ])
    };
    await DuelRoom.updateOne({ _id: duelId }, { $set: { state: room.state } });
    const finished = await req(ari, `/duels/${duelId}/play`, {
      revision: ariDuel.revision,
      matchId: ariDuel.matchId,
      cardId: 'OATH',
      clientId: randomUUID()
    });
    assert.equal(finished.data.status, 'FINISHED');
    assert.equal(finished.data.partner.masked, true);

    // Request connection by connectionId (without knowing username).
    const requested = await req(ari, `/people/connections/${duelId}/connect`, {
      revision: 0,
      clientId: randomUUID()
    });
    assert.equal(requested.status, 200);
    assert.equal(requested.data.connection.status, 'PENDING');
    assert.equal(requested.data.connection.partner.masked, true);

    // Pending invitation keeps both players veiled until mutual accept.
    const solPending = (await req(sol, '/people/connections')).data.connections[0];
    assert.equal(solPending.status, 'PENDING');
    assert.equal(solPending.partner.masked, true);
    assert.equal(solPending.partner.username, null);
    assert.equal(solPending.partner.displayName, maskFor(ari._id).displayName);

    // Mutual accept unmasks both sides!
    const accepted = await req(sol, `/people/connections/${duelId}/action`, {
      action: 'ACCEPT',
      revision: 1,
      clientId: randomUUID()
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.data.connection.status, 'CONNECTED');
    assert.equal(accepted.data.connection.partner.masked, false);
    assert.equal(accepted.data.connection.partner.displayName, 'Ari');
    assert.equal(accepted.data.connection.partner.username, 'ari');
    assert.equal(accepted.data.connection.partner.maskName, maskFor(ari._id).displayName);

    const ariDuelAfter = (await req(ari, `/duels/${duelId}`)).data;
    assert.equal(ariDuelAfter.partner.masked, false);
    assert.equal(ariDuelAfter.partner.displayName, 'Sol');

    // 2. Arena public boards (Bounties, Grudges, Shame) mask strangers, reveal Duo friends.
    const oldDate = new Date(Date.now() - 20 * 86400000);
    const duo = await Friendship.create({
      user1: ari._id,
      user2: maya._id,
      user1DisplayName: 'Ari',
      user2DisplayName: 'Maya',
      status: 'ACTIVE',
      templateId: 'DONT_GHOST',
      user1Perspective: { limit: 3, baseDebt: 10, lastInteraction: oldDate },
      user2Perspective: { limit: 3, baseDebt: 0, lastInteraction: new Date() },
      grudge: {
        active: true,
        claimantId: maya._id,
        claimantName: 'Maya',
        victimId: ari._id,
        victimName: 'Ari',
        originalClaimAmount: 30,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 5 * 86400000)
      }
    });
    await Bounty.create({
      friendshipId: duo._id,
      senderId: maya._id,
      senderName: 'Maya',
      targetId: ari._id,
      targetName: 'Ari',
      amount: 40,
      partnerAmount: 40,
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 86400000)
    });

    // Make a 4th user who knows nobody.
    const outsider = await makeUser('Outside');
    const outsiderBounties = (await req(outsider, '/bounties/active')).data;
    assert.equal(outsiderBounties[0].targetMasked, true);
    assert.equal(outsiderBounties[0].targetName, maskFor(ari._id).displayName);
    assert.equal(outsiderBounties[0].targetAvatar, null);

    const mayaBounties = (await req(maya, '/bounties/active')).data;
    assert.equal(mayaBounties[0].targetMasked, false);
    assert.equal(mayaBounties[0].targetName, 'Ari');

    const outsiderGrudges = (await req(outsider, '/aura/grudges/public')).data;
    assert.equal(outsiderGrudges[0].claimantMasked, true);
    assert.equal(outsiderGrudges[0].victimMasked, true);
    assert.equal(outsiderGrudges[0].claimantName, maskFor(maya._id).displayName);
    assert.equal(outsiderGrudges[0].victimName, maskFor(ari._id).displayName);

    const outsiderShame = (await req(outsider, '/users/leaderboard')).data;
    assert.equal(outsiderShame[0].masked, true);
    assert.equal(outsiderShame[0].username, null);
    assert.equal(outsiderShame[0].displayName, maskFor(ari._id).displayName);

    const mayaShame = (await req(maya, '/users/leaderboard')).data;
    assert.equal(mayaShame[0].masked, false);
    assert.equal(mayaShame[0].displayName, 'Ari');

    console.log('PASS: quiet identity masks strangers across Open Tables, pending connections, Bounties, Grudges, and Shame Board, while revealing accepted connections and 1:1 Duo partners.');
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
