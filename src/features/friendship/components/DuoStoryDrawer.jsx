import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, Clock3, Heart, Lock, LockOpen, Mail, MessageCircle, Plus, Sparkles, Trash2 } from 'lucide-react';
import { getDuoStory, openDuoCapsule, removeDuoKeepsake, saveDuoKeepsake, sealDuoCapsule } from '../../../services/friendshipService';
import './DuoCare.css';

const UNLOCK_OPTIONS = [
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
  { days: 30, label: '30 days' }
];

const formatUnlock = (dateValue) => {
  const diff = new Date(dateValue).getTime() - Date.now();
  if (diff <= 0) return 'Ready to open';
  const days = Math.ceil(diff / 86400000);
  if (days <= 1) {
    const hours = Math.max(1, Math.ceil(diff / 3600000));
    return `Opens in ${hours}h`;
  }
  return `Opens in ${days}d`;
};

const formatDate = (value) => (
  new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
);

export const DuoStoryDrawer = ({ friendship, partnerName, onOpenConversation, onChanged }) => {
  const id = friendship._id || friendship.id;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCapsuleForm, setShowCapsuleForm] = useState(false);
  const [capsuleTitle, setCapsuleTitle] = useState('');
  const [capsuleText, setCapsuleText] = useState('');
  const [unlockInDays, setUnlockInDays] = useState(7);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getDuoStory(id);
      setData(result);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load your shared shelf.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  const submitCapsule = async (event) => {
    event.preventDefault();
    if (!capsuleTitle.trim() || !capsuleText.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await sealDuoCapsule(id, { title: capsuleTitle.trim(), text: capsuleText.trim(), unlockInDays });
      setCapsuleTitle('');
      setCapsuleText('');
      setShowCapsuleForm(false);
      await load();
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

  const story = data?.story || friendship.story || { daysTogether: 1, seasonsCount: 1, keepsakeCount: 0, sealedCapsuleCount: 0, readyCapsuleCount: 0 };
  const keepsakes = data?.keepsakes || [];
  const capsules = data?.capsules || [];

  return (
    <div className="duo-story-panel">
      <section className="duo-story-hero" aria-label="Your Duo story">
        <span className="duo-story-kicker">
          <Heart size={13} aria-hidden="true" />
          <span>One of one</span>
        </span>
        <h2>{friendship.identity?.name || `You & ${partnerName}`}</h2>
        <p>Some people aren’t replaceable. Keep your favorite inside jokes, postcards, and sealed notes in one permanent corner.</p>
        <dl className="duo-story-stats">
          <div><dt>Together</dt><dd>Day {story.daysTogether}</dd></div>
          <div><dt>Seasons</dt><dd>Season {story.seasonsCount}</dd></div>
          <div><dt>Keepsakes</dt><dd>{story.keepsakeCount}</dd></div>
          <div><dt>Duo Lv.</dt><dd>{friendship.duoLevel || 1}</dd></div>
        </dl>
      </section>

      {error && <div className="duo-care-error" role="alert">{error}</div>}
      {loading && !data && <p className="duo-care-loading" role="status">Opening your shared shelf…</p>}

      <section className="duo-story-section" aria-label="Sealed notes">
        <div className="duo-story-section-head">
          <div>
            <h3><Lock size={16} aria-hidden="true" /> Sealed notes</h3>
            <p>Write a note now that unlocks on a future day.</p>
          </div>
          <button type="button" className="duo-care-chip-btn" onClick={() => setShowCapsuleForm((v) => !v)}>
            <Plus size={15} />
            <span>{showCapsuleForm ? 'Close' : 'Seal a note'}</span>
          </button>
        </div>

        {showCapsuleForm && (
          <form className="duo-care-form" onSubmit={submitCapsule}>
            <label>
              <span>Label on the envelope</span>
              <input
                type="text"
                maxLength={80}
                placeholder="e.g. Open next Sunday, or For a rough week"
                value={capsuleTitle}
                onChange={(e) => setCapsuleTitle(e.target.value)}
                required
              />
            </label>
            <label>
              <span>Your note inside</span>
              <textarea
                rows={3}
                maxLength={800}
                placeholder={`Write something ${partnerName} will love opening later…`}
                value={capsuleText}
                onChange={(e) => setCapsuleText(e.target.value)}
                required
              />
            </label>
            <div className="duo-unlock-picker" role="group" aria-label="When it opens">
              <span>Opens in</span>
              <div>
                {UNLOCK_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option.days}
                    aria-pressed={unlockInDays === option.days}
                    onClick={() => setUnlockInDays(option.days)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <button type="submit" className="btn btn-aura" disabled={busy || !capsuleTitle.trim() || !capsuleText.trim()}>
              <Lock size={15} />
              <span>{busy ? 'Sealing…' : `Seal for ${unlockInDays} days`}</span>
            </button>
          </form>
        )}

        {capsules.length === 0 ? (
          <p className="duo-story-empty">No sealed notes yet. Leave a note for {partnerName} to discover next week.</p>
        ) : (
          <div className="duo-capsule-list">
            {capsules.map((capsule) => (
              <article
                key={capsule.id}
                className={`duo-capsule-card ${capsule.unlocked && !capsule.opened ? 'is-ready' : capsule.opened ? 'is-opened' : 'is-sealed'}`}
              >
                <div className="duo-capsule-head">
                  <span className="duo-capsule-seal" aria-hidden="true">
                    {capsule.opened ? <LockOpen size={16} /> : capsule.unlocked ? <Sparkles size={16} /> : <Lock size={16} />}
                  </span>
                  <div className="duo-capsule-meta">
                    <strong>{capsule.title}</strong>
                    <small>
                      From {capsule.senderName} — {capsule.opened ? `Opened ${formatDate(capsule.openedAt)}` : formatUnlock(capsule.unlockAt)}
                    </small>
                  </div>
                </div>
                {capsule.text ? (
                  <p className="duo-capsule-text">{capsule.text}</p>
                ) : capsule.unlocked ? (
                  <button type="button" className="btn btn-aura btn-sm" disabled={busy} onClick={() => void handleOpenCapsule(capsule.id)}>
                    <LockOpen size={15} />
                    <span>Break seal &amp; read</span>
                  </button>
                ) : (
                  <p className="duo-capsule-locked"><Clock3 size={13} aria-hidden="true" /> Sealed until {formatDate(capsule.unlockAt)}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="duo-story-section" aria-label="Shared keepsake shelf">
        <div className="duo-story-section-head">
          <div>
            <h3><Bookmark size={16} aria-hidden="true" /> Keepsake shelf</h3>
            <p>Messages, postcards, and moments you both chose to keep.</p>
          </div>
          <button type="button" className="duo-care-chip-btn" onClick={() => setShowNoteForm((v) => !v)}>
            <Plus size={15} />
            <span>{showNoteForm ? 'Close' : 'Add memory'}</span>
          </button>
        </div>

        {showNoteForm && (
          <form className="duo-care-form" onSubmit={submitNote}>
            <label>
              <span>Write a memory or inside joke to keep</span>
              <textarea
                rows={3}
                maxLength={600}
                placeholder="That time we got caught in the rain looking for ramen…"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="btn btn-aura" disabled={busy || !noteText.trim()}>
              <Bookmark size={15} />
              <span>{busy ? 'Saving…' : 'Pin to keepsake shelf'}</span>
            </button>
          </form>
        )}

        {keepsakes.length === 0 ? (
          <p className="duo-story-empty">Tap the bookmark icon on any message or postcard in your chat to save it here forever.</p>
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
                    aria-label="Remove keepsake"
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
        <span>Back to conversation</span>
      </button>
    </div>
  );
};
