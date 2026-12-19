const mongoose = require('mongoose');

const PerspectiveSchema = new mongoose.Schema({
  baseDebt: { type: Number, default: 0 },
  limit: { type: Number, default: 7 },
  lastInteraction: { type: Date, default: Date.now },
  wasBankrupt: { type: Boolean, default: false },
  bankruptAt: { type: Date, default: null },
  bankruptcyNoticeKey: { type: String, default: null },
  recoveryRequired: { type: Boolean, default: false },
  calculatedDebt: { type: Number, default: 0 },
  calculatedAt: { type: Date, default: Date.now },
  daysMissed: { type: Number, default: 0 },
  isBankrupt: { type: Boolean, default: false },
  isInWarningZone: { type: Boolean, default: false },
  daysUntilBankrupt: { type: Number, default: 7 },
  pausedAt: { type: Date, default: null },
  pausedUntil: { type: Date, default: null },
  pauseNote: { type: String, default: '', maxlength: 140 },
  lastPauseAt: { type: Date, default: null }
}, { _id: false });

const SeasonSchema = new mongoose.Schema({
  number: { type: Number, default: 1, min: 1 },
  status: { type: String, enum: ['PENDING', 'ACTIVE', 'COMPLETE'], default: 'PENDING' },
  lengthDays: { type: Number, default: 30, min: 1, max: 365 },
  startedAt: { type: Date, default: null },
  endsAt: { type: Date, default: null }
}, { _id: false });

const ChaosEventSchema = new mongoose.Schema({
  eventId: { type: String, default: null },
  type: { type: String, default: null },
  name: { type: String, default: null },
  description: { type: String, default: null },
  targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  startedAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { _id: false });

const ChaosSchema = new mongoose.Schema({
  level: { type: Number, default: 0, min: 0, max: 5 },
  nextEventAt: { type: Date, default: null },
  activeEvent: { type: ChaosEventSchema, default: null },
  wantedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  wantedStartedAt: { type: Date, default: null },
  wantedUntil: { type: Date, default: null },
  lastConsequence: { type: String, default: null }
}, { _id: false });

const GrudgeSchema = new mongoose.Schema({
  active: { type: Boolean, default: false },
  claimantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  victimId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  claimantName: { type: String, default: null },
  victimName: { type: String, default: null },
  createdAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  revengeUsed: { type: Boolean, default: false },
  originalClaimAmount: { type: Number, default: 0, min: 0 }
}, { _id: false });

const ClaimStateSchema = new mongoose.Schema({
  user1WindowKey: { type: Date, default: null },
  user2WindowKey: { type: Date, default: null },
  user1LastClaimedAt: { type: Date, default: null },
  user2LastClaimedAt: { type: Date, default: null },
  user1LastFlareAt: { type: Date, default: null },
  user2LastFlareAt: { type: Date, default: null }
}, { _id: false });

const KeepsakeSchema = new mongoose.Schema({
  eventId: { type: mongoose.Schema.Types.ObjectId, default: null },
  savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authorName: { type: String, required: true, maxlength: 80 },
  text: { type: String, required: true, maxlength: 600 },
  kind: { type: String, enum: ['MESSAGE', 'VOICE', 'POSTCARD', 'NOTE'], default: 'MESSAGE' },
  style: { type: String, default: null, maxlength: 24 },
  createdAt: { type: Date, default: Date.now }
});

const CapsuleSchema = new mongoose.Schema({
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  senderName: { type: String, required: true, maxlength: 80 },
  title: { type: String, required: true, maxlength: 80 },
  text: { type: String, required: true, maxlength: 800 },
  unlockAt: { type: Date, required: true },
  twoKey: { type: Boolean, default: false },
  keyTurnedBy: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  createdAt: { type: Date, default: Date.now },
  openedAt: { type: Date, default: null }
});

const MoodSlotSchema = new mongoose.Schema({
  mood: { type: String, enum: ['COZY', 'HEADS_DOWN', 'NEED_LAUGH', 'LOW_BATTERY', 'UP_FOR_COFFEE', null], default: null },
  updatedAt: { type: Date, default: null }
}, { _id: false });

const MoodsSchema = new mongoose.Schema({
  user1: { type: MoodSlotSchema, default: () => ({}) },
  user2: { type: MoodSlotSchema, default: () => ({}) }
}, { _id: false });

const WeeklyReflectionSchema = new mongoose.Schema({
  weekKey: { type: String, default: '', maxlength: 16 },
  prompt: { type: String, default: '', maxlength: 180 },
  user1Answer: { type: String, default: '', maxlength: 400 },
  user1At: { type: Date, default: null },
  user2Answer: { type: String, default: '', maxlength: 400 },
  user2At: { type: Date, default: null },
  pinned: { type: Boolean, default: false }
}, { _id: false });

const DuoGiftSchema = new mongoose.Schema({
  giftId: { type: String, required: true, maxlength: 32 },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  senderName: { type: String, required: true, maxlength: 80 },
  label: { type: String, required: true, maxlength: 64 },
  cost: { type: Number, default: 0, min: 0 },
  note: { type: String, default: '', maxlength: 160 },
  createdAt: { type: Date, default: Date.now }
});

const CoffeeStateSchema = new mongoose.Schema({
  user1At: { type: Date, default: null },
  user2At: { type: Date, default: null }
}, { _id: false });

const DuoMiniGameSchema = new mongoose.Schema({
  roundId: { type: String, default: '' },
  kind: { type: String, enum: ['CONNECT_FOUR', 'TIC_TAC_TOE', 'RPS', null], default: null },
  variant: { type: String, enum: ['CLASSIC', 'BOLT', null], default: null },
  startedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  turn: { type: Number, default: 1 },
  board: { type: [Number], default: [] },
  p1Trail: { type: [Number], default: [] },
  p2Trail: { type: [Number], default: [] },
  lastMove: { type: Number, default: null },
  winLine: { type: [Number], default: [] },
  rpsRound: { type: Number, default: 1 },
  p1Wins: { type: Number, default: 0 },
  p2Wins: { type: Number, default: 0 },
  p1Choice: { type: String, default: null },
  p2Choice: { type: String, default: null },
  rpsHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
  winner: { type: String, enum: ['P1', 'P2', 'DRAW', null], default: null },
  completedAt: { type: Date, default: null },
  createdAt: { type: Date, default: null }
}, { _id: false });

const HangoutPlanSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 100 },
  when: { type: String, default: '', maxlength: 40 },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  pinned: { type: Boolean, default: false },
  confirmedBy: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  completedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});

