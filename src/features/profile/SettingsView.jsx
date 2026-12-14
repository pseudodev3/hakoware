import React, { useEffect, useState } from 'react';
import { ChevronRight, LogOut, Moon, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { PageHeading } from '../../shared/components/PageHeading';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { ChatSizeSettings } from './ChatSizeSettings';
import { GameSoundSettings } from './GameSoundSettings';
import { MessageNotificationSettings } from '../notifications/components/MessageNotificationSettings';
import { BlockedPeople } from '../people/BlockedPeople';
import './YouView.css';
import './SettingsView.css';

export const SettingsView = ({ showToast, onNavigate }) => {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const [theme, setTheme] = useState(getInitialTheme);
  const userId = user?.uid || user?.id || user?._id || '';

  useEffect(() => {
    const syncTheme = (event) => {
      const next = event?.detail || getInitialTheme();
      setTheme((current) => (current === next ? current : next));
    };
    window.addEventListener('hakoware-theme-change', syncTheme);
    return () => window.removeEventListener('hakoware-theme-change', syncTheme);
  }, []);

  const selectTheme = (next) => {
    if (next === theme) return;
    setTheme(next);
    applyTheme(next);
  };

  return (
    <div className="settings-view">
      <PageHeading title={t('Settings')} />

      <button
        type="button"
        className="settings-profile-link"
        onClick={() => onNavigate?.('you')}
      >
        <UserAvatar person={user} size="md" decorative />
        <span className="settings-profile-copy">
          <strong>{user?.displayName || t('Your profile')}</strong>
          <small>{user?.username ? `@${user.username}` : t('Profile, look & Aura')}</small>
        </span>
        <span className="settings-profile-cta">
          <span>{t('Profile')}</span>
          <ChevronRight size={16} aria-hidden="true" />
        </span>
      </button>

      <section className="settings-section" aria-label={t('Display & language')}>
        <div className="settings-section-head">
          <h2>{t('Display & language')}</h2>
        </div>

        <div className="settings-appearance-row">
          <span className="privacy-icon" aria-hidden="true">
            {theme === 'dark' ? <Moon size={18} strokeWidth={1.7} /> : <Sun size={18} strokeWidth={1.7} />}
          </span>
          <span className="privacy-copy">
            <strong>{t('Appearance')}</strong>
            <small>{t('Switch between warm dark and paper light mode.')}</small>
          </span>
          <div className="settings-theme-segment" role="group" aria-label={t('Appearance')}>
            <button
              type="button"
              className={theme === 'dark' ? 'is-active' : ''}
              aria-pressed={theme === 'dark'}
              onClick={() => selectTheme('dark')}
            >
              <Moon size={14} aria-hidden="true" />
              <span>{t('Dark')}</span>
            </button>
            <button
              type="button"
              className={theme === 'light' ? 'is-active' : ''}
              aria-pressed={theme === 'light'}
              onClick={() => selectTheme('light')}
            >
              <Sun size={14} aria-hidden="true" />
              <span>{t('Light')}</span>
            </button>
          </div>
        </div>

        <LanguageToggle variant="card" />
        <ChatSizeSettings />
      </section>

      <section className="settings-section" aria-label={t('Notifications & sound')}>
        <div className="settings-section-head">
          <h2>{t('Notifications & sound')}</h2>
        </div>
        <MessageNotificationSettings userId={String(userId)} showToast={showToast} />
        <GameSoundSettings userId={String(userId)} />
      </section>

      <section className="settings-section" aria-label={t('Privacy & safety')}>
        <div className="settings-section-head">
          <h2>{t('Privacy & safety')}</h2>
        </div>
        {user?.publicMask && (
          <div className="quiet-identity-card" aria-label={t('Your quiet veil')}>
            <UserAvatar person={user.publicMask} size="md" decorative />
            <div className="quiet-identity-copy">
              <span className="quiet-identity-label">{t('Your quiet veil')}</span>
              <strong>{user.publicMask.displayName}</strong>
              <small>{t('Strangers at the Stranger Table or Card Table see only this veil. Your real name and photo unlock only when you both save a seat.')}</small>
            </div>
          </div>
        )}
        <BlockedPeople variant="settings" />
      </section>

      <section className="settings-section settings-account-section" aria-label={t('Account')}>
        <div className="settings-section-head">
          <h2>{t('Account')}</h2>
        </div>
        <button className="account-logout-row" type="button" onClick={logout}>
          <span className="account-logout-icon"><LogOut size={18} strokeWidth={1.6} /></span>
          <span className="account-logout-copy">
            <strong>{t('Sign out')}</strong>
            <small>{t('End this session on this device.')}</small>
          </span>
          <span className="account-logout-label">{t('Sign out')}</span>
        </button>

        <nav className="settings-legal-links" aria-label={t('Legal')}>
          <Link to="/privacy">{t('Privacy Policy')}</Link>
          <Link to="/terms">{t('Terms of Use')}</Link>
          <Link to="/community">{t('Community Guidelines')}</Link>
        </nav>
      </section>
    </div>
  );
};
