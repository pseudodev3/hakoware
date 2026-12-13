import React, { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';

const DISMISS_KEY = 'hakoware:pwa-nudge-dismissed:v1';

const isStandalone = () => (
  typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true)
);

const isIosSafari = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS/i.test(ua);
};

export const InstallAppBanner = () => {
  const { t } = useLanguage();
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [iosHint, setIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; }
  });

  useEffect(() => {
    if (dismissed || isStandalone()) return undefined;
    if (isIosSafari()) setIosHint(true);
    const onPrompt = (event) => {
      event.preventDefault();
      setDeferredPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [dismissed]);

  if (dismissed || isStandalone() || (!deferredPrompt && !iosHint)) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
  };

  const install = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch { /* ignore */ }
    setDeferredPrompt(null);
    dismiss();
  };

  return (
    <div className="pwa-install-banner" role="region" aria-label={t('Keep your table one tap away')}>
      <span className="pwa-install-icon" aria-hidden="true"><Smartphone size={17} /></span>
      <div className="pwa-install-copy">
        <strong>{t('Keep your table one tap away')}</strong>
        <small>
          {deferredPrompt
            ? t('Add Hakoware to your home screen so your Duos never get buried in browser tabs.')
            : t('In Safari, tap Share then “Add to Home Screen” to open Hakoware like a native app.')}
        </small>
      </div>
      {deferredPrompt && (
        <button type="button" className="pwa-install-cta" onClick={() => void install()}>
          <Download size={14} aria-hidden="true" />
          <span>{t('Install')}</span>
        </button>
      )}
      <button type="button" className="pwa-install-close" aria-label={t('Close')} onClick={dismiss}>
        <X size={15} />
      </button>
    </div>
  );
};
