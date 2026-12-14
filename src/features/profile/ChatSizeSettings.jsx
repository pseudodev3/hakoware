import React, { useEffect, useState } from 'react';
import { Type } from 'lucide-react';
import { CHAT_SIZE_OPTIONS, getChatSize, setChatSize } from '../../lib/chatSize';
import { useLanguage } from '../../i18n/LanguageContext';
import './ChatSizeSettings.css';

export const ChatSizeSettings = () => {
  const { t } = useLanguage();
  const [size, setSize] = useState(() => getChatSize());

  useEffect(() => {
    const sync = () => setSize(getChatSize());
    window.addEventListener('storage', sync);
    window.addEventListener('hakoware-chat-size', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('hakoware-chat-size', sync);
    };
  }, []);

  const choose = (next) => {
    const applied = setChatSize(next);
    setSize(applied);
  };

  return (
    <div className="chat-size-settings">
      <div className="chat-size-head">
        <span className="privacy-icon" aria-hidden="true"><Type size={19} /></span>
        <span className="privacy-copy">
          <strong>{t('Chat text size')}</strong>
          <small>{t('Adjust message bubble size across your Duo and connection chats.')}</small>
        </span>
      </div>
      <div className="chat-size-choices" role="radiogroup" aria-label={t('Chat text size')}>
        {CHAT_SIZE_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={size === option.id}
            className={`chat-size-option ${size === option.id ? 'is-active' : ''}`}
            onClick={() => choose(option.id)}
          >
            {t(option.label)}
          </button>
        ))}
      </div>
      <div className="chat-size-preview" aria-hidden="true">
        <div className="chat-size-preview-bubble theirs">
          <span>{t('Still down for coffee later?')}</span>
          <time>10:14 PM</time>
        </div>
        <div className="chat-size-preview-bubble mine">
          <span>{t('Always. See you there!')}</span>
          <time>10:15 PM</time>
        </div>
      </div>
    </div>
  );
};
