const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const VoiceNote = require('./models/VoiceNote');
require('dotenv').config();
const { assertBucketConfig } = require('./services/bucketStorage');
const { verifyEmailTransport } = require('./services/emailService');
const { startDebtWorker, stopDebtWorker } = require('./services/debtWorker');
const { startChaosWorker, stopChaosWorker } = require('./services/chaosWorker');
const { startVoiceCleanupWorker, stopVoiceCleanupWorker } = require('./services/voiceCleanupWorker');
const { startMomentWorker, stopMomentWorker } = require('./services/momentWorker');
const { startTradeWorker, stopTradeWorker } = require('./services/tradeWorker');
const { startPurchaseWorker, stopPurchaseWorker } = require('./services/purchaseWorker');
const securityHeaders = require('./middleware/securityHeaders');
const requestGuard = require('./middleware/requestGuard');

const MONGO_URI = process.env.MONGO_URI;
const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_URL = process.env.FRONTEND_URL;
const PORT = Number(process.env.PORT) || 5001;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

if (!MONGO_URI) {
  console.error('MONGO_URI is required');
  process.exit(1);
}
if (!JWT_SECRET) {
  console.error('JWT_SECRET is required');
  process.exit(1);
}
if (IS_PRODUCTION && !FRONTEND_URL) {
  console.error('FRONTEND_URL is required in production');
  process.exit(1);
}

try {
  assertBucketConfig();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (process.env.COSMETIC_SALES_ENABLED === 'true' && (!process.env.COSMETIC_PAYMENT_PROVIDER || process.env.COSMETIC_PAYMENT_PROVIDER === 'nowpayments')) {
  const issues = require('./services/nowpaymentsCheckout').configurationIssues();
  if (issues.length) console.warn('Cosmetic checkout configuration incomplete:', issues.join('; '));
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', Math.max(1, Number(process.env.TRUST_PROXY_HOPS) || 1));
app.use(securityHeaders);

app.get('/brand/hakoware-mark.jpg', (req, res) => {
  res.set('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
  res.sendFile(path.join(__dirname, 'assets', 'hakoware-mark.jpg'));
});

app.get('/brand/hakoware-mark-v2.jpg', (req, res) => {
  res.set('Cache-Control', 'public, max-age=604800, immutable');
  res.sendFile(path.join(__dirname, 'assets', 'hakoware-mark-v2.jpg'));
});

app.use(cors(require('./services/siteCors').createCorsOptions()));
// Legacy real-money payment webhooks stay unmounted when Aura-only cosmetics are active.
if (process.env.COSMETIC_SALES_ENABLED === 'true') {
  // Signature verification requires the original bytes, before JSON parsing.
  app.use('/api/payments/stripe/webhook', require('./routes/stripeWebhook'));
  app.use('/api/payments/nowpayments/webhook', require('./routes/nowpaymentsWebhook'));
}
app.use(express.json({ limit: '1mb' }));
app.use(requestGuard);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/bootstrap', require('./routes/bootstrap'));
app.use('/api/e2ee', require('./routes/e2ee'));
app.use('/api/friendships', require('./routes/contractTimeline'));
app.use('/api/friendships', require('./routes/friendships'));
app.use('/api/voice-notes', require('./routes/voiceNotes'));
app.use('/api/chat-images', require('./routes/chatImages'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/push', require('./routes/push'));
app.use('/api/stream', require('./routes/stream'));
app.use('/api/aura', require('./routes/aura'));
app.use('/api/aura/bank', require('./routes/auraBank'));
app.use('/api/cards', require('./routes/cards'));
app.use('/api/duels', require('./routes/duels'));
app.use('/api/stranger-table', require('./routes/strangerTable'));
app.use('/api/people', require('./routes/people'));
app.use('/api/chat-links', require('./routes/chatLinks')());
app.use('/api/after-hours/wall', require('./routes/roomWall'));
app.use('/api/bounties', require('./routes/bounties'));
app.use('/api/open-seat', require('./routes/openSeat'));
app.use('/api/after-hours', require('./routes/afterHours'));
app.use('/api/sparks', require('./routes/sparks'));
app.use('/api/world-activity', require('./routes/worldActivity'));
app.use('/api/presentation', require('./routes/presentation'));
app.use('/api/cosmetics', require('./routes/cosmetics'));
app.use('/api/users', require('./routes/users'));
app.use('/api/growth', require('./routes/growth'));
app.use('/api/founder', require('./routes/founderAdmin'));
app.use('/api/test-lab', require('./routes/testLab'));

app.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? 'healthy' : 'starting'
  });
});

app.get('/', (req, res) => res.json({ service: 'hakoware-api', status: 'ok' }));

app.use((err, req, res, next) => {
  if (err?.message === 'Origin not allowed by CORS') return res.status(403).json({ msg: 'Origin not allowed' });
  if (err instanceof SyntaxError && 'body' in err) return res.status(400).json({ msg: 'Invalid JSON body' });
  if (err?.code === 'LIMIT_FILE_SIZE') {
    const url = String(req.originalUrl || '');
    const avatarUpload = url.includes('/api/users/avatar');
    const chatImageUpload = url.includes('/api/chat-images');
    return res.status(413).json({ msg: avatarUpload ? 'Avatar image is too large' : chatImageUpload ? 'Photo is too large (max 4 MB)' : 'Audio file is too large' });
  }
  if (err?.message === 'Only supported audio uploads are allowed') return res.status(415).json({ msg: 'Only supported audio uploads are allowed' });
  if (err?.message === 'Use a JPG, PNG, or WebP image') return res.status(415).json({ msg: 'Use a JPG, PNG, or WebP image' });
  console.error(err);
  return res.status(500).json({ msg: 'Server error' });
});

let server;

async function start() {
  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');

  const legacyVoiceMigration = await VoiceNote.updateMany(
    { status: { $exists: false } },
    { $set: { status: 'COMMITTED', expiresAt: null } }
  );
  if (legacyVoiceMigration.modifiedCount > 0) {
    console.log('Migrated legacy voice notes:', legacyVoiceMigration.modifiedCount);
  }

  const emailStatus = await verifyEmailTransport();
  if (!emailStatus.configured) {
    console.warn('Brevo email delivery is not configured');
  } else if (emailStatus.verified) {
    console.log(`Brevo API verified (${emailStatus.from})`);
  } else {
    console.warn(`Brevo API verification failed: ${emailStatus.error || 'unknown error'}`);
  }

  server = app.listen(PORT, '0.0.0.0', () => console.log(`Hakoware API listening on port ${PORT}`));
  startDebtWorker();
  startChaosWorker();
  startVoiceCleanupWorker();
  startMomentWorker();
  startTradeWorker();
  startPurchaseWorker();
}

async function shutdown(signal) {
  console.log(`${signal} received, shutting down gracefully`);
  const forceExit = setTimeout(() => process.exit(1), 10000);
  forceExit.unref();
  require('./services/realtimeHub').closeAllStreams();
  await Promise.all([stopDebtWorker(), stopChaosWorker(), stopVoiceCleanupWorker(), stopMomentWorker(), stopTradeWorker(), stopPurchaseWorker()]);
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.close();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start().catch((error) => {
  console.error('Failed to start Hakoware API:', error);
  process.exit(1);
});
