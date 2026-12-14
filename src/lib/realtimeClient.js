import { API_BASE_URL, api } from './api';

const STREAM_EVENTS = [
  'duo:message',
  'duo:edit',
  'duo:delete',
  'duo:react',
  'duo:read',
  'duo:presence',
  'duo:game',
  'duo:joined',
  'conn:message',
  'conn:update',
  'conn:presence'
];

let activeUserId = null;
let eventSource = null;
let connected = false;
let reconnectTimer = null;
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

const closeSource = () => {
  connected = false;
  if (eventSource) {
    try { eventSource.close(); } catch { /* Best effort close. */ }
    eventSource = null;
  }
};

const scheduleReconnect = () => {
  clearReconnect();
  if (!activeUserId || typeof document === 'undefined' || document.visibilityState === 'hidden') return;
  const delay = Math.min(20000, 1500 * Math.pow(1.8, Math.min(attempt, 5)));
  attempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void openStream();
  }, delay);
};

const openStream = async () => {
  if (!activeUserId || connecting || eventSource) return;
  if (typeof window === 'undefined' || typeof window.EventSource === 'undefined') return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  connecting = true;
  const targetUser = activeUserId;
  try {
    const res = await api.post('/stream/ticket', {});
    if (!res?.ticket || activeUserId !== targetUser) return;
    const url = `${API_BASE_URL}/api/stream?ticket=${encodeURIComponent(res.ticket)}`;
    const es = new window.EventSource(url);
    eventSource = es;

    es.addEventListener('ready', () => {
      if (eventSource !== es) return;
      connected = true;
      attempt = 0;
      emit('stream:ready', {});
    });

    for (const type of STREAM_EVENTS) {
      es.addEventListener(type, (event) => {
        if (eventSource !== es) return;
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

const handleVisibility = () => {
  if (!activeUserId) return;
  if (document.visibilityState === 'visible') {
    if (!eventSource && !connecting) {
      attempt = 0;
      clearReconnect();
      void openStream();
    }
  } else {
    clearReconnect();
    closeSource();
  }
};

const handleOnline = () => {
  if (!activeUserId) return;
  if (!eventSource && !connecting) {
    attempt = 0;
    clearReconnect();
    void openStream();
  }
};

let lifecycleBound = false;
const bindLifecycle = () => {
  if (lifecycleBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  lifecycleBound = true;
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('online', handleOnline);
};

export const startRealtimeStream = (userId) => {
  const uid = String(userId || '').trim();
  if (!uid) return;
  bindLifecycle();
  if (activeUserId === uid && (eventSource || connecting)) return;
  activeUserId = uid;
  attempt = 0;
  clearReconnect();
  closeSource();
  void openStream();
};

export const stopRealtimeStream = () => {
  activeUserId = null;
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
