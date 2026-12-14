const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');

const User = require('../models/User');
const Friendship = require('../models/Friendship');
const ChatImage = require('../models/ChatImage');

// Minimal valid 1x1 PNG buffer (passes magic-byte signature validation)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function run() {
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hakoware-chat-img-'));
  process.env.LOCAL_STORAGE_DIR = storageDir;
  process.env.JWT_SECRET = randomBytes(32).toString('hex');

  const mongo = await MongoMemoryServer.create({ binary: { version: '8.0.12' } });
  let server;
  try {
    await mongoose.connect(mongo.getUri());
    const [ari, maya, sol] = await User.create(
      ['Ari', 'Maya', 'Sol'].map((name) => ({
        displayName: name,
        username: `${name.toLowerCase()}_img`,
        email: `${name.toLowerCase()}-img@example.test`,
        password: 'local-fixture'
      }))
    );

    const friendship = await Friendship.create({
      user1: ari._id,
      user2: maya._id,
      user1DisplayName: 'Ari',
      user2DisplayName: 'Maya',
      status: 'ACTIVE',
      user1Perspective: { limit: 3 },
      user2Perspective: { limit: 3 }
    });

    const app = express();
    app.use(express.json());
    app.use('/api/chat-images', require('../routes/chatImages'));
    app.use('/api/friendships', require('../routes/contractTimeline'));

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const tokenFor = (u) => jwt.sign({ user: { id: String(u._id), v: 0 } }, process.env.JWT_SECRET);

    // 1. Reject forged non-image bytes masquerading as PNG
    const badForm = new FormData();
    badForm.append('friendshipId', String(friendship._id));
    badForm.append('photo', new Blob([Buffer.from('<svg>alert(1)</svg>')], { type: 'image/png' }), 'fake.png');
    const badRes = await fetch(`${base}/api/chat-images/upload`, {
      method: 'POST',
      headers: { 'x-auth-token': tokenFor(ari) },
      body: badForm
    });
    assert.equal(badRes.status, 400, 'forged non-image bytes must be rejected');

    // 2. Reject outsider uploading to someone else's Duo
    const outsiderForm = new FormData();
    outsiderForm.append('friendshipId', String(friendship._id));
    outsiderForm.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'pic.png');
    const outsiderUp = await fetch(`${base}/api/chat-images/upload`, {
      method: 'POST',
      headers: { 'x-auth-token': tokenFor(sol) },
      body: outsiderForm
    });
    assert.equal(outsiderUp.status, 404, 'outsider cannot upload to another Duo');

    // 3. Upload valid PNG as Ari
    const goodForm = new FormData();
    goodForm.append('friendshipId', String(friendship._id));
    goodForm.append('width', '640');
    goodForm.append('height', '480');
    goodForm.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'pic.png');
    const upRes = await fetch(`${base}/api/chat-images/upload`, {
      method: 'POST',
      headers: { 'x-auth-token': tokenFor(ari) },
      body: goodForm
    });
    assert.equal(upRes.status, 201);
    const uploaded = await upRes.json();
    assert.ok(uploaded.id);
    assert.equal(uploaded.width, 640);
    assert.equal(uploaded.height, 480);

    // 4. Send message with imageId + caption in Duo chat
    const sendRes = await fetch(`${base}/api/friendships/${friendship._id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-auth-token': tokenFor(ari) },
      body: JSON.stringify({
        clientId: `img_test_${randomBytes(10).toString('hex')}`,
        imageId: uploaded.id,
        text: 'Coffee stop!'
      })
    });
    assert.equal(sendRes.status, 200);
    const sent = await sendRes.json();
    assert.equal(sent.item.kind, 'IMAGE');
    assert.equal(sent.item.text, 'Coffee stop!');
    assert.equal(sent.item.image.imageUrl, `/api/chat-images/${uploaded.id}/file`);

    // 5. Partner Maya can fetch the private image bytes; outsider Sol gets 403
    const mayaFile = await fetch(`${base}${sent.item.image.imageUrl}`, {
      headers: { 'x-auth-token': tokenFor(maya) }
    });
    assert.equal(mayaFile.status, 200);
    assert.equal(mayaFile.headers.get('content-type'), 'image/png');
    const mayaBuf = Buffer.from(await mayaFile.arrayBuffer());
    assert.deepEqual(mayaBuf, TINY_PNG);

    const solFile = await fetch(`${base}${sent.item.image.imageUrl}`, {
      headers: { 'x-auth-token': tokenFor(sol) }
    });
    assert.equal(solFile.status, 403, 'outsider must be blocked from private chat photos');

    // 6. Deleting message cleans up ChatImage record and stored file
    const delRes = await fetch(`${base}/api/friendships/${friendship._id}/messages/${sent.item.id}`, {
      method: 'DELETE',
      headers: { 'x-auth-token': tokenFor(ari) }
    });
    assert.equal(delRes.status, 200);
    assert.equal(await ChatImage.findById(uploaded.id), null);

    const afterDel = await fetch(`${base}${sent.item.image.imageUrl}`, {
      headers: { 'x-auth-token': tokenFor(maya) }
    });
    assert.equal(afterDel.status, 404);

    console.log('PASS: Chat image magic-byte validation, private participant isolation, Duo messaging, streaming, and delete cleanup passed.');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
    await fs.rm(storageDir, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
