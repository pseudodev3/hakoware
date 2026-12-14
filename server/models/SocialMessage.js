const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  connectionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  senderId: { type: String, required: true },
  sequence: { type: Number, required: true },
  text: { type: String, default: '', maxlength: 1000 },
  imageId: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatImage', default: null },
  imageWidth: { type: Number, default: null },
  imageHeight: { type: Number, default: null },
  replyTo: {
    id: { type: String },
    senderId: { type: String },
    text: { type: String, maxlength: 160 }
  },
  reactions: { type: mongoose.Schema.Types.Mixed, default: undefined },
  editedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
  createdAt: { type: Date, required: true },
});
schema.index({ connectionId: 1, sequence: -1 });
module.exports = mongoose.model('SocialMessage', schema);
