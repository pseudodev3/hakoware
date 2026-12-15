const mongoose = require('mongoose');

const ChatImageSchema = new mongoose.Schema({
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  friendshipId: { type: mongoose.Schema.Types.ObjectId, ref: 'Friendship', default: null },
  connectionId: { type: String, default: null, maxlength: 24 },
  storageKey: { type: String, required: true },
  mime: { type: String, required: true },
  encrypted: { type: Boolean, default: false },
  e2ee: { type: mongoose.Schema.Types.Mixed, default: null },
  width: { type: Number, default: null, min: 1, max: 10000 },
  height: { type: Number, default: null, min: 1, max: 10000 },
  status: { type: String, enum: ['PENDING', 'COMMITTED'], default: 'PENDING' },
  expiresAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});

ChatImageSchema.index({ friendshipId: 1, createdAt: -1 });
ChatImageSchema.index({ connectionId: 1, createdAt: -1 });
ChatImageSchema.index({ senderId: 1, createdAt: -1 });
ChatImageSchema.index({ senderId: 1, status: 1, expiresAt: 1 });
ChatImageSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model('ChatImage', ChatImageSchema);
