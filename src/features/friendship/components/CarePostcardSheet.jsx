import React, { useState } from 'react';
import { Heart, Mail, Send, Sparkles } from 'lucide-react';
import { ActionSheet } from '../../../shared/components/ActionSheet';
import { sendCarePostcard } from '../../../services/friendshipService';
import './DuoCare.css';

const POSTCARD_STYLES = [
  { id: 'THINKING', label: 'Thinking of you', stamp: 'Warm note', tone: 'tangerine' },
  { id: 'APPRECIATE', label: 'Appreciate you', stamp: 'Thank you', tone: 'matcha' },
  { id: 'MISS_YOU', label: 'Missed our chats', stamp: 'Catch up', tone: 'berry' },
  { id: 'CHEER', label: 'Rooting for you', stamp: 'In your corner', tone: 'honey' }
];

const PROMPTS = [
  'What’s one small thing that made your week better?',
  'Something reminded me of you today and made me smile.',
  'Appreciate you always showing up the way you do.',
  'If we had an hour at a cafe right now, what would we talk about?'
];

export const CarePostcardSheet = ({ friendshipId, partnerName, onClose, onSent }) => {
  const [style, setStyle] = useState('THINKING');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = POSTCARD_STYLES.find((item) => item.id === style) || POSTCARD_STYLES[0];

  const submit = async (event) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await sendCarePostcard(friendshipId, {
        clientId: crypto.randomUUID(),
        style,
        text: text.trim()
      });
      onSent?.(result.item);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not send your postcard.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ActionSheet title={`Send a postcard to ${partnerName}`} onClose={() => { if (!busy) onClose?.(); }}>
      <form className="postcard-composer" onSubmit={submit}>
        <div className="postcard-style-row" role="group" aria-label="Postcard stamp">
          {POSTCARD_STYLES.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`postcard-style-chip tone-${item.tone}`}
              aria-pressed={style === item.id}
              onClick={() => setStyle(item.id)}
            >
              <Mail size={14} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className={`postcard-preview tone-${selected.tone}`}>
          <div className="postcard-preview-top">
            <span className="postcard-stamp"><Heart size={12} aria-hidden="true" /> {selected.stamp}</span>
            <small>To {partnerName}</small>
          </div>
          <textarea
            rows={3}
            maxLength={320}
            aria-label={`Write a postcard to ${partnerName}`}
            placeholder={`Write something warm for ${partnerName}…`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            required
          />
          <div className="postcard-preview-foot">
            <span>Counts as a warm check-in if due</span>
            <small>{text.length}/320</small>
          </div>
        </div>

        <div className="postcard-prompts">
          <span className="postcard-prompts-label"><Sparkles size={13} aria-hidden="true" /> Need a spark?</span>
          <div className="postcard-prompts-list">
            {PROMPTS.map((prompt) => (
              <button type="button" key={prompt} onClick={() => setText(prompt)}>
                {prompt}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="duo-care-error" role="alert">{error}</p>}

        <button type="submit" className="btn btn-aura w-full" disabled={busy || !text.trim()}>
          <Send size={15} />
          <span>{busy ? 'Sending postcard…' : `Send “${selected.label}” postcard`}</span>
        </button>
      </form>
    </ActionSheet>
  );
};
