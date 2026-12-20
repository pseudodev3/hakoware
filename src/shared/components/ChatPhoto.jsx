import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, LoaderCircle, Lock, RotateCw, X } from 'lucide-react';
import { fetchChatPhotoUrl, saveChatPhoto } from '../../lib/chatPhoto';
import { useLanguage } from '../../i18n/LanguageContext';
import './ChatPhoto.css';

export const ChatPhoto = ({
  image,
  alt = 'Shared photo',
  onLoaded,
  e2eeScopeId = null,
  e2eeSenderId = null,
  currentUserId = null,
  onUnlockRequest = null
}) => {
  const { t } = useLanguage();
  const src = image?.previewUrl || image?.imageUrl || '';
  const mediaEnvelope = image?.encrypted ? (image?.imageE2ee || image?.e2ee || null) : null;
  const [url, setUrl] = useState(() => (src.startsWith('blob:') ? src : null));
  const [error, setError] = useState(false);
  const [locked, setLocked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [e2eeTick, setE2eeTick] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [saveState, setSaveState] = useState('idle');
  const saveTimerRef = useRef(null);

  useEffect(() => () => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
  }, []);

  useEffect(() => {
    if (!mediaEnvelope) return undefined;
    const onChange = () => setE2eeTick((v) => v + 1);
    window.addEventListener('hakoware-e2ee-change', onChange);
    return () => window.removeEventListener('hakoware-e2ee-change', onChange);
  }, [mediaEnvelope]);

  useEffect(() => {
    if (!src) return undefined;
    if (src.startsWith('blob:')) {
      setUrl(src);
      setError(false);
      setLocked(false);
      return undefined;
    }
    let alive = true;
    setError(false);
    setLocked(false);
    const e2eeContext = mediaEnvelope
      ? {
          encrypted: true,
          envelope: mediaEnvelope,
          scopeId: e2eeScopeId,
          senderId: e2eeSenderId,
          userId: currentUserId
        }
      : null;
    void fetchChatPhotoUrl(src, e2eeContext)
      .then((resolved) => {
        if (!alive) return;
        setUrl(resolved);
        setLocked(false);
        onLoaded?.();
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.code === 'E2EE_LOCKED') {
          setUrl(null);
          setLocked(true);
        } else {
          setError(true);
        }
      });
    return () => { alive = false; };
  }, [src, attempt, onLoaded, mediaEnvelope, e2eeScopeId, e2eeSenderId, currentUserId, e2eeTick]);

  useEffect(() => {
    if (!lightboxOpen) {
      setSaveState('idle');
      return undefined;
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  const handleSave = async (event) => {
    event.stopPropagation();
    if (!url || saveState === 'saving') return;
    setSaveState('saving');
    try {
      const result = await saveChatPhoto(url);
      if (result?.cancelled) {
        setSaveState('idle');
        return;
      }
      setSaveState('saved');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => setSaveState('idle'), 1800);
    } catch {
      setSaveState('error');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => setSaveState('idle'), 2200);
    }
  };

  const ratioStyle = image?.width && image?.height
    ? { aspectRatio: `${image.width} / ${image.height}` }
    : undefined;

  return (
    <>
      <div className={`chat-photo-frame ${!url ? 'is-loading' : ''}`} style={!url ? ratioStyle : undefined}>
        {url ? (
          <button
            type="button"
            className="chat-photo-trigger"
            aria-label={t('View photo')}
            onClick={(event) => {
              event.stopPropagation();
              setLightboxOpen(true);
            }}
          >
            <img
              src={url}
              alt={alt}
              loading="lazy"
              decoding="async"
              style={ratioStyle}
              onLoad={() => onLoaded?.()}
              onError={() => { setUrl(null); setError(true); }}
            />
          </button>
        ) : locked ? (
          <button
            type="button"
            className="chat-photo-retry"
            onClick={(event) => {
              event.stopPropagation();
              onUnlockRequest?.();
            }}
          >
            <Lock size={14} aria-hidden="true" />
            <span>{t('Encrypted photo')}</span>
          </button>
        ) : error ? (
          <button
            type="button"
            className="chat-photo-retry"
            onClick={(event) => {
              event.stopPropagation();
              setAttempt((value) => value + 1);
            }}
          >
            <RotateCw size={14} aria-hidden="true" />
            <span>{t('Retry photo')}</span>
          </button>
        ) : (
          <span className="chat-photo-loading" role="status" aria-label={t('Opening photo…')}>
            <LoaderCircle size={18} className="chat-photo-spinner" aria-hidden="true" />
          </span>
        )}
      </div>

      {lightboxOpen && url && typeof document !== 'undefined' && createPortal(
        <div
          className="chat-photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          onClick={() => setLightboxOpen(false)}
        >
          <div className="chat-photo-lightbox-bar" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className={`chat-photo-lightbox-save ${saveState === 'saved' ? 'is-saved' : ''}`}
              aria-label={t('Save photo')}
              disabled={saveState === 'saving'}
              onClick={(event) => void handleSave(event)}
            >
              {saveState === 'saving' ? (
                <LoaderCircle size={16} className="chat-photo-spinner" aria-hidden="true" />
              ) : saveState === 'saved' ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              <span>
                {saveState === 'saving'
                  ? t('Saving…')
                  : saveState === 'saved'
                    ? t('Photo saved')
                    : saveState === 'error'
                      ? t('Could not save photo')
                      : t('Save photo')}
              </span>
            </button>
            <button
              type="button"
              className="chat-photo-lightbox-close"
              aria-label={t('Close')}
              onClick={() => setLightboxOpen(false)}
            >
              <X size={20} />
            </button>
          </div>
          <img
            src={url}
            alt={alt}
            onClick={(event) => event.stopPropagation()}
          />
        </div>,
        document.body
      )}
    </>
  );
};
