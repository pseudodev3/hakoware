import { API_BASE_URL, api } from './api';

const STREAM_EVENTS = [
  'duo:message',
  'duo:edit',
  'duo:delete',
  'duo:react',
  'duo:read',
  'duo:presence',
  'duo:game',
  'duo:mood',
  'duo:joined',
  'duo:invite',
  'duo:update',
  'table:open-seat',
  'conn:message',
  'conn:update',
  'conn:invite',
  'conn:presence',
  'stranger:update',
  'notification:new'
];

const HEARTBEAT_STALE_MS = 38000;
const WATCHDOG_INTERVAL_MS = 10000;

let activeUserId = null;
let eventSource = null;
let connected = false;
let hasConnectedOnce = false;
let lastBeatAt = 0;
let reconnectTimer = null;
let watchdogTimer = null;
let attempt = 0;
let connecting = false;
const listeners = new Set();

const emit = (type, data) => {
  const payload = { type, data };
  for (const fn of [...listeners]) {
    try { fn(payload); } catch { /* Listener errors stay isolated. */ }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hakoware:realtime', { detail: payload }));
  }
};

const clearReconnect = () => {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
};

const stopWatchdog = () => {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
};

const closeSource = () => {
  const wasConnected = connected;
  connected = false;
  stopWatchdog();
  if (eventSource) {
    try { eventSource.close(); } catch { /* Best effort close. */ }
    eventSource = null;
  }
  if (wasConnected) emit('stream:closed', {});
};

const scheduleReconnect = () => {
  clearReconnect();
  if (!activeUserId || typeof document === 'undefined' || document.visibilityState === 'hidden') return;
  const delay = Math.min(15000, 1000 * Math.pow(1.7, Math.min(attempt, 5)));
  attempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void openStream();
  }, delay);
};

const startWatchdog = () => {
  stopWatchdog();
  watchdogTimer = setInterval(() => {
    if (!activeUserId || !eventSource) {
      stopWatchdog();
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (lastBeatAt > 0 && Date.now() - lastBeatAt > HEARTBEAT_STALE_MS) {
      closeSource();
      attempt = 0;
      void openStream();
    }
  }, WATCHDOG_INTERVAL_MS);
};

const openStream = async () => {
  if (!activeUserId || connecting || eventSource) return;
  if (typeof window === 'undefined' || typeof window.EventSource === 'undefined') return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  connecting = true;
  const targetUser = activeUserId;
  try {
    const res = await api.post('/stream/ticket', {});
    if (!res?.ticket || activeUserId !== targetUser || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    const url = `${API_BASE_URL}/api/stream?ticket=${encodeURIComponent(res.ticket)}`;
    const es = new window.EventSource(url);
    eventSource = es;
    lastBeatAt = Date.now();
    startWatchdog();

    es.addEventListener('ready', () => {
      if (eventSource !== es) return;
      const reconnected = hasConnectedOnce;
      hasConnectedOnce = true;
      connected = true;
      attempt = 0;
      lastBeatAt = Date.now();
      emit('stream:ready', { reconnected });
    });

    es.addEventListener('ping', () => {
      if (eventSource !== es) return;
      lastBeatAt = Date.now();
    });

    for (const type of STREAM_EVENTS) {
      es.addEventListener(type, (event) => {
        if (eventSource !== es) return;
        lastBeatAt = Date.now();
        let parsed = {};
        try { parsed = event?.data ? JSON.parse(event.data) : {}; } catch { parsed = {}; }
        emit(type, parsed);
      });
    }

    es.onerror = () => {
      if (eventSource !== es) return;
      closeSource();
      scheduleReconnect();
    };
  } catch {
    closeSource();
    scheduleReconnect();
  } finally {
    connecting = false;
  }
};

const ensureConnected = () => {
  if (!activeUserId) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (!eventSource && !connecting) {
    attempt = 0;
    clearReconnect();
    void openStream();
  } else if (eventSource && lastBeatAt > 0 && Date.now() - lastBeatAt > HEARTBEAT_STALE_MS) {
    closeSource();
    attempt = 0;
    clearReconnect();
    void openStream();
  }
};

const handleVisibility = () => {
  if (!activeUserId) return;
  if (document.visibilityState === 'visible') {
    ensureConnected();
  } else {
    clearReconnect();
    closeSource();
  }
};

let lifecycleBound = false;
const bindLifecycle = () => {
  if (lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  lifecycleBound = true;
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('online', ensureConnected);
  window.addEventListener('focus', ensureConnected);
};

export const startRealtimeStream = (userId) => {
  const uid = String(userId || '').trim();
  if (!uid) return;
  bindLifecycle();
  if (activeUserId === uid && (eventSource || connecting)) return;
  activeUserId = uid;
  hasConnectedOnce = false;
  attempt = 0;
  clearReconnect();
  closeSource();
  void openStream();
};

export const stopRealtimeStream = () => {
  activeUserId = null;
  hasConnectedOnce = false;
  lastBeatAt = 0;
  attempt = 0;
  clearReconnect();
  closeSource();
};

export const isRealtimeConnected = () => connected;

export const subscribeRealtime = (handler) => {
  if (typeof handler !== 'function') return () => {};
  listeners.add(handler);
  return () => listeners.delete(handler);
};
