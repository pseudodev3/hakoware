import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Check, Send } from 'lucide-react';
import {
  getBrowserNotificationPermission,
  messageAlertsEnabled,
  setMessageAlertsEnabled
} from '../../../lib/messageNotifications';
import {
  getDevicePushState,
  isPushSupported,
  sendTestPushNotification,
  subscribeDeviceForPush,
  syncExistingPushSubscription,
  unsubscribeDeviceFromPush
} from '../../../lib/webPushClient';
import { useLanguage } from '../../../i18n/LanguageContext';

export const MessageNotificationSettings = ({ userId, showToast }) => {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(() => messageAlertsEnabled(userId));
  const [pushState, setPushState] = useState(() => ({
    supported: isPushSupported(),
    permission: getBrowserNotificationPermission(),
    subscribed: false
  }));
  const [asking, setAsking] = useState(false);
  const [testing, setTesting] = useState(false);

  const refreshPushState = useCallback(async () => {
    const next = await getDevicePushState();
    setPushState({
      supported: next.supported,
      permission: next.permission,
      subscribed: next.subscribed
    });
  }, []);

  useEffect(() => {
    setEnabled(messageAlertsEnabled(userId));
    void refreshPushState();
    const sync = () => {
      setEnabled(messageAlertsEnabled(userId));
      void refreshPushState();
    };
    window.addEventListener('hakoware-msg-alerts-pref', sync);
    window.addEventListener('hakoware-push-state', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('hakoware-msg-alerts-pref', sync);
      window.removeEventListener('hakoware-push-state', sync);
      window.removeEventListener('focus', sync);
    };
  }, [userId, refreshPushState]);

  const toggleAlerts = () => {
    const next = !enabled;
    setMessageAlertsEnabled(userId, next);
    setEnabled(next);
    if (!next) {
      void unsubscribeDeviceFromPush();
    } else if (getBrowserNotificationPermission() === 'granted' && isPushSupported()) {
      void syncExistingPushSubscription(userId);
    }
  };

  const enablePushAlerts = async () => {
    if (asking) return;
    setAsking(true);
    try {
      const result = await subscribeDeviceForPush(userId);
      await refreshPushState();
      if (result.ok) {
        setEnabled(true);
        showToast?.(
          result.subscribed
            ? t('Lock-screen notifications enabled on this device.')
            : t('Browser message alerts enabled.'),
          'SUCCESS'
        );
      } else if (result.reason === 'denied') {
        showToast?.(t('Notifications were blocked. Allow them in your device or browser settings.'), 'ERROR');
      }
    } catch (error) {
      await refreshPushState();
      showToast?.(error?.message || t('Could not enable push notifications right now.'), 'ERROR');
    } finally {
      setAsking(false);
    }
  };

  const handleSendTest = async () => {
    if (testing) return;
    setTesting(true);
    try {
      await sendTestPushNotification();
      showToast?.(t('Test notification sent. Check your notification tray.'), 'SUCCESS');
    } catch (error) {
      await refreshPushState();
      showToast?.(error?.message || t('Could not send a test notification right now.'), 'ERROR');
    } finally {
      setTesting(false);
    }
  };

  const needsEnableButton = enabled && (
    pushState.permission === 'default'
    || (pushState.permission === 'granted' && pushState.supported && !pushState.subscribed)
  );

  return (
    <>
      <button
        type="button"
        className="privacy-row"
        role="switch"
        aria-checked={enabled}
        onClick={toggleAlerts}
      >
        <span className="privacy-icon" aria-hidden="true">
          {enabled ? <Bell size={18} strokeWidth={1.7} /> : <BellOff size={18} strokeWidth={1.7} />}
        </span>
        <span className="privacy-copy">
          <strong>{t('Message notifications')}</strong>
          <small>
            {enabled
              ? t('Lock-screen alerts, live banners, chime, and unread badge when friends message you.')
              : t('Paused. Unread messages still appear in your Table and Activity.')}
          </small>
        </span>
        <span className={`privacy-switch ${enabled ? 'on' : ''}`} aria-hidden="true"><i /></span>
      </button>

      {needsEnableButton && (
        <button
          type="button"
          className="game-sound-preview"
          disabled={asking}
          onClick={() => void enablePushAlerts()}
        >
          <Bell size={15} strokeWidth={1.8} />
          <span>{asking ? t('Setting up alerts…') : t('Enable lock-screen & browser alerts')}</span>
        </button>
      )}
      {enabled && pushState.permission === 'granted' && pushState.subscribed && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <p className="game-sound-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, margin: 0 }}>
            <Check size={14} strokeWidth={2.2} aria-hidden="true" />
            <span>{t('Lock-screen push alerts are active on this device.')}</span>
          </p>
          <button
            type="button"
            className="game-sound-preview"
            disabled={testing}
            onClick={() => void handleSendTest()}
          >
            <Send size={14} strokeWidth={1.8} />
            <span>{testing ? t('Sending test…') : t('Send test notification')}</span>
          </button>
        </div>
      )}
      {enabled && pushState.permission === 'granted' && !pushState.supported && (
        <p className="game-sound-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Check size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>{t('Browser alerts are on when Hakoware is in another tab.')}</span>
        </p>
      )}
      {enabled && pushState.permission === 'denied' && (
        <p className="game-sound-note">{t('Notifications are blocked in your device or browser settings. In-app banners still work.')}</p>
      )}
      {enabled && pushState.permission === 'unsupported' && (
        <p className="game-sound-note">{t('In-app message banners are on. Open Hakoware from your Home Screen icon to enable mobile lock-screen alerts.')}</p>
      )}
    </>
  );
};
