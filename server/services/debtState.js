const DAY = 24 * 60 * 60 * 1000;
const MAX_PAUSE_MS = 48 * 60 * 60 * 1000;

const calculateDebtState = (perspective, now = new Date()) => {
  const limit = Math.max(1, Number(perspective?.limit) || 7);
  const baseDebt = Math.max(0, Number(perspective?.baseDebt) || 0);
  const lastInteraction = new Date(perspective?.lastInteraction || 0);
  const nowMs = now.getTime();
  const lastMs = lastInteraction.getTime();
  const pauseStartMs = perspective?.pausedAt ? new Date(perspective.pausedAt).getTime() : 0;
  const pauseEndMs = perspective?.pausedUntil ? new Date(perspective.pausedUntil).getTime() : 0;
  const hasValidPause = Number.isFinite(pauseStartMs) && Number.isFinite(pauseEndMs) && pauseEndMs > pauseStartMs;
  const effectivePauseStart = hasValidPause ? Math.max(lastMs, pauseStartMs) : 0;
  const effectivePauseEnd = hasValidPause ? Math.min(nowMs, pauseEndMs) : 0;
  const frozenMs = hasValidPause && effectivePauseEnd > effectivePauseStart
    ? Math.min(MAX_PAUSE_MS, effectivePauseEnd - effectivePauseStart)
    : 0;
  const isPaused = hasValidPause && nowMs < pauseEndMs;
  const pauseRemainingMs = isPaused ? Math.max(0, pauseEndMs - nowMs) : 0;

  const elapsed = Math.max(0, (nowMs - lastMs) - frozenMs);
  const daysMissed = Math.floor(elapsed / DAY);
  const daysOverLimit = Math.max(0, daysMissed - limit);
  const totalDebt = baseDebt + daysOverLimit;
  const bankruptcyLimit = limit * 2;
  const isBankrupt = totalDebt >= bankruptcyLimit;
  const isInWarningZone = totalDebt >= limit && totalDebt < bankruptcyLimit;

  return {
    limit,
    baseDebt,
    daysMissed,
    daysOverLimit,
    totalDebt,
    bankruptcyLimit,
    isBankrupt,
    isInWarningZone,
    isPaused,
    pausedUntil: isPaused ? new Date(pauseEndMs) : null,
    pauseRemainingMs,
    pauseNote: isPaused ? String(perspective?.pauseNote || '') : '',
    daysUntilBankrupt: Math.max(0, bankruptcyLimit - totalDebt)
  };
};

const syncDebtState = (perspective, now = new Date()) => {
  const state = calculateDebtState(perspective, now);
  perspective.calculatedDebt = state.totalDebt;
  perspective.calculatedAt = now;
  perspective.daysMissed = state.daysMissed;
  perspective.isBankrupt = state.isBankrupt;
  perspective.isInWarningZone = state.isInWarningZone;
  perspective.daysUntilBankrupt = state.daysUntilBankrupt;

  if (state.isBankrupt) {
    perspective.wasBankrupt = true;
    if (!perspective.bankruptAt) perspective.bankruptAt = now;
  }

  return state;
};

module.exports = {
  DAY,
  calculateDebtState,
  syncDebtState
};
