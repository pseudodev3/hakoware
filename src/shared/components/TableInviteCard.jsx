import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Link2, Mail, QrCode, RefreshCw, Share2 } from 'lucide-react';
import { encode } from 'uqr';
import { api } from '../../lib/api';
import { fetchResource, peekResource, seedResource } from '../../lib/resourceCache';
import { shareHakoware } from '../../lib/share';
import { useLanguage } from '../../i18n/LanguageContext';
import './TableInviteCard.css';

const INVITE_LINK_CACHE_KEY = 'user-invite-link';

const QrMatrixSvg = ({ value, size = 168 }) => {
  const qr = useMemo(() => {
    try {
      return encode(value, { ecc: 'M', border: 2 });
    } catch {
      return null;
    }
  }, [value]);

  if (!qr?.data?.length) return null;
  const cells = qr.data.length;
  return (
    <svg
      className="table-invite-qr-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${cells} ${cells}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={value}
    >
      <rect width={cells} height={cells} fill="#FAF8F4" />
      {qr.data.map((row, y) => row.map((on, x) => (
        on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#141210" /> : null
      )))}
    </svg>
  );
};

const INVITE_NOTE_STARTERS = [
  'How are you actually doing this week?',
  'Saved you a seat so we stop losing track of time.',
  'Come catch up here whenever you have five quiet minutes.'
];

