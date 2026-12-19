const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const Notification = require('../models/Notification');
const ContractEvent = require('../models/ContractEvent');
const Friendship = require('../models/Friendship');
const { ensureActiveGameState } = require('../services/contractQueries');
const { loadTimeline, sendMessage, editMessage, toggleDuoMute, updateDuoPresence } = require('../services/contractTimeline');
const { publishToUser } = require('../services/realtimeHub');
const { getStory, saveKeepsake, removeKeepsake, createCapsule, openCapsule, sendPostcard, sendPeaceOffering, acceptPeaceOffering, toggleMessageReaction, deleteContractMessage, setDuoMood, answerWeeklyReflection, pinWeeklyReflection, sendDuoGift, leaveCoffee, activateLowBatteryPause, resumeFromLowBatteryPause, startBreatherPause, coverPartnerTab } = require('../services/duoCare');
const { startDuoMiniGame, submitDuoMiniGame } = require('../services/cozyGames');
const { addDuoPlan, togglePinDuoPlan, removeDuoPlan, confirmDuoPlan, confirmStandaloneHangout, addSpecialDate, removeSpecialDate } = require('../services/duoPlans');
const { sendRouteError } = require('../services/httpError');
const { createRateLimiter } = require('../middleware/rateLimit');
const messageLimiter = createRateLimiter({ name: 'contract-message', windowMs: 60 * 1000, max: 30, keyGenerator: (req) => req.user?.id || req.ip, message: 'Give your friend a moment. Try again shortly.' });
const presenceLimiter = createRateLimiter({ name: 'contract-presence', windowMs: 60 * 1000, max: 120, keyGenerator: (req) => req.user?.id || req.ip, message: 'Slow down slightly.' });

