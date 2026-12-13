export const formatPresenceStatus = (presence, t) => {
  if (!presence) return null;
  if (presence.typing) {
    return { state: 'typing', label: t('Typing…') };
  }
  if (presence.online) {
    return { state: 'online', label: t('Active now') };
  }
  if (!presence.lastActiveAt) return null;
  const elapsedMs = Date.now() - new Date(presence.lastActiveAt).getTime();
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  const mins = Math.floor(elapsedMs / 60000);
  if (mins < 1) return { state: 'online', label: t('Active now') };
  if (mins < 60) return { state: 'recent', label: t('Active {mins}m ago', { mins }) };
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return { state: 'recent', label: t('Active {hrs}h ago', { hrs }) };
  return null;
};
