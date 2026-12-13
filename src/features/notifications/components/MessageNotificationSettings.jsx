import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Check } from 'lucide-react';
import {
  getBrowserNotificationPermission,
  messageAlertsEnabled,
  requestBrowserNotificationPermission,
  setMessageAlertsEnabled
} from '../../../lib/messageNotifications';
import { useLanguage } from '../../../i18n/LanguageContext';

export const MessageNotificationSettings = ({ userId, showToast }) => {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(() => messageAlertsEnabled(userId));
  const [permission, setPermission] = useState(() => getBrowserNotificationPermission());
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    setEnabled(messageAlertsEnabled(userId));
    setPermission(getBrowserNotificationPermission());
    const sync = () => {
      setEnabled(messageAlertsEnabled(userId));
      setPermission(getBrowserNotificationPermission());
    };
    window.addEventListener('hakoware-msg-alerts-pref', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('hakoware-msg-alerts-pref', sync);
      window.removeEventListener('focus', sync);
    };
  }, [userId]);

  const toggleAlerts = () => {
    const next = !enabled;
    setMessageAlertsEnabled(userId, next);
    setEnabled(next);
  };

  const enableBrowserAlerts = async () => {
    if (asking) return;
    setAsking(true);
    try {
      const next = await requestBrowserNotificationPermission();
      setPermission(next);
      if (next === 'granted') {
        setMessageAlertsEnabled(userId, true);
        setEnabled(true);
        showToast?.(t('Browser message alerts enabled.'), 'SUCCESS');
      } else if (next === 'denied') {
        showToast?.(t('Browser alerts were blocked. You can allow them in browser settings.'), 'ERROR');
      }
    } finally {
      setAsking(false);
    }
  };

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
              ? t('Live banners, chime, and unread badge when friends message you.')
              : t('Paused. Unread messages still appear in your Table and Activity.')}
          </small>
        </span>
        <span className={`privacy-switch ${enabled ? 'on' : ''}`} aria-hidden="true"><i /></span>
      </button>

      {enabled && permission === 'default' && (
        <button
          type="button"
          className="game-sound-preview"
          disabled={asking}
          onClick={() => void enableBrowserAlerts()}
        >
          <Bell size={15} strokeWidth={1.8} />
          <span>{asking ? t('Waiting for browser…') : t('Turn on browser alerts')}</span>
        </button>
      )}
      {enabled && permission === 'granted' && (
        <p className="game-sound-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Check size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>{t('Browser alerts are on when Hakoware is in another tab.')}</span>
        </p>
      )}
      {enabled && permission === 'denied' && (
        <p className="game-sound-note">{t('Browser alerts are blocked in your browser settings. In-app banners still work.')}</p>
      )}
      {enabled && permission === 'unsupported' && (
        <p className="game-sound-note">{t('In-app message banners are on. Add Hakoware to your Home Screen for alerts on mobile.')}</p>
      )}
    </>
  );
};