const activeParticipant = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ msg: 'Contract not found' });
    const friendship = await Friendship.findOne({ _id: req.params.id, status: 'ACTIVE', $or: [{ user1: req.user.id }, { user2: req.user.id }] });
    if (!friendship) return res.status(404).json({ msg: 'Active contract not found' });
    await ensureActiveGameState(friendship);
    req.friendship = friendship;
    return next();
  } catch (error) { return sendRouteError(res, error, 'Could not open this friend space'); }
};
router.get('/:id/timeline', auth, activeParticipant, async (req, res) => {
  try { return res.json(await loadTimeline(req.friendship, req.user.id, req.query)); }
  catch (error) { return sendRouteError(res, error, 'Could not load your conversation'); }
});
router.post('/:id/presence', auth, presenceLimiter, activeParticipant, async (req, res) => {
  try { return res.json(updateDuoPresence(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not update chat presence'); }
});
router.post('/:id/mute', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await toggleDuoMute(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not update alert settings for this Duo'); }
});
router.post('/:id/timeline/read', auth, activeParticipant, async (req, res) => {
  try {
    const ids = req.body.eventIds;
    if (!Array.isArray(ids) || ids.length > 50 || ids.some((value) => !mongoose.isValidObjectId(value))) return res.status(400).json({ msg: 'Choose valid visible updates' });
    const incoming = { _id: { $in: ids }, friendshipId: req.friendship._id, type: 'MESSAGE', userId: { $ne: req.user.id }, 'metadata.notified': true };
    const visible = await ContractEvent.find(incoming).select('_id').lean();
    const visibleIds = visible.map((event) => event._id);
    await ContractEvent.updateMany({ ...incoming, 'metadata.readAt': { $exists: false } }, { $set: { 'metadata.readAt': new Date() } });
    await Notification.updateMany({ toUserId: req.user.id, friendshipId: req.friendship._id, type: 'CONTRACT_MESSAGE', read: false, contractEventId: { $in: visibleIds } }, { $set: { read: true } });
    if (visibleIds.length) {
      const partnerId = String(req.friendship.user1) === String(req.user.id) ? req.friendship.user2 : req.friendship.user1;
      publishToUser(partnerId, 'duo:read', {
        friendshipId: String(req.friendship._id),
        eventIds: visibleIds.map(String)
      });
    }
    return res.json({ success: true });
  } catch (error) { return sendRouteError(res, error, 'Could not acknowledge these updates'); }
});
router.post('/:id/messages', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await sendMessage(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not send this message'); }
});
router.get('/:id/story', auth, activeParticipant, async (req, res) => {
  try { return res.json(await getStory(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not load your shared story'); }
});
router.post('/:id/keepsakes', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await saveKeepsake(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not save this keepsake'); }
});
router.delete('/:id/keepsakes/:keepsakeId', auth, activeParticipant, async (req, res) => {
  try { return res.json(await removeKeepsake(req.friendship, req.user.id, req.params.keepsakeId)); }
  catch (error) { return sendRouteError(res, error, 'Could not remove this keepsake'); }
});
router.post('/:id/capsules', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await createCapsule(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not seal this note'); }
});
router.post('/:id/capsules/:capsuleId/open', auth, activeParticipant, async (req, res) => {
  try { return res.json(await openCapsule(req.friendship, req.user.id, req.params.capsuleId)); }
  catch (error) { return sendRouteError(res, error, 'Could not open this sealed note'); }
});
router.post('/:id/postcards', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await sendPostcard(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not send this postcard'); }
});
router.post('/:id/peace-offering', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await sendPeaceOffering(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not send this Peace Offering'); }
});
router.post('/:id/peace-offering/:eventId/accept', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await acceptPeaceOffering(req.friendship, req.user.id, req.params.eventId)); }
  catch (error) { return sendRouteError(res, error, 'Could not accept this Peace Offering'); }
});
router.post('/:id/messages/:eventId/react', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await toggleMessageReaction(req.friendship, req.user.id, req.params.eventId, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not update reaction'); }
});
router.patch('/:id/messages/:eventId', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await editMessage(req.friendship, req.user.id, req.params.eventId, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not edit this message'); }
});
router.delete('/:id/messages/:eventId', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await deleteContractMessage(req.friendship, req.user.id, req.params.eventId)); }
  catch (error) { return sendRouteError(res, error, 'Could not delete this message'); }
});
router.post('/:id/mood', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await setDuoMood(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not update your mood coaster'); }
});
router.post('/:id/reflection', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await answerWeeklyReflection(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not save your reflection'); }
});
router.post('/:id/reflection/pin', auth, activeParticipant, async (req, res) => {
  try { return res.json(await pinWeeklyReflection(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not pin this reflection'); }
});
router.post('/:id/gifts', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await sendDuoGift(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not send this Duo gift'); }
});
router.post('/:id/coffee', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await leaveCoffee(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not leave a coffee'); }
});
router.post('/:id/pause', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await activateLowBatteryPause(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not pause this Duo right now'); }
});
router.delete('/:id/pause', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await resumeFromLowBatteryPause(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not resume this Duo right now'); }
});
router.post('/:id/breather', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await startBreatherPause(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not start a 72-hour breather right now'); }
});
router.post('/:id/cover-tab', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await coverPartnerTab(req.friendship, req.user.id)); }
  catch (error) { return sendRouteError(res, error, 'Could not cover your friend’s tab right now'); }
});
router.post('/:id/minigame/start', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await startDuoMiniGame(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not start this mini-game'); }
});
router.post('/:id/minigame/submit', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await submitDuoMiniGame(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not play that move'); }
});
router.post('/:id/plans', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await addDuoPlan(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not save this plan'); }
});
router.patch('/:id/plans/:planId/pin', auth, activeParticipant, async (req, res) => {
  try { return res.json(await togglePinDuoPlan(req.friendship, req.user.id, req.params.planId)); }
  catch (error) { return sendRouteError(res, error, 'Could not pin this plan'); }
});
router.delete('/:id/plans/:planId', auth, activeParticipant, async (req, res) => {
  try { return res.json(await removeDuoPlan(req.friendship, req.user.id, req.params.planId)); }
  catch (error) { return sendRouteError(res, error, 'Could not remove this plan'); }
});
router.post('/:id/plans/:planId/complete', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await confirmDuoPlan(req.friendship, req.user.id, req.params.planId)); }
  catch (error) { return sendRouteError(res, error, 'Could not confirm this hangout'); }
});
router.post('/:id/hangout', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await confirmStandaloneHangout(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not confirm you hung out'); }
});
router.post('/:id/special-dates', auth, messageLimiter, activeParticipant, async (req, res) => {
  try { return res.json(await addSpecialDate(req.friendship, req.user.id, req.body)); }
  catch (error) { return sendRouteError(res, error, 'Could not save this special date'); }
});
router.delete('/:id/special-dates/:dateId', auth, activeParticipant, async (req, res) => {
  try { return res.json(await removeSpecialDate(req.friendship, req.user.id, req.params.dateId)); }
  catch (error) { return sendRouteError(res, error, 'Could not remove this special date'); }
});
module.exports = router;
