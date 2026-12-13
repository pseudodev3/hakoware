import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ZH_STRINGS } from './zh';

export const LANG_STORAGE_KEY = 'hakoware_lang';

export const LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', shortLabel: 'EN' },
  { code: 'zh', label: 'Chinese (Simplified)', nativeLabel: '简体中文', shortLabel: '中文' }
];

const SUPPORTED = new Set(LANGUAGES.map((item) => item.code));

export const normalizeLanguage = (value) => {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'zh' || raw.startsWith('zh-')) return 'zh';
  if (raw === 'en' || raw.startsWith('en-')) return 'en';
  return null;
};

export const getInitialLanguage = () => {
  if (typeof window === 'undefined') return 'en';
  try {
    const queryLang = normalizeLanguage(new URLSearchParams(window.location.search).get('lang'));
    if (queryLang) {
      localStorage.setItem(LANG_STORAGE_KEY, queryLang);
      return queryLang;
    }
    const saved = normalizeLanguage(localStorage.getItem(LANG_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  return 'en';
};

export const applyLanguage = (lang) => {
  if (typeof document === 'undefined') return;
  const code = SUPPORTED.has(lang) ? lang : 'en';
  document.documentElement.lang = code === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.dataset.lang = code;
};

export const interpolate = (template, vars) => {
  if (!vars || typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== undefined && vars[key] !== null
      ? String(vars[key])
      : match
  ));
};

export const translate = (lang, englishKey, vars = null) => {
  const base = lang === 'zh' && Object.prototype.hasOwnProperty.call(ZH_STRINGS, englishKey)
    ? ZH_STRINGS[englishKey]
    : englishKey;
  return interpolate(base, vars);
};

export const formatShortDate = (value, lang, options = { month: 'short', day: 'numeric' }) => {
  try {
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : undefined, options).format(new Date(value));
  } catch {
    return '';
  }
};

export const formatRelativeCompact = (value, lang) => {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  const diff = Math.max(0, Date.now() - time);
  if (diff < 60000) return lang === 'zh' ? '刚刚' : 'now';
  if (diff < 3600000) {
    const mins = Math.floor(diff / 60000);
    return lang === 'zh' ? `${mins} 分钟前` : `${mins}m`;
  }
  if (diff < 86400000) {
    const hrs = Math.floor(diff / 3600000);
    return lang === 'zh' ? `${hrs} 小时前` : `${hrs}h`;
  }
  return formatShortDate(time, lang);
};

const LanguageContext = createContext({
  lang: 'en',
  isZh: false,
  languages: LANGUAGES,
  setLang: () => {},
  toggleLang: () => {},
  t: (text, vars) => interpolate(text, vars)
});

export const LanguageProvider = ({ children, initialLang }) => {
  const [lang, setLangState] = useState(() => (
    initialLang && SUPPORTED.has(initialLang) ? initialLang : getInitialLanguage()
  ));

  useEffect(() => {
    applyLanguage(lang);
  }, [lang]);

  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== LANG_STORAGE_KEY) return;
      const next = normalizeLanguage(event.newValue) || 'en';
      setLangState(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLang = useCallback((nextLang) => {
    const normalized = normalizeLanguage(nextLang) || 'en';
    setLangState(normalized);
    applyLanguage(normalized);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, normalized);
    } catch {
      // Ignore restricted storage.
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'zh' ? 'en' : 'zh');
  }, [lang, setLang]);

  const t = useCallback((englishKey, vars = null) => translate(lang, englishKey, vars), [lang]);

  const value = useMemo(() => ({
    lang,
    isZh: lang === 'zh',
    languages: LANGUAGES,
    setLang,
    toggleLang,
    t
  }), [lang, setLang, toggleLang, t]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);
