import { useMemo } from 'react';

const MAX_PAUSE_MS = 72 * 60 * 60 * 1000;

export const calculateDebt = (perspective, now = new Date()) => {
  if (!perspective) return null;

  const {
    baseDebt = 0,
    lastInteraction,
    limit = 7,
    recoveryRequired = false,
    pausedAt = null,
    pausedUntil = null,
    pauseNote = ''
  } = perspective;

  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const interactionDate = new Date(lastInteraction || 0);
  const lastMs = interactionDate.getTime();
  const pauseStartMs = pausedAt ? new Date(pausedAt).getTime() : 0;
  const pauseEndMs = pausedUntil ? new Date(pausedUntil).getTime() : 0;
  const hasValidPause = Number.isFinite(pauseStartMs) && Number.isFinite(pauseEndMs) && pauseEndMs > pauseStartMs;
  const effectivePauseStart = hasValidPause ? Math.max(lastMs, pauseStartMs) : 0;
  const effectivePauseEnd = hasValidPause ? Math.min(nowMs, pauseEndMs) : 0;
  const frozenMs = hasValidPause && effectivePauseEnd > effectivePauseStart
    ? Math.min(MAX_PAUSE_MS, effectivePauseEnd - effectivePauseStart)
    : 0;
  const isPaused = hasValidPause && nowMs < pauseEndMs;
  const pauseRemainingMs = isPaused ? Math.max(0, pauseEndMs - nowMs) : 0;

  const diffTime = Math.max(0, (nowMs - lastMs) - frozenMs);
  const daysMissed = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  const daysOverLimit = Math.max(0, daysMissed - limit);
  const totalDebt = baseDebt + daysOverLimit;
  const bankruptcyLimit = limit * 2;
  const isBankrupt = totalDebt >= bankruptcyLimit;
  const isInWarningZone = totalDebt >= limit && totalDebt < bankruptcyLimit;
  const isRecovering = Boolean(recoveryRequired) && !isBankrupt;
  const daysUntilBankrupt = Math.max(0, bankruptcyLimit - totalDebt);

  let status = 'STABLE';
  let color = 'var(--aura-green)';
  let glow = 'var(--aura-green-glow)';

  if (isBankrupt) {
    status = 'BANKRUPT';
    color = 'var(--aura-red)';
    glow = 'var(--aura-red-glow)';
  } else if (isPaused) {
    status = 'PAUSED';
    color = 'var(--aura-gold)';
    glow = 'var(--aura-gold-glow)';
  } else if (isRecovering) {
    status = 'RECOVERING';
    color = 'var(--aura-gold)';
    glow = 'var(--aura-gold-glow)';
  } else if (isInWarningZone) {
    status = 'WARNING';
    color = 'var(--aura-gold)';
    glow = 'var(--aura-gold-glow)';
  } else if (totalDebt > 0) {
    status = 'GHOSTING';
    color = 'var(--aura-blue)';
    glow = 'var(--aura-blue-glow)';
  }

  return {
    totalDebt,
    daysMissed,
    daysOverLimit,
    baseDebt,
    limit,
    bankruptcyLimit,
    isBankrupt,
    isInWarningZone,
    isRecovering,
    isPaused,
    pausedUntil: isPaused ? new Date(pauseEndMs) : null,
    pauseRemainingMs,
    pauseNote: isPaused ? String(pauseNote || '') : '',
    daysUntilBankrupt,
    status,
    color,
    glow
  };
};

export const useDebt = (perspective) => useMemo(
  () => calculateDebt(perspective),
  [perspective]
);
