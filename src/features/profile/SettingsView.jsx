import React, { useEffect, useState } from 'react';
import { Check, ChevronRight, Copy, Eye, EyeOff, KeyRound, Lock, LogOut, Moon, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { api } from '../../lib/api';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import {
  getE2eeSnapshot,
  resetE2eeIdentity,
  syncE2eePasswordBackup,
  unlockE2eeWithSecret
} from '../../services/e2eeService';
import { PageHeading } from '../../shared/components/PageHeading';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { ChatSizeSettings } from './ChatSizeSettings';
import { GameSoundSettings } from './GameSoundSettings';
import { MessageNotificationSettings } from '../notifications/components/MessageNotificationSettings';
import { BlockedPeople } from '../people/BlockedPeople';
import './YouView.css';
import './SettingsView.css';

const HOURS = Array.from({ length: 24 }, (_, idx) => idx);
const formatHourLabel = (hour, lang) => {
  const h = ((Number(hour) % 24) + 24) % 24;
  if (lang === 'zh') return `${String(h).padStart(2, '0')}:00`;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}:00 ${suffix}`;
};

export const SettingsView = ({ showToast, onNavigate }) => {
  const { user, logout } = useAuth();
  const { lang, t } = useLanguage();
  const [theme, setTheme] = useState(getInitialTheme);
  const [quietHours, setQuietHours] = useState({ enabled: false, startHour: 22, endHour: 8 });
  const [quietBusy, setQuietBusy] = useState(false);
  const [e2ee, setE2ee] = useState(() => getE2eeSnapshot());
  const [e2eeOpen, setE2eeOpen] = useState(false);
  const [recoveryVisible, setRecoveryVisible] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [unlockKind, setUnlockKind] = useState('password');
  const [unlockSecret, setUnlockSecret] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [backupPassword, setBackupPassword] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [confirmResetKey, setConfirmResetKey] = useState(false);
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
    const syncE2ee = (event) => setE2ee(event?.detail || getE2eeSnapshot());
    window.addEventListener('hakoware-theme-change', syncTheme);
    window.addEventListener('hakoware-e2ee-change', syncE2ee);
    return () => {
      window.removeEventListener('hakoware-theme-change', syncTheme);
      window.removeEventListener('hakoware-e2ee-change', syncE2ee);
    };
  }, []);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    void api.get('/push/preferences')
      .then((res) => {
        if (active && res?.quietHours) {
          setQuietHours({
            enabled: Boolean(res.quietHours.enabled),
            startHour: Number.isInteger(res.quietHours.startHour) ? res.quietHours.startHour : 22,
            endHour: Number.isInteger(res.quietHours.endHour) ? res.quietHours.endHour : 8
          });
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [userId]);

  const updateQuietHours = async (patch) => {
    if (quietBusy) return;
    const next = {
      ...quietHours,
      ...patch,
      tzOffsetMinutes: new Date().getTimezoneOffset()
    };
    const previous = quietHours;
    setQuietHours({ enabled: next.enabled, startHour: next.startHour, endHour: next.endHour });
    setQuietBusy(true);
    try {
      const saved = await api.put('/push/preferences', { quietHours: next });
      if (saved?.quietHours) {
        setQuietHours({
          enabled: Boolean(saved.quietHours.enabled),
          startHour: saved.quietHours.startHour,
          endHour: saved.quietHours.endHour
        });
      }
    } catch (error) {
      setQuietHours(previous);
      showToast?.(error?.message || t('Could not save quiet hours right now.'), 'ERROR');
    } finally {
      setQuietBusy(false);
    }
  };

  const handleCopyRecoveryKey = async () => {
    if (!e2ee.recoveryKey) return;
    try {
      await navigator.clipboard.writeText(e2ee.recoveryKey);
      setCopiedRecovery(true);
      showToast?.(t('Recovery key copied. Store it somewhere safe.'), 'SUCCESS');
      setTimeout(() => setCopiedRecovery(false), 1800);
    } catch {
      showToast?.(t('Could not copy recovery key.'), 'ERROR');
    }
  };

  const handleUnlockE2ee = async (event) => {
    event.preventDefault();
    if (unlockBusy || !unlockSecret.trim()) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      await unlockE2eeWithSecret(String(userId), unlockSecret.trim(), unlockKind);
      setUnlockSecret('');
      showToast?.(t('Encrypted messages unlocked on this device.'), 'SUCCESS');
    } catch (error) {
      setUnlockError(error?.message || t('Could not unlock your messages.'));
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleSyncPasswordBackup = async (event) => {
    event.preventDefault();
    if (backupBusy || !backupPassword) return;
    setBackupBusy(true);
    try {
      const ok = await syncE2eePasswordBackup(String(userId), backupPassword);
      setBackupPassword('');
      if (ok) {
        showToast?.(t('Encryption key backup saved for automatic sign-in sync.'), 'SUCCESS');
      } else {
        showToast?.(t('Could not back up your key right now.'), 'ERROR');
      }
    } catch (error) {
      showToast?.(error?.message || t('Could not back up your key right now.'), 'ERROR');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleResetE2eeKey = async () => {
    if (unlockBusy) return;
    setUnlockBusy(true);
    setUnlockError('');
    try {
      await resetE2eeIdentity(String(userId));
      setConfirmResetKey(false);
      showToast?.(t('New encryption key created. Save your new recovery key.'), 'SUCCESS');
    } catch (error) {
      setUnlockError(error?.message || t('Could not create a new encryption key.'));
    } finally {
      setUnlockBusy(false);
    }
  };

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
      await syncE2eePasswordBackup(String(userId), newPassword).catch(() => {});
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
        <button
          type="button"
          className="privacy-row"
          role="switch"
          aria-checked={quietHours.enabled}
          disabled={quietBusy}
          onClick={() => void updateQuietHours({ enabled: !quietHours.enabled })}
        >
          <span className="privacy-icon" aria-hidden="true">
            <Moon size={18} strokeWidth={1.7} />
          </span>
          <span className="privacy-copy">
            <strong>{t('Quiet hours')}</strong>
            <small>
              {quietHours.enabled
                ? t('Push alerts pause from {start} to {end}.', {
                    start: formatHourLabel(quietHours.startHour, lang),
                    end: formatHourLabel(quietHours.endHour, lang)
                  })
                : t('Silence push notifications overnight during hours you choose.')}
            </small>
          </span>
          <span className={`privacy-switch ${quietHours.enabled ? 'on' : ''}`} aria-hidden="true"><i /></span>
        </button>
        {quietHours.enabled && (
          <div className="settings-quiet-range" role="group" aria-label={t('Quiet hours')}>
            <label>
              <span>{t('From')}</span>
              <select
                value={quietHours.startHour}
                disabled={quietBusy}
                onChange={(event) => void updateQuietHours({ startHour: Number(event.target.value) })}
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>{formatHourLabel(hour, lang)}</option>
                ))}
              </select>
            </label>
            <label>
              <span>{t('Until')}</span>
              <select
                value={quietHours.endHour}
                disabled={quietBusy}
                onChange={(event) => void updateQuietHours({ endHour: Number(event.target.value) })}
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>{formatHourLabel(hour, lang)}</option>
                ))}
              </select>
            </label>
          </div>
        )}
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
        <button
          className="account-logout-row"
          type="button"
          aria-expanded={e2eeOpen}
          onClick={() => { setUnlockError(''); setConfirmResetKey(false); setE2eeOpen((v) => !v); }}
        >
          <span className="account-logout-icon"><Lock size={18} strokeWidth={1.7} /></span>
          <span className="account-logout-copy">
            <strong>{t('End-to-end encryption')}</strong>
            <small>
              {e2ee.status === 'ready'
                ? t('Active on this device. Messages, photos, and voice notes are encrypted before leaving your device.')
                : e2ee.status === 'locked'
                  ? t('Locked on this device. Unlock with your password or recovery key to read encrypted chats.')
                  : t('Setting up encryption keys for your chats.')}
            </small>
          </span>
          <span className="account-logout-label">
            {e2eeOpen ? t('Close') : e2ee.status === 'locked' ? t('Unlock') : t('Manage')}
          </span>
        </button>

        {e2eeOpen && (
          <div className="settings-inline-form settings-e2ee-panel">
            {e2ee.fingerprint && (
              <div className="settings-e2ee-meta">
                <span>{t('Key fingerprint')}</span>
                <code>{e2ee.fingerprint}</code>
              </div>
            )}

            {e2ee.status === 'ready' && e2ee.recoveryKey && (
              <div className="settings-e2ee-recovery">
                <div className="settings-e2ee-recovery-head">
                  <span>{t('Recovery key')}</span>
                  <div className="settings-e2ee-recovery-actions">
                    <button type="button" className="settings-e2ee-link" onClick={() => setRecoveryVisible((v) => !v)}>
                      {recoveryVisible ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      <span>{recoveryVisible ? t('Hide') : t('Reveal')}</span>
                    </button>
                    <button type="button" className="settings-e2ee-link" onClick={() => void handleCopyRecoveryKey()}>
                      {copiedRecovery ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      <span>{copiedRecovery ? t('Copied') : t('Copy')}</span>
                    </button>
                  </div>
                </div>
                <code className="settings-e2ee-code">
                  {recoveryVisible ? e2ee.recoveryKey : 'HKW-••••-••••-••••-••••-••••'}
                </code>
                <p className="settings-e2ee-note">
                  {t('Save this recovery key somewhere safe. You need it if you ever forget your password and reset it.')}
                </p>
              </div>
            )}

            {e2ee.status === 'ready' && !e2ee.hasBackup && (
              <form className="settings-e2ee-subform" onSubmit={handleSyncPasswordBackup}>
                <label>
                  <span>{t('Sync encryption key across devices')}</span>
                  <input
                    type="password"
                    autoComplete="current-password"
                    placeholder={t('Enter your current password')}
                    value={backupPassword}
                    onChange={(event) => setBackupPassword(event.target.value)}
                    required
                  />
                </label>
                <div className="settings-inline-actions">
                  <button type="submit" className="settings-btn-primary" disabled={backupBusy || !backupPassword}>
                    {backupBusy ? t('Saving…') : t('Enable sync backup')}
                  </button>
                </div>
              </form>
            )}

            {e2ee.status === 'locked' && (
              <>
                <form className="settings-e2ee-subform" onSubmit={handleUnlockE2ee}>
                  <div className="friend-unlock-tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={unlockKind === 'password'} className={unlockKind === 'password' ? 'is-active' : ''} onClick={() => { setUnlockKind('password'); setUnlockError(''); }}>
                      {t('Password')}
                    </button>
                    <button type="button" role="tab" aria-selected={unlockKind === 'recovery'} className={unlockKind === 'recovery' ? 'is-active' : ''} onClick={() => { setUnlockKind('recovery'); setUnlockError(''); }}>
                      {t('Recovery key')}
                    </button>
                  </div>
                  <label>
                    <span>{unlockKind === 'password' ? t('Account password') : t('Recovery key')}</span>
                    <input
                      type={unlockKind === 'password' ? 'password' : 'text'}
                      autoComplete={unlockKind === 'password' ? 'current-password' : 'off'}
                      placeholder={unlockKind === 'password' ? t('Account password') : 'HKW-XXXX-XXXX-XXXX-XXXX-XXXX'}
                      value={unlockSecret}
                      onChange={(event) => setUnlockSecret(event.target.value)}
                      required
                    />
                  </label>
                  {unlockError && <p className="settings-inline-error" role="alert">{unlockError}</p>}
                  <div className="settings-inline-actions">
                    <button type="submit" className="settings-btn-primary" disabled={unlockBusy || !unlockSecret.trim()}>
                      {unlockBusy ? t('Unlocking…') : t('Unlock messages')}
                    </button>
                    {!confirmResetKey && (
                      <button type="button" className="settings-btn-ghost" onClick={() => setConfirmResetKey(true)}>
                        {t('Lost key? Start fresh')}
                      </button>
                    )}
                  </div>
                </form>
                {confirmResetKey && (
                  <div className="settings-e2ee-reset">
                    <p className="settings-danger-copy">
                      {t('Starting a new key lets you send encrypted messages again, but older encrypted messages cannot be read without your previous key.')}
                    </p>
                    <div className="settings-inline-actions">
                      <button type="button" className="settings-btn-ghost" onClick={() => setConfirmResetKey(false)} disabled={unlockBusy}>{t('Cancel')}</button>
                      <button type="button" className="settings-btn-danger" onClick={() => void handleResetE2eeKey()} disabled={unlockBusy}>
                        {t('Create new key')}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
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
