const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const {
  issueStreamTicket,
  consumeStreamTicket,
  attachClient,
  publishToUser,
  publishToUsers,
  closeUserStreams,
  getConnectedUserIds
} = require('../services/realtimeHub');

const makeMockStream = () => {
  const req = new EventEmitter();
  const res = new EventEmitter();
  res.headers = {};
  res.chunks = [];
  res.statusCode = null;
  res.writableEnded = false;
  res.destroyed = false;
  res.flushed = false;
  res.status = (code) => { res.statusCode = code; return res; };
  res.setHeader = (key, value) => { res.headers[key.toLowerCase()] = value; };
  res.flushHeaders = () => { res.flushed = true; };
  res.write = (chunk) => { res.chunks.push(String(chunk)); return true; };
  res.end = () => { res.writableEnded = true; };
  return { req, res };
};

test('stream tickets are single-use and reject invalid or empty inputs', () => {
  assert.equal(issueStreamTicket(''), null);
  const issued = issueStreamTicket('user-alpha');
  assert.ok(issued && typeof issued.ticket === 'string' && issued.ticket.length >= 24);
  assert.equal(consumeStreamTicket(issued.ticket), 'user-alpha');
  assert.equal(consumeStreamTicket(issued.ticket), null);
  assert.equal(consumeStreamTicket(''), null);
  assert.equal(consumeStreamTicket('x'.repeat(200)), null);
});

test('attachClient configures SSE headers, delivers targeted events, isolates users, and cleans up on close', () => {
  const alice = makeMockStream();
  const bob = makeMockStream();
  attachClient('alice', alice.req, alice.res);
  attachClient('bob', bob.req, bob.res);

  assert.equal(alice.res.statusCode, 200);
  assert.equal(alice.res.headers['content-type'], 'text/event-stream; charset=utf-8');
  assert.equal(alice.res.headers['cache-control'], 'no-cache, no-transform');
  assert.equal(alice.res.headers['x-accel-buffering'], 'no');
  assert.equal(alice.res.flushed, true);
  assert.match(alice.res.chunks[0], /retry: 2000/);
  assert.match(alice.res.chunks[0], /event: ready/);

  const delivered = publishToUsers(['alice', 'alice', 'bob'], 'duo:invite', {
    friendshipId: 'f1',
    toUserId: 'bob',
    inviterName: '@alice'
  });
  assert.equal(delivered, 2);
  assert.equal(alice.res.chunks.length, 2);
  assert.equal(bob.res.chunks.length, 2);
  assert.match(bob.res.chunks[1], /^event: duo:invite\ndata: /);

  const notifCount = publishToUser('bob', 'notification:new', { type: 'CONTRACT_INVITE', friendshipId: 'f1' });
  assert.equal(notifCount, 1);
  assert.equal(alice.res.chunks.length, 2);
  assert.equal(bob.res.chunks.length, 3);
  assert.match(bob.res.chunks[2], /^event: notification:new\ndata: /);

  const connected = new Set(getConnectedUserIds());
  assert.equal(connected.has('alice'), true);
  assert.equal(connected.has('bob'), true);

  alice.req.emit('close');
  assert.equal(getConnectedUserIds().has('alice'), false);
  assert.equal(publishToUser('alice', 'duo:message', { friendshipId: 'f1' }), 0);

  closeUserStreams('bob');
  assert.equal(bob.res.writableEnded, true);
  assert.equal(getConnectedUserIds().has('bob'), false);
});

test('every server-published SSE event name is registered in src/lib/realtimeClient.js', () => {
  const rootDir = path.resolve(__dirname, '../..');
  const clientSource = fs.readFileSync(path.join(rootDir, 'src/lib/realtimeClient.js'), 'utf8');
  const match = clientSource.match(/const STREAM_EVENTS = \[([\s\S]*?)\];/);
  assert.ok(match, 'STREAM_EVENTS list must exist in src/lib/realtimeClient.js');
  const registered = new Set(
    [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1])
  );

  const serverDirs = [path.join(rootDir, 'server/routes'), path.join(rootDir, 'server/services')];
  const published = new Set();
  for (const dir of serverDirs) {
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.js')) continue;
      const source = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const hit of source.matchAll(/publishToUsers?\([^,]+,\s*'([^']+)'/g)) {
        published.add(hit[1]);
      }
    }
  }

  assert.ok(published.size > 0, 'Expected at least one published SSE event in server/');
  const missing = [...published].filter((name) => !registered.has(name));
  assert.deepEqual(missing, [], `Unregistered SSE event(s) in STREAM_EVENTS: ${missing.join(', ')}`);
});