export const TableInviteCard = ({ username, displayName, showToast, compact = false }) => {
  const { t } = useLanguage();
  const cached = peekResource(INVITE_LINK_CACHE_KEY);
  const [token, setToken] = useState(cached?.token || '');
  const [savedNote, setSavedNote] = useState(cached?.note || '');
  const [noteDraft, setNoteDraft] = useState(cached?.note || '');
  const [noteOpen, setNoteOpen] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [loading, setLoading] = useState(!cached?.token);
  const [loadFailed, setLoadFailed] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const loadToken = async (force = false) => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await fetchResource(
        INVITE_LINK_CACHE_KEY,
        () => api.get('/users/invite-link'),
        { ttl: 10 * 60 * 1000, force }
      );
      setToken(res?.token || '');
      const nextNote = res?.note || '';
      setSavedNote(nextNote);
      setNoteDraft(nextNote);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!username) return;
    const current = peekResource(INVITE_LINK_CACHE_KEY);
    if (current?.token) {
      setToken(current.token);
      setSavedNote(current.note || '');
      setNoteDraft(current.note || '');
      setLoading(false);
      return;
    }
    void loadToken(false);
  }, [username]);

  if (!username) return null;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://hakoware.xyz';
  const inviteUrl = token ? `${origin}/?invite=${encodeURIComponent(token)}` : '';
  const shortUrl = token ? `${origin.replace(/^https?:\/\//, '')}/?invite=${token}` : '';

  const copyLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      showToast?.(t('Table invite link copied.'), 'SUCCESS');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast?.(t('Could not copy the invite link'), 'ERROR');
    }
  };

  const shareLink = async () => {
    if (!inviteUrl) return;
    const result = await shareHakoware({
      source: 'INVITE',
      title: t('Join my Hakoware table'),
      text: savedNote
        ? t('{name} sealed a note and saved a seat for you on Hakoware.', { name: displayName || t('A friend') })
        : t('{name} saved a seat for you at their Hakoware table.', { name: displayName || t('A friend') }),
      url: inviteUrl
    });
    if (result.cancelled) return;
    if (result.success && result.method === 'CLIPBOARD') {
      setCopied(true);
      showToast?.(t('Table invite link copied.'), 'SUCCESS');
      setTimeout(() => setCopied(false), 1800);
    } else if (!result.success) {
      showToast?.(result.error || t('Could not share the invite'), 'ERROR');
    }
  };

  const saveInviteNote = async (event) => {
    event?.preventDefault();
    if (savingNote) return;
    setSavingNote(true);
    try {
      const res = await api.patch('/users/invite-link/note', { note: noteDraft.trim() });
      const nextNote = res?.note || '';
      setSavedNote(nextNote);
      setNoteDraft(nextNote);
      seedResource(INVITE_LINK_CACHE_KEY, { token, note: nextNote });
      setNoteOpen(false);
      showToast?.(nextNote ? t('Sealed invite note saved.') : t('Invite note cleared.'), 'SUCCESS');
    } catch (error) {
      showToast?.(error.message || t('Could not save your invite note.'), 'ERROR');
    } finally {
      setSavingNote(false);
    }
  };

  const resetLink = async () => {
    if (rotating || loading) return;
    setRotating(true);
    try {
      const res = await api.post('/users/invite-link/rotate', {});
      if (res?.token) {
        seedResource(INVITE_LINK_CACHE_KEY, res);
        setToken(res.token);
        setCopied(false);
        showToast?.(t('Invite link reset. Older links no longer work.'), 'SUCCESS');
      }
    } catch (error) {
      showToast?.(error.message || t('Could not reset your invite link'), 'ERROR');
    } finally {
      setRotating(false);
    }
  };

  const ready = Boolean(inviteUrl) && !loading;

  return (
    <div className={`table-invite-card ${compact ? 'is-compact' : ''}`}>
      <div className="table-invite-head">
        <div className="table-invite-kicker-row">
          <span className="table-invite-kicker">
            <Link2 size={14} aria-hidden="true" />
            <span>{t('Your personal table link')}</span>
          </span>
          {ready && (
            <button
              type="button"
              className="table-invite-reset"
              disabled={rotating}
              onClick={() => void resetLink()}
            >
              <RefreshCw size={12} className={rotating ? 'is-spinning' : ''} aria-hidden="true" />
              <span>{rotating ? t('Resetting…') : t('Reset link')}</span>
            </button>
          )}
        </div>
        <p>{t('Send this link or QR code. When your friend joins, they land right inside a Duo chat with you.')}</p>
      </div>

      <div className="table-invite-bar">
        {loadFailed ? (
          <button type="button" className="table-invite-url" onClick={() => void loadToken(true)}>
            <span>{t('Could not load your invite link')}</span>
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className="table-invite-url"
            disabled={!ready}
            onClick={() => void copyLink()}
            title={inviteUrl || undefined}
          >
            <span>{ready ? shortUrl : t('Loading invite link…')}</span>
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          </button>
        )}
        <button type="button" className="table-invite-action is-primary" disabled={!ready} onClick={() => void shareLink()}>
          <Share2 size={14} aria-hidden="true" />
          <span>{t('Share')}</span>
        </button>
        <button
          type="button"
          className={`table-invite-action ${showQr ? 'is-active' : ''}`}
          disabled={!ready}
          aria-pressed={showQr}
          aria-label={t('Toggle QR code')}
          onClick={() => setShowQr((v) => !v)}
        >
          <QrCode size={15} aria-hidden="true" />
          <span>{t('QR')}</span>
        </button>
      </div>

      {ready && (
        <div className="table-invite-note-row">
          {!noteOpen ? (
            <button
              type="button"
              className="table-invite-note-trigger"
              onClick={() => { setNoteDraft(savedNote); setNoteOpen(true); }}
            >
              <Mail size={13} aria-hidden="true" />
              <span>
                {savedNote
                  ? t('Sealed note: “{note}”', { note: savedNote.length > 54 ? `${savedNote.slice(0, 54)}…` : savedNote })
                  : t('Attach a sealed note they can open before signing up')}
              </span>
              <em>{savedNote ? t('Edit') : t('Write')}</em>
            </button>
          ) : (
            <div className="table-invite-note-editor">
              <label className="table-invite-note-label" htmlFor="table-invite-note-input">
                {t('Sealed note for your link')}
              </label>
              <textarea
                id="table-invite-note-input"
                rows={2}
                maxLength={240}
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
                placeholder={t('Write a short note your friend opens before making an account…')}
              />
              <div className="table-invite-note-starters">
                {INVITE_NOTE_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    className="table-invite-note-starter"
                    onClick={() => setNoteDraft(t(starter))}
                  >
                    {t(starter)}
                  </button>
                ))}
              </div>
              <div className="table-invite-note-actions">
                <button type="button" className="table-invite-note-cancel" onClick={() => setNoteOpen(false)}>
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  className="table-invite-note-save"
                  disabled={savingNote}
                  onClick={() => void saveInviteNote()}
                >
                  {savingNote ? t('Saving…') : t('Save note')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showQr && ready && (
        <div className="table-invite-qr-panel">
          <div className="table-invite-qr-frame">
            <QrMatrixSvg value={inviteUrl} size={172} />
          </div>
          <small>{t('Have your friend scan this camera-to-screen to sit down at your table.')}</small>
        </div>
      )}
    </div>
  );
};
