import React, { useEffect, useState } from 'react';
import { ChevronRight, KeyRound, LogOut, Moon, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { api } from '../../lib/api';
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
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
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

  const handleChangePassword = async (event) => {
    event.preventDefault();
    if (passwordBusy) return;
    setPasswordError('');
    if (newPassword.length < 8) {
      setPasswordError(t('Password must be at least 8 characters'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('New passwords do not match.'));
      return;
    }
    setPasswordBusy(true);
    try {
      const res = await api.post('/users/change-password', { currentPassword, newPassword });
      if (res?.token) localStorage.setItem('token', res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordOpen(false);
      showToast?.(t('Password updated. Other sessions were signed out.'), 'SUCCESS');
    } catch (error) {
      setPasswordError(error.message || t('Could not change password right now.'));
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleDeleteAccount = async (event) => {
    event.preventDefault();
    if (deleteBusy || !deletePassword) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api.post('/users/delete-account', { password: deletePassword });
      showToast?.(t('Your account has been deleted.'), 'SUCCESS');
      logout();
    } catch (error) {
      setDeleteError(error.message || t('Could not delete account right now.'));
      setDeleteBusy(false);
    }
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

        {user?.isFounder && (
          <Link className="account-logout-row" to="/founder">
            <span className="account-logout-icon"><ShieldCheck size={18} strokeWidth={1.6} /></span>
            <span className="account-logout-copy">
              <strong>{t('Founder console')}</strong>
              <small>{t('Live metrics, Aura refill & admin tools.')}</small>
            </span>
            <span className="account-logout-label">{t('Open')}</span>
          </Link>
        )}

        <button
          className="account-logout-row"
          type="button"
          aria-expanded={passwordOpen}
          onClick={() => { setDeleteOpen(false); setPasswordError(''); setPasswordOpen((v) => !v); }}
        >
          <span className="account-logout-icon"><KeyRound size={18} strokeWidth={1.6} /></span>
          <span className="account-logout-copy">
            <strong>{t('Change password')}</strong>
            <small>{t('Update your password and sign out other devices.')}</small>
          </span>
          <span className="account-logout-label">{passwordOpen ? t('Close') : t('Update')}</span>
        </button>

        {passwordOpen && (
          <form className="settings-inline-form" onSubmit={handleChangePassword}>
            <label>
              <span>{t('Current password')}</span>
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </label>
            <label>
              <span>{t('New password')}</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                placeholder={t('At least 8 characters')}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </label>
            <label>
              <span>{t('Confirm new password')}</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </label>
            {passwordError && <p className="settings-inline-error" role="alert">{passwordError}</p>}
            <div className="settings-inline-actions">
              <button type="button" className="settings-btn-ghost" onClick={() => setPasswordOpen(false)} disabled={passwordBusy}>{t('Cancel')}</button>
              <button type="submit" className="settings-btn-primary" disabled={passwordBusy || !currentPassword || !newPassword || !confirmPassword}>
                {passwordBusy ? t('Saving…') : t('Update password')}
              </button>
            </div>
          </form>
        )}

        <button className="account-logout-row" type="button" onClick={logout}>
          <span className="account-logout-icon"><LogOut size={18} strokeWidth={1.6} /></span>
          <span className="account-logout-copy">
            <strong>{t('Sign out')}</strong>
            <small>{t('End this session on this device.')}</small>
          </span>
          <span className="account-logout-label">{t('Sign out')}</span>
        </button>

        <button
          className="account-logout-row is-danger-row"
          type="button"
          aria-expanded={deleteOpen}
          onClick={() => { setPasswordOpen(false); setDeleteError(''); setDeletePassword(''); setDeleteOpen((v) => !v); }}
        >
          <span className="account-logout-icon"><Trash2 size={18} strokeWidth={1.6} /></span>
          <span className="account-logout-copy">
            <strong>{t('Delete account')}</strong>
            <small>{t('Permanently remove your account, Duos, messages, and photos.')}</small>
          </span>
          <span className="account-logout-label">{deleteOpen ? t('Close') : t('Delete')}</span>
        </button>

        {deleteOpen && (
          <form className="settings-inline-form is-danger" onSubmit={handleDeleteAccount}>
            <p className="settings-danger-copy">{t('This cannot be undone. Enter your password to permanently delete your Hakoware account.')}</p>
            <label>
              <span>{t('Password')}</span>
              <input
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                required
              />
            </label>
            {deleteError && <p className="settings-inline-error" role="alert">{deleteError}</p>}
            <div className="settings-inline-actions">
              <button type="button" className="settings-btn-ghost" onClick={() => setDeleteOpen(false)} disabled={deleteBusy}>{t('Cancel')}</button>
              <button type="submit" className="settings-btn-danger" disabled={deleteBusy || !deletePassword}>
                {deleteBusy ? t('Deleting…') : t('Delete my account')}
              </button>
            </div>
          </form>
        )}

        <nav className="settings-legal-links" aria-label={t('Legal')}>
          <Link to="/privacy">{t('Privacy Policy')}</Link>
          <Link to="/terms">{t('Terms of Use')}</Link>
          <Link to="/community">{t('Community Guidelines')}</Link>
        </nav>
      </section>
    </div>
  );
};