const HangoutCheckSchema = new mongoose.Schema({
  initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  label: { type: String, default: '', maxlength: 80 },
  initiatedAt: { type: Date, default: null }
}, { _id: false });

const SpecialDateSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 60 },
  dateKey: { type: String, required: true, maxlength: 10 },
  annual: { type: Boolean, default: false },
  addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
});

const FriendshipSchema = new mongoose.Schema({
  user1: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  user2: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  user1DisplayName: String,
  user2DisplayName: String,
  status: { type: String, enum: ['PENDING', 'ACTIVE', 'BLOCKED'], default: 'PENDING' },
  isTestData: { type: Boolean, default: false, index: true },
  testOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  checkinLease: { token: String, expiresAt: Date },
  templateId: { type: String, default: 'DONT_GHOST', index: true },
  duoXP: { type: Number, default: 0, min: 0 },
  duoLevel: { type: Number, default: 1, min: 1 },
  duoTitle: { type: String, default: 'New Contract' },
  season: { type: SeasonSchema, default: () => ({}) },
  chaos: { type: ChaosSchema, default: () => ({}) },
  grudge: { type: GrudgeSchema, default: () => ({}) },
  claimState: { type: ClaimStateSchema, default: () => ({}) },
  flareReceipts: { type: [new mongoose.Schema({ eventId: mongoose.Schema.Types.ObjectId, senderId: mongoose.Schema.Types.ObjectId, targetId: mongoose.Schema.Types.ObjectId, createdAt: Date, done: { type: Boolean, default: false } }, { _id: false })], default: [], select: false },
  identity: { type: new mongoose.Schema({ name: { type: String, default: '', maxlength: 64 }, palette: { type: String, enum: ['citron', 'clay', 'iris', 'sky', 'rose', 'sand', 'matcha', 'cobalt'], default: 'citron' }, cover: { type: String, enum: ['monolith', 'arch', 'stripe', 'checker', 'terrazzo', 'linen', 'orbits', 'waves', 'rays'], default: 'monolith' } }, { _id: false }), default: () => ({}) },
  keepsakes: { type: [KeepsakeSchema], default: [] },
  capsules: { type: [CapsuleSchema], default: [] },
  moods: { type: MoodsSchema, default: () => ({}) },
  weeklyReflection: { type: WeeklyReflectionSchema, default: () => ({}) },
  duoGifts: { type: [DuoGiftSchema], default: [] },
  lastCoffeeBy: { type: CoffeeStateSchema, default: () => ({}) },
  miniGame: { type: DuoMiniGameSchema, default: () => ({}) },
  plans: { type: [HangoutPlanSchema], default: [] },
  hangoutCheck: { type: HangoutCheckSchema, default: () => ({}) },
  hangoutCount: { type: Number, default: 0, min: 0 },
  warmSeatCount: { type: Number, default: 0, min: 0 },
  lastWarmSeatDayKey: { type: String, default: null },
  specialDates: { type: [SpecialDateSchema], default: [] },
  mutedBy: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  user1Perspective: { type: PerspectiveSchema, default: () => ({}) },
  user2Perspective: { type: PerspectiveSchema, default: () => ({}) }
}, { timestamps: true });

FriendshipSchema.index({ user1: 1, user2: 1 }, { unique: true });
FriendshipSchema.index({ templateId: 1, status: 1, 'season.status': 1, 'chaos.nextEventAt': 1 });
FriendshipSchema.index({ templateId: 1, status: 1, 'season.status': 1, 'chaos.activeEvent.expiresAt': 1 });

module.exports = mongoose.model('Friendship', FriendshipSchema);
