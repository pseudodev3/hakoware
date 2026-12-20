import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, isAuthInvalidError } from '../lib/api';
import { clearResourceCache, seedResource } from '../lib/resourceCache';
import { getBootstrap, RESOURCE_KEYS, seedBootstrap } from '../services/bootstrapService';
import { unsubscribePushOnLogout } from '../lib/webPushClient';
import { startRealtimeStream, stopRealtimeStream } from '../lib/realtimeClient';
import { clearE2eeSession, initE2eeWithPassword, restoreE2eeSession } from '../services/e2eeService';

const AuthContext = createContext(null);
const withUid = (value) => value ? { ...value, uid: value.id || value._id } : null;

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [bootstrapData, setBootstrapData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [restoreError, setRestoreError] = useState(null);
  const [retryingRestore, setRetryingRestore] = useState(false);
  const purchaseKeys = useRef({});
  const restoringRef = useRef(false);

  useEffect(() => {
    const syncSession = event => {
      if (event.storageArea !== localStorage || (event.key !== 'token' && event.key !== null)) return;
      clearResourceCache(); purchaseKeys.current = {};
      setBootstrapData(null); setUser(null);
      window.location.reload();
    };
    window.addEventListener('storage', syncSession);
    return () => window.removeEventListener('storage', syncSession);
  }, []);

  const restoreSession = useCallback(async ({ isRetry = false } = {}) => {
    if (restoringRef.current) return;
    const token = localStorage.getItem('token');
    if (!token) {
      setRestoreError(null);
      setLoading(false);
      return;
    }

    restoringRef.current = true;
    if (isRetry) setRetryingRestore(true);
    try {
      const payload = await getBootstrap({ force: true });
      const normalized = { ...payload, user: withUid(payload.user) };
      seedBootstrap(normalized);
      setBootstrapData(normalized);
      setUser(normalized.user);
      setRestoreError(null);
    } catch (bootstrapError) {
      if (localStorage.getItem('token') !== token) return;
      console.warn('Bootstrap restore failed, falling back to account restore:', bootstrapError.message);
      try {
        const nextUser = withUid(await api.get('/auth/user'));
        seedResource(RESOURCE_KEYS.user, nextUser);
        setBootstrapData(null);
        setUser(nextUser);
        setRestoreError(null);
      } catch (error) {
        if (localStorage.getItem('token') !== token) return;
        console.error('Failed to restore session:', error);
        if (isAuthInvalidError(error)) {
          const founderToken = localStorage.getItem('hakoware_founder_token');
          if (founderToken) {
            localStorage.setItem('token', founderToken);
            localStorage.removeItem('hakoware_founder_token');
            window.location.assign('/founder');
            return;
          }
          localStorage.removeItem('token');
          setUser(null);
          setRestoreError(null);
        } else {
          // Keep localStorage.token intact during transient offline, timeout, or 502/503 API wake-up.
          setRestoreError(error?.message || 'Could not reach Hakoware right now.');
        }
      }
    } finally {
      restoringRef.current = false;
      setRetryingRestore(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  useEffect(() => {
    if (!restoreError || user) return undefined;
    const onOnline = () => void restoreSession({ isRetry: true });
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [restoreError, user, restoreSession]);

  useEffect(() => {
    const uid = user?.uid || user?.id || user?._id;
    if (uid) {
      startRealtimeStream(uid);
      void restoreE2eeSession(uid);
    } else {
      stopRealtimeStream();
    }
    return () => { if (!uid) stopRealtimeStream(); };
  }, [user?.uid, user?.id, user?._id]);

  const authenticate = async (endpoint, payload) => {
    try {
      const res = await api.post(endpoint, payload);
      clearResourceCache();
      localStorage.setItem('token', res.token);
      const nextUser = withUid(res.user);
      seedResource(RESOURCE_KEYS.user, nextUser);
      setBootstrapData(null);
      setRestoreError(null);
      if (nextUser?.uid && payload?.password) {
        // Start password E2EE unlock before setUser so restoreE2eeSession joins this in-flight task.
        void initE2eeWithPassword(nextUser.uid, payload.password);
      }
      setUser(nextUser);
      return { success: true, user: nextUser };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const signup = (username, email, password) => authenticate('/auth/signup', { username, email, password });
  const login = (identifier, password) => authenticate('/auth/login', { identifier, password });

  const claimUsername = async (username) => {
    try {
      const nextUser = withUid(await api.put('/auth/username', { username }));
      seedResource(RESOURCE_KEYS.user, nextUser);
      setBootstrapData((current) => current ? { ...current, user: nextUser } : current);
      setUser(nextUser);
      return { success: true, user: nextUser };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const logout = () => {
    const uid = user?.uid || user?.id || user?._id;
    stopRealtimeStream();
    void clearE2eeSession(uid);
    unsubscribePushOnLogout(localStorage.getItem('token'));
    localStorage.removeItem('token');
    localStorage.removeItem('hakoware_founder_token');
    clearResourceCache();
    setBootstrapData(null);
    setRestoreError(null);
    setUser(null);
  };

  const refreshUser = async () => {
    try {
      const nextUser = withUid(await api.get('/auth/user'));
      seedResource(RESOURCE_KEYS.user, nextUser);
      setBootstrapData((current) => current ? { ...current, user: nextUser } : current);
      setUser(nextUser);
      return { success: true, user: nextUser };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const refreshBootstrap = async () => {
    try {
      const payload = await getBootstrap({ force: true });
      const normalized = { ...payload, user: withUid(payload.user) };
      seedBootstrap(normalized);
      setBootstrapData(normalized);
      setUser(normalized.user);
      return { success: true, data: normalized, user: normalized.user };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };


  const buyCard = async (card) => {
    const key = `${user?._id || user?.uid}:${card.id}`;
    purchaseKeys.current[key] ||= crypto.randomUUID();
    try {
      const res = await api.post('/aura/buy-card', { cardId: card.id, clientId: purchaseKeys.current[key] });
      delete purchaseKeys.current[key];
      setUser((current) => current ? { ...current, auraBalance: res.balance, inventory: res.inventory } : current);
      return { success: true, card: res.card };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const useCard = async (cardId, targetFriendshipId = null) => {
    try {
      const res = await api.post('/aura/use-card', { cardId, targetFriendshipId });
      setUser((current) => current ? { ...current, auraBalance: res.balance ?? current.auraBalance, inventory: res.inventory } : current);
      return { success: true, effect: res.effect || null };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const retryRestore = useCallback(() => restoreSession({ isRetry: true }), [restoreSession]);

  const value = useMemo(() => ({
    user,
    bootstrapData,
    loading,
    restoreError,
    retryingRestore,
    retryRestore,
    signup,
    login,
    claimUsername,
    logout,
    refreshUser,
    refreshBootstrap,
    buyCard,
    useCard,
    isAuthenticated: Boolean(user)
  }), [user, bootstrapData, loading, restoreError, retryingRestore, retryRestore]);

  return <AuthContext.Provider value={value}>{!loading && children}</AuthContext.Provider>;
};

export default AuthContext;
