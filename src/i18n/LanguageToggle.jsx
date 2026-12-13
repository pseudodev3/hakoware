import React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage } from './LanguageContext';
import './LanguageToggle.css';

export const LanguageToggle = ({ variant = 'pill', className = '' }) => {
  const { lang, setLang, toggleLang, languages, t } = useLanguage();

  if (variant === 'card') {
    return (
      <div className={`lang-setting-card ${className}`.trim()}>
        <div className="lang-setting-head">
          <span className="lang-setting-icon" aria-hidden="true">
            <Globe size={18} strokeWidth={1.7} />
          </span>
          <div className="lang-setting-copy">
            <strong>{t('Language')}</strong>
            <small>{t('Choose how Hakoware speaks to you. Chat messages stay as written.')}</small>
          </div>
        </div>
        <div className="lang-segmented" role="group" aria-label={t('Language')}>
          {languages.map((option) => (
            <button
              key={option.code}
              type="button"
              className={`lang-seg-btn ${lang === option.code ? 'is-active' : ''}`}
              aria-pressed={lang === option.code}
              onClick={() => setLang(option.code)}
            >
              {option.nativeLabel}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`lang-toggle-pill ${className}`.trim()}
      onClick={toggleLang}
      aria-label={lang === 'zh' ? 'Switch to English' : '切换到简体中文'}
      title={lang === 'zh' ? 'Switch to English' : '切换到简体中文'}
    >
      <Globe size={15} strokeWidth={1.85} aria-hidden="true" />
      <span>{lang === 'zh' ? 'EN' : '中文'}</span>
    </button>
  );
};
