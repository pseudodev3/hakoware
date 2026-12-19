const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { TEMPLATES, getWorldEvent } = require('../services/contractGame');
const { loadContractsForUser } = require('../services/contractQueries');
const { buildAuraSummary } = require('../services/auraSummary');
const { getOpenSeatState } = require('../services/openSeat');
const { currentUserView, notificationView } = require('../services/clientViews');

router.get('/', auth, async (req, res) => {
  try {
    const [contracts, aura, openSeat] = await Promise.all([
      loadContractsForUser(req.user.id),
      buildAuraSummary(req.user.id),
      getOpenSeatState(req.user.id)
    ]);

    const [user, notifications] = await Promise.all([
      User.findById(req.user.id)
        .select('_id displayName username email avatar avatarFrame cardFinish profileDecoration inventory auraBalance plusInterestAt isTestAccount privacySettings')
        .lean(),
      Notification.find({ toUserId: req.user.id })
        .sort({ createdAt: -1 })
        .limit(50)
        .select('_id type title message friendshipId contractEventId cardTradeId duelId duelMatchId duelRevision connectionId connectionRevision wallPieceId wallWeekKey afterHoursActivityId sparkPostId sparkReplyId cosmeticOrderId read createdAt')
        .lean()
    ]);

    if (!user || !aura) return res.status(404).json({ msg: 'User not found' });
    await require('../services/productMetrics').recordVisit(req.user.id);

    const visibleNotifications = notifications
      .filter((notification) => notification.type !== 'CONTRACT_INVITE')
      .map(notificationView);

    return res.json({
      generatedAt: new Date(),
      user: currentUserView(user),
      contracts,
      meta: {
        templates: Object.values(TEMPLATES),
        worldEvent: getWorldEvent()
      },
      aura,
      openSeat,
      notifications: {
        items: visibleNotifications,
        unreadCount: visibleNotifications.filter((notification) => !notification.read).length
      }
    });
  } catch (error) {
    console.error('Bootstrap failed:', error.message);
    return res.status(500).json({ msg: 'Could not start Hakoware' });
  }
});

module.exports = router;
