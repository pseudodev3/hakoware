import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CUSTOM_REACTION_PRESETS,
  extractSingleEmoji,
  readRecentEmojis,
  rememberRecentEmoji
} from '../../lib/customEmoji';
import { useLanguage } from '../../i18n/LanguageContext';

export const CustomEmojiPicker = ({ activeEmojis = new Set(), onPick }) => {
  const { t } = useLanguage();
  const [customValue, setCustomValue] = useState('');
  const [recents, setRecents] = useState(() => readRecentEmojis());
  const rootRef = useRef(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      rootRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const parsedCustom = useMemo(() => extractSingleEmoji(customValue), [customValue]);

  const choose = (emoji) => {
    if (!emoji) return;
    setRecents(rememberRecentEmoji(emoji));
    setCustomValue('');
    onPick?.(emoji);
  };

  const handleInputChange = (event) => {
    const next = event.target.value;
    const found = extractSingleEmoji(next);
    if (found && next.trim() === found) {
      choose(found);
      return;
    }
    setCustomValue(next.slice(0, 16));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (parsedCustom) choose(parsedCustom);
  };

  const presets = useMemo(() => {
    const recentSet = new Set(recents);
    return CUSTOM_REACTION_PRESETS.filter((emoji) => !recentSet.has(emoji));
  }, [recents]);

  return (
    <div ref={rootRef} className="emoji-custom-popover" data-action-menu="true" role="dialog" aria-label={t('Custom reaction emoji')}>
      <form className="emoji-custom-input-row" onSubmit={handleSubmit}>
        <input
          type="text"
          className="emoji-custom-input"
          value={customValue}
          onChange={handleInputChange}
          placeholder={t('Pick any emoji…')}
          aria-label={t('Type or paste any emoji')}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button type="submit" className="emoji-custom-submit" disabled={!parsedCustom}>
          {parsedCustom ? parsedCustom : t('Use')}
        </button>
      </form>
      {recents.length > 0 && (
        <>
          <span className="emoji-custom-section-label">{t('Recent')}</span>
          <div className="emoji-custom-grid" role="group" aria-label={t('Recent')}>
            {recents.map((emoji) => (
              <button
                type="button"
                key={`recent-${emoji}`}
                className={`emoji-custom-cell ${activeEmojis.has(emoji) ? 'is-active' : ''}`}
                aria-label={`${t('React')} ${emoji}`}
                aria-pressed={activeEmojis.has(emoji)}
                onClick={() => choose(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="emoji-custom-grid" role="group" aria-label={t('More reactions')}>
        {presets.map((emoji) => (
          <button
            type="button"
            key={emoji}
            className={`emoji-custom-cell ${activeEmojis.has(emoji) ? 'is-active' : ''}`}
            aria-label={`${t('React')} ${emoji}`}
            aria-pressed={activeEmojis.has(emoji)}
            onClick={() => choose(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
};
