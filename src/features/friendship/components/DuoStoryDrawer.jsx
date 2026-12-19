import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Bookmark, Check, Clock3, Heart, Images, KeyRound, Lock, LockOpen, Mail, MessageCircle, Plus, Sparkles, Trash2 } from 'lucide-react';
import { getDuoStory, openDuoCapsule, peekDuoStory, removeDuoKeepsake, saveDuoKeepsake, sealDuoCapsule } from '../../../services/friendshipService';
import { subscribeRealtime } from '../../../lib/realtimeClient';
import { decryptEnvelope, getE2eeSnapshot } from '../../../services/e2eeService';
import { ChatPhoto } from '../../../shared/components/ChatPhoto';
import { formatShortDate, useLanguage } from '../../../i18n/LanguageContext';
import './DuoCare.css';

const UNLOCK_OPTIONS = [
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 30, label: '30 days' }
];
const TWO_KEY_UNLOCK_OPTIONS = [
  { days: 0, label: 'Anytime together' },
  ...UNLOCK_OPTIONS
];

export const DuoStoryDrawer = ({ friendship, partnerName, partnerId, currentUserId, onOpenConversation, onJumpToEvent, onChanged }) => {
  const { lang, t } = useLanguage();
  const [e2eeTick, setE2eeTick] = useState(() => getE2eeSnapshot().status);
  const [photoCaptions, setPhotoCaptions] = useState(() => ({}));
  const formatUnlock = (dateValue) => {
    const diff = new Date(dateValue).getTime() - Date.now();
    if (diff <= 0) return t('Ready to open');
    const days = Math.ceil(diff / 86400000);
    if (days <= 1) {
      const hours = Math.max(1, Math.ceil(diff / 3600000));
      return t('Opens in {hours}h', { hours });
    }
    return t('Opens in {days}d', { days });
  };
  const formatDate = (value) => formatShortDate(value, lang, { month: 'short', day: 'numeric', year: 'numeric' });
  const id = friendship._id || friendship.id;
  const cachedStory = peekDuoStory(id);
  const [data, setData] = useState(() => cachedStory || null);
  const [loading, setLoading] = useState(() => !cachedStory);
  const [error, setError] = useState('');
  const [showCapsuleForm, setShowCapsuleForm] = useState(false);
  const [capsuleTitle, setCapsuleTitle] = useState('');
  const [capsuleText, setCapsuleText] = useState('');
  const [unlockInDays, setUnlockInDays] = useState(7);
  const [twoKeyMode, setTwoKeyMode] = useState(false);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async ({ force = false } = {}) => {
    if (!peekDuoStory(id)) setLoading(true);
    try {
      const result = await getDuoStory(id, { force });
      setData(result);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load your shared shelf.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const unsubscribe = subscribeRealtime(({ type, data: payload }) => {
      if (type === 'stream:ready' && payload?.reconnected) {
        void load({ force: true });
        return;
      }
      if (String(payload?.friendshipId || '') !== String(id)) return;
      if (type === 'duo:message' || type === 'duo:delete' || (type === 'duo:update' && ['story', 'plans'].includes(payload?.kind))) {
        void load({ force: true });
      }
    });
    return unsubscribe;
  }, [id, load]);
  useEffect(() => {
    const sync = (event) => setE2eeTick(event?.detail?.status || getE2eeSnapshot().status);
    window.addEventListener('hakoware-e2ee-change', sync);
    return () => window.removeEventListener('hakoware-e2ee-change', sync);
  }, []);
  useEffect(() => {
    const encryptedPhotos = (data?.photos || []).filter((photo) => photo.e2ee);
    if (!encryptedPhotos.length) return undefined;
    let active = true;
    void (async () => {
      const next = {};
      for (const photo of encryptedPhotos) {
        const senderId = photo.mine ? String(currentUserId || '') : String(partnerId || '');
        if (!senderId) continue;
        const res = await decryptEnvelope({
          userId: currentUserId,
          scopeId: id,
          senderId,
          envelope: photo.e2ee
        });
        if (!active) return;
        if (res.ok) next[photo.id] = res.text;
      }
      if (active && Object.keys(next).length) {
        setPhotoCaptions((prev) => ({ ...prev, ...next }));
      }
    })();
    return () => { active = false; };
  }, [data?.photos, id, currentUserId, partnerId, e2eeTick]);

  const submitCapsule = async (event) => {
    event.preventDefault();
    if (!capsuleTitle.trim() || !capsuleText.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await sealDuoCapsule(id, {
        title: capsuleTitle.trim(),
        text: capsuleText.trim(),
        unlockInDays,
        twoKey: twoKeyMode
      });
      setCapsuleTitle('');
      setCapsuleText('');
      setTwoKeyMode(false);
      setUnlockInDays(7);
      setShowCapsuleForm(false);
      await load({ force: true });
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not seal your note.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenCapsule = async (capsuleId) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await openDuoCapsule(id, capsuleId);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not open this sealed note.');
    } finally {
      setBusy(false);
    }
  };

  const submitNote = async (event) => {
    event.preventDefault();
    if (!noteText.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await saveDuoKeepsake(id, { text: noteText.trim() });
      setNoteText('');
      setShowNoteForm(false);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not save this memory.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveKeepsake = async (keepsakeId) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await removeDuoKeepsake(id, keepsakeId);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message || 'Could not remove this keepsake.');
    } finally {
      setBusy(false);
    }
  };

  const story = data?.story || friendship.story || { daysTogether: 1, seasonsCount: 1, keepsakeCount: 0, photoCount: 0, sealedCapsuleCount: 0, readyCapsuleCount: 0 };
  const keepsakes = data?.keepsakes || [];
  const capsules = data?.capsules || [];
  const photos = data?.photos || [];

  return (
    <div className="duo-story-panel">
      <section className="duo-story-hero" aria-label={t('Keepsake shelf')}>
        <span className="duo-story-kicker">
          <Heart size={13} aria-hidden="true" />
          <span>{t('One of one')}</span>
        </span>
        <h2>{friendship.identity?.name || t('You & {name}', { name: partnerName })}</h2>
        <p>{t('Some people aren’t replaceable. Keep your favorite inside jokes, postcards, and sealed notes in one permanent corner.')}</p>
        <dl className="duo-story-stats">
          <div><dt>{t('Together')}</dt><dd>{t('Day {count}', { count: story.daysTogether })}</dd></div>
          <div><dt>{t('Seasons')}</dt><dd>{t('Season {count}', { count: story.seasonsCount })}</dd></div>
          <div><dt>{t('Photos')}</dt><dd>{story.photoCount ?? photos.length}</dd></div>
          <div><dt>{t('Keepsakes')}</dt><dd>{story.keepsakeCount}</dd></div>
        </dl>
      </section>

      {error && <div className="duo-care-error" role="alert">{error}</div>}
      {loading && !data && <p className="duo-care-loading" role="status">{t('Opening your shared shelf…')}</p>}

      <section className="duo-story-section" aria-label={t('Shared photos')}>
        <div className="duo-story-section-head">
          <div>
            <h3><Images size={16} aria-hidden="true" /> {t('Shared photos')}</h3>
            <p>{t('Every photo shared in this chat gathers here automatically.')}</p>
          </div>
          {photos.length > 0 && <span className="duo-story-count">{photos.length}</span>}
        </div>

        {photos.length === 0 ? (
          <p className="duo-story-empty">{t('No shared photos yet. Any photo you send in chat will show up here.')}</p>
        ) : (
          <div className="duo-photo-grid">
            {photos.map((photo) => {
              const caption = photo.e2ee ? (photoCaptions[photo.id] || '') : (photo.caption || '');
              return (
                <figure key={photo.id} className="duo-photo-tile">
                  <div className="duo-photo-media">
                    <ChatPhoto
                      image={photo}
                      alt={caption || `${photo.senderName} ${t('Photo')}`}
                      e2eeScopeId={id}
                      e2eeSenderId={photo.mine ? String(currentUserId || '') : String(partnerId || '')}
                      currentUserId={String(currentUserId || '')}
                    />
                  </div>
                  <figcaption className="duo-photo-meta">
                    <span className="duo-photo-caption">
                      {caption ? caption : formatDate(photo.createdAt)}
                    </span>
                    {onJumpToEvent && photo.eventId && (
                      <button
                        type="button"
                        className="duo-photo-jump"
                        aria-label={t('Show in chat')}
                        title={t('Show in chat')}
                        onClick={() => onJumpToEvent(photo.eventId)}
                      >
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
      </section>

      <section className="duo-story-section" aria-label={t('Sealed notes')}>
        <div className="duo-story-section-head">
          <div>
            <h3><Lock size={16} aria-hidden="true" /> {t('Sealed notes')}</h3>
            <p>{t('Write a note now that unlocks on a future day.')}</p>
          </div>
          <button type="button" className="duo-care-chip-btn" onClick={() => setShowCapsuleForm((v) => !v)}>
            <Plus size={15} />
            <span>{showCapsuleForm ? t('Close') : t('Seal a note')}</span>
          </button>
        </div>

        {showCapsuleForm && (
          <form className="duo-care-form" onSubmit={submitCapsule}>
            <label>
              <span>{t('Label on the envelope')}</span>
              <input
                type="text"
                maxLength={80}
                placeholder={t('e.g. Open next Sunday, or For a rough week')}
                value={capsuleTitle}
                onChange={(e) => setCapsuleTitle(e.target.value)}
                required
              />
            </label>
            <label>
              <span>{t('Your note inside')}</span>
              <textarea
                rows={3}
                maxLength={800}
                placeholder={t('Write something {name} will love opening later…', { name: partnerName })}
                value={capsuleText}
                onChange={(e) => setCapsuleText(e.target.value)}
                required
              />
            </label>
            <div className="duo-seal-mode-picker" role="radiogroup" aria-label={t('Seal type')}>
              <button
                type="button"
                role="radio"
                aria-checked={!twoKeyMode}
                className={`duo-seal-mode-btn ${!twoKeyMode ? 'is-selected' : ''}`}
                onClick={() => {
                  setTwoKeyMode(false);
                  if (unlockInDays === 0) setUnlockInDays(7);
                }}
              >
                <Lock size={14} aria-hidden="true" />
                <span>
                  <strong>{t('Standard seal')}</strong>
                  <small>{t('Free · Opens on the date')}</small>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={twoKeyMode}
                className={`duo-seal-mode-btn ${twoKeyMode ? 'is-selected' : ''}`}
                onClick={() => {
                  setTwoKeyMode(true);
                  setUnlockInDays(0);
                }}
              >
                <KeyRound size={14} aria-hidden="true" />
                <span>
                  <strong>{t('Two-Key seal · 15 Aura')}</strong>
                  <small>{t('Opens only when both turn their key')}</small>
                </span>
              </button>
            </div>
            <div className="duo-unlock-picker" role="group" aria-label={t('Opens in')}>
              <span>{t('Opens in')}</span>
              <div>
                {(twoKeyMode ? TWO_KEY_UNLOCK_OPTIONS : UNLOCK_OPTIONS).map((option) => (
                  <button
                    type="button"
                    key={option.days}
                    aria-pressed={unlockInDays === option.days}
                    onClick={() => setUnlockInDays(option.days)}
                  >
                    {t(option.label)}
                  </button>
                ))}
              </div>
            </div>
            <button type="submit" className="btn btn-aura" disabled={busy || !capsuleTitle.trim() || !capsuleText.trim()}>
              {twoKeyMode ? <KeyRound size={15} /> : <Lock size={15} />}
              <span>
                {busy
                  ? t('Sealing…')
                  : twoKeyMode
                    ? t('Seal Two-Key Note · 15 Aura')
                    : t('Seal for {days} days', { days: unlockInDays })}
              </span>
            </button>
          </form>
        )}

        {capsules.length === 0 ? (
          <p className="duo-story-empty">{t('No sealed notes yet. Leave a note for {name} to discover next week.', { name: partnerName })}</p>
        ) : (
          <div className="duo-capsule-list">
            {capsules.map((capsule) => (
              <article
                key={capsule.id}
                className={`duo-capsule-card ${capsule.unlocked && !capsule.opened ? 'is-ready' : capsule.opened ? 'is-opened' : 'is-sealed'}`}
              >
                <div className="duo-capsule-head">
                  <span className="duo-capsule-seal" aria-hidden="true">
                    {capsule.opened ? <LockOpen size={16} /> : capsule.twoKey ? <KeyRound size={16} /> : capsule.unlocked ? <Sparkles size={16} /> : <Lock size={16} />}
                  </span>
                  <div className="duo-capsule-meta">
                    <strong>
                      {capsule.title}
                      {capsule.twoKey && <em className="duo-capsule-key-tag">{t('Two-Key')}</em>}
                    </strong>
                    <small>
                      {t('From {name}', { name: capsule.senderName })} · {capsule.opened ? t('Opened {date}', { date: formatDate(capsule.openedAt) }) : formatUnlock(capsule.unlockAt)}
                    </small>
                  </div>
                </div>
                {capsule.twoKey && !capsule.opened && capsule.unlocked && (
                  <div className="duo-capsule-keys-status">
                    <span className={capsule.myKeyTurned ? 'is-turned' : ''}>
                      {capsule.myKeyTurned ? <Check size={12} aria-hidden="true" /> : <KeyRound size={12} aria-hidden="true" />}
                      {t('You')}
                    </span>
                    <span className={capsule.partnerKeyTurned ? 'is-turned' : ''}>
                      {capsule.partnerKeyTurned ? <Check size={12} aria-hidden="true" /> : <Clock3 size={12} aria-hidden="true" />}
                      {partnerName}
                    </span>
                  </div>
                )}
                {capsule.text && (!capsule.twoKey || capsule.opened || capsule.fromMe) ? (
                  <>
                    <p className="duo-capsule-text">{capsule.text}</p>
                    {capsule.twoKey && !capsule.opened && capsule.unlocked && !capsule.myKeyTurned && (
                      <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void handleOpenCapsule(capsule.id)}>
                        <KeyRound size={15} />
                        <span>{capsule.partnerKeyTurned ? t('Turn key & open together') : t('Turn your key')}</span>
                      </button>
                    )}
                    {capsule.twoKey && !capsule.opened && capsule.unlocked && capsule.myKeyTurned && (
                      <p className="duo-capsule-locked"><KeyRound size={13} aria-hidden="true" /> {t('Your key is turned · Waiting for {name}', { name: partnerName })}</p>
                    )}
                  </>
                ) : capsule.unlocked ? (
                  capsule.twoKey && capsule.myKeyTurned ? (
                    <p className="duo-capsule-locked"><KeyRound size={13} aria-hidden="true" /> {t('Your key is turned · Waiting for {name}', { name: partnerName })}</p>
                  ) : (
                    <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void handleOpenCapsule(capsule.id)}>
                      {capsule.twoKey ? <KeyRound size={15} /> : <LockOpen size={15} />}
                      <span>
                        {capsule.twoKey
                          ? (capsule.partnerKeyTurned ? t('Turn key & open together') : t('Turn your key'))
                          : t('Break seal & read')}
                      </span>
                    </button>
                  )
                ) : (
                  <p className="duo-capsule-locked"><Clock3 size={13} aria-hidden="true" /> {t('Sealed until {date}', { date: formatDate(capsule.unlockAt) })}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="duo-story-section" aria-label={t('Keepsake shelf')}>
        <div className="duo-story-section-head">
          <div>
            <h3><Bookmark size={16} aria-hidden="true" /> {t('Keepsake shelf')}</h3>
            <p>{t('Messages, postcards, and moments you both chose to keep.')}</p>
          </div>
          <button type="button" className="duo-care-chip-btn" onClick={() => setShowNoteForm((v) => !v)}>
            <Plus size={15} />
            <span>{showNoteForm ? t('Close') : t('Add memory')}</span>
          </button>
        </div>

        {showNoteForm && (
          <form className="duo-care-form" onSubmit={submitNote}>
            <label>
              <span>{t('Write a memory or inside joke to keep')}</span>
              <textarea
                rows={3}
                maxLength={600}
                placeholder={t('That time we got caught in the rain looking for ramen…')}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="btn btn-aura" disabled={busy || !noteText.trim()}>
              <Bookmark size={15} />
              <span>{busy ? t('Saving…') : t('Pin to keepsake shelf')}</span>
            </button>
          </form>
        )}

        {keepsakes.length === 0 ? (
          <p className="duo-story-empty">{t('Tap the bookmark icon on any message or postcard in your chat to save it here forever.')}</p>
        ) : (
          <div className="duo-keepsake-grid">
            {keepsakes.map((item) => (
              <article key={item.id} className={`duo-keepsake-card kind-${(item.kind || 'message').toLowerCase()}`}>
                <div className="duo-keepsake-top">
                  <span className="duo-keepsake-kind">
                    {item.kind === 'POSTCARD' ? <Mail size={12} aria-hidden="true" /> : <Bookmark size={12} aria-hidden="true" />}
                    <span>{item.authorName}</span>
                  </span>
                  <button
                    type="button"
                    className="duo-keepsake-remove"
                    aria-label={t('Remove keepsake')}
                    disabled={busy}
                    onClick={() => void handleRemoveKeepsake(item.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <p>{item.text}</p>
                <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
              </article>
            ))}
          </div>
        )}
      </section>

      <button type="button" className="friend-contract-return" onClick={onOpenConversation}>
        <MessageCircle size={16} />
        <span>{t('Back to conversation')}</span>
      </button>
    </div>
  );
};
