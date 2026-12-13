import React, { useEffect, useRef } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { parseMessageNotification } from '../../../lib/messageNotifications';
import { useLanguage } from '../../../i18n/LanguageContext';
import './IncomingMessageBanner.css';

export const IncomingMessageBanner = ({ notification, onOpen, onDismiss }) => {
  const { t } = useLanguage();
  const pausedRef = useRef(false);

  useEffect(() => {
    if (!notification) return undefined;
    const timer = setInterval(() => {
      if (!pausedRef.current) onDismiss?.();
    }, 5500);
    return () => clearInterval(timer);
  }, [notification, onDismiss]);

  if (!notification) return null;
  const { sender, preview } = parseMessageNotification(notification, t('New message'));

  return (
    <div
      className="msg-alert-banner"
      role="status"
      aria-live="polite"
      onMouseEnter={() => { pausedRef.current = true; }}
      onMouseLeave={() => { pausedRef.current = false; }}
    >
      <button
        type="button"
        className="msg-alert-open"
        onClick={() => onOpen?.(notification)}
      >
        <span className="msg-alert-icon" aria-hidden="true">
          <MessageCircle size={17} strokeWidth={2} />
        </span>
        <span className="msg-alert-copy">
          <strong>{sender}</strong>
          <span>{preview || t('Sent you a message')}</span>
        </span>
        <span className="msg-alert-cta">{t('Reply')}</span>
      </button>
      <button
        type="button"
        className="msg-alert-close"
        aria-label={t('Dismiss')}
        onClick={onDismiss}
      >
        <X size={15} />
      </button>
    </div>
  );
};
