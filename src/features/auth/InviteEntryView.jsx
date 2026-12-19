import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, AtSign, Eye, EyeOff, Lock, Mail, MailOpen, Moon, Send, Sun } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { Input } from '../../shared/components/Input';
import { Button } from '../../shared/components/Button';
import './InviteEntryView.css';

const REPLY_STARTERS = [
  'Missed you too, let’s catch up.',
  'Rough week honestly, glad you reached out.',
  'Coffee or a call soon?'
];

export const InviteEntryView = ({ token, initialReply = '', onCommitReply, onContinueLogin, onBack }) => {
  const { t } = useLanguage();
  const { signup } = useAuth();
  const reduceMotion = useReducedMotion();
  const [theme, setTheme] = useState(getInitialTheme);
  const [inviter, setInviter] = useState(null);
  const [loading, setLoading] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const [unsealed, setUnsealed] = useState(Boolean(initialReply));
  const [reply, setReply] = useState(initialReply);
  const [signupStep, setSignupStep] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!token) {
      setInvalid(true);
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    setInvalid(false);
    void api.get(`/users/invite-preview/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!alive) return;
        if (res?.displayName) {
          setInviter(res);
        } else {
          setInvalid(true);
        }
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.status === 404) {
          setInvalid(true);
        } else {
          setInviter({ displayName: t('A friend'), username: null, avatar: null, note: '' });
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [token]);

  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? t('Use light mode') : t('Use dark mode');
  const inviterName = inviter?.displayName || t('A friend');
  const firstName = inviterName.trim().split(/\s+/)[0];
  const noteText = inviter?.note?.trim()
    || t('I saved a seat for you at my table. How is your week actually going?');
  const hasReply = Boolean(reply.trim());

  const handleOpenSignup = (event) => {
    event?.preventDefault();
    onCommitReply?.(reply.trim());
    setSignupStep(true);
  };

  const handleInlineSignup = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    onCommitReply?.(reply.trim());
    try {
      const result = await signup(username, email, password);
      if (!result.success) {
        setError(result.error || t('Could not create your account.'));
      }
    } catch {
      setError(t('Hakoware could not complete registration.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="invite-entry-root">
      <div className="auth-toolbar">
        <button type="button" className="auth-toolbar-button auth-back" aria-label={t('Home')} onClick={onBack}>
          <ArrowLeft size={16} strokeWidth={1.8} />
          <span>{t('Home')}</span>
        </button>
        <div className="auth-toolbar-right">
          <LanguageToggle className="is-auth" />
          <button
            type="button"
            className="auth-toolbar-button auth-theme-toggle"
            onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
            aria-label={themeLabel}
            title={themeLabel}
          >
            <ThemeIcon size={17} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <main className="invite-entry-stage">
        {loading ? (
          <div className="invite-entry-skeleton" role="status" aria-label={t('Opening your invite…')}>
            <div className="invite-skeleton-circle" />
            <div className="invite-skeleton-line is-wide" />
            <div className="invite-skeleton-line" />
          </div>
        ) : invalid ? (
          <div className="invite-entry-invalid">
            <img className="invite-entry-mark" src="/hakoware-mark-v2.png" alt="" />
            <h1>{t('This invite link is no longer active.')}</h1>
            <p>{t('Ask your friend to share their latest Hakoware table link, or explore on your own.')}</p>
            <div className="invite-entry-actions">
              <Button variant="aura" size="lg" onClick={onBack}>{t('Back to Hakoware')}</Button>
            </div>
          </div>
        ) : !unsealed ? (
          <motion.section
            className="invite-envelope"
            aria-label={t('Sealed table invitation')}
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="invite-sender-row">
              <UserAvatar person={inviter} size="lg" decorative />
              <div className="invite-sender-copy">
                <span className="invite-entry-kicker">{t('Table of 8 · Private invite')}</span>
                <h1>{t('{name} saved a seat for you.', { name: inviterName })}</h1>
                {inviter?.username && <p className="invite-sender-handle">@{inviter.username}</p>}
              </div>
            </div>

            <div className="invite-seal-surface">
              <span className="invite-wax-seal" aria-hidden="true">
                <Lock size={18} strokeWidth={1.9} />
              </span>
              <div className="invite-seal-copy">
                <strong>{t('A sealed note is waiting for you.')}</strong>
                <p>{t('Open it first before deciding whether to pull up a chair.')}</p>
              </div>
            </div>

            <div className="invite-entry-actions">
              <Button
                variant="aura"
                size="lg"
                className="w-full"
                icon={MailOpen}
                onClick={() => setUnsealed(true)}
              >
                {t('Open note')}
              </Button>
              <button
                type="button"
                className="invite-entry-secondary-link"
                onClick={() => onContinueLogin(reply.trim())}
              >
                {t('Already have an account? Log in')}
              </button>
            </div>
          </motion.section>
        ) : (
          <motion.section
            className="invite-opened"
            aria-label={t('Note from {name}', { name: inviterName })}
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="invite-opened-head">
              <UserAvatar person={inviter} size="sm" decorative />
              <div>
                <strong>{inviterName}</strong>
                <small>{t('Sealed note · Waiting at their table')}</small>
              </div>
            </div>

            <blockquote className="invite-note-quote">
              <p>{noteText}</p>
            </blockquote>

            {!signupStep ? (
              <form className="invite-reply-form" onSubmit={handleOpenSignup}>
                <label className="invite-reply-label" htmlFor="invite-guest-reply">
                  {t('Reply to {name} (optional)', { name: firstName })}
                </label>
                <textarea
                  id="invite-guest-reply"
                  rows={2}
                  maxLength={280}
                  value={reply}
                  onChange={(event) => setReply(event.target.value)}
                  placeholder={t('Write a quick line back. It lands in your private chat the moment you sit down…')}
                />
                <div className="invite-reply-starters" role="group" aria-label={t('Quick replies')}>
                  {REPLY_STARTERS.map((line) => (
                    <button
                      key={line}
                      type="button"
                      className={`invite-reply-chip ${reply.trim() === t(line) ? 'is-selected' : ''}`}
                      onClick={() => setReply(t(line))}
                    >
                      {t(line)}
                    </button>
                  ))}
                </div>

                <div className="invite-entry-actions">
                  <Button
                    type="submit"
                    variant="aura"
                    size="lg"
                    className="w-full"
                    icon={hasReply ? Send : ArrowRight}
                  >
                    {hasReply ? t('Send reply & pull up a chair') : t('Pull up a chair')}
                  </Button>
                  <p className="invite-entry-reassure">
                    {t('Private space for up to 8 close friends. End-to-end encrypted once you sit down.')}
                  </p>
                  <button
                    type="button"
                    className="invite-entry-secondary-link"
                    onClick={() => onContinueLogin(reply.trim())}
                  >
                    {t('Already have an account? Log in')}
                  </button>
                </div>
              </form>
            ) : (
              <form className="invite-inline-signup" onSubmit={handleInlineSignup}>
                <div className="invite-inline-signup-head">
                  <strong>{t('Claim your seat with {name}', { name: firstName })}</strong>
                  {hasReply && <p className="invite-inline-reply-preview">“{reply.trim()}”</p>}
                </div>
                {error && (
                  <p className="auth-error-banner" role="alert">
                    <AlertCircle size={15} strokeWidth={1.9} aria-hidden="true" />
                    <span>{error}</span>
                  </p>
                )}
                <Input
                  label={t('Username')}
                  type="text"
                  placeholder="yourname"
                  icon={AtSign}
                  value={username}
                  onChange={(e) => { setUsername(e.target.value); if (error) setError(''); }}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  minLength={3}
                  maxLength={20}
                  required
                />
                <Input
                  label={t('Email')}
                  type="email"
                  placeholder="you@example.com"
                  icon={Mail}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); if (error) setError(''); }}
                  autoComplete="email"
                  required
                />
                <div className="auth-password">
                  <Input
                    label={t('Password')}
                    type={showPassword ? 'text' : 'password'}
                    placeholder={t('At least 8 characters')}
                    icon={Lock}
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }}
                    autoComplete="new-password"
                    minLength={8}
                    required
                  />
                  <button
                    type="button"
                    className="auth-password-toggle"
                    aria-label={showPassword ? t('Hide password') : t('Show password')}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <Button type="submit" variant="aura" size="lg" className="w-full" loading={submitting}>
                  {hasReply
                    ? t('Join & send reply to {name}', { name: firstName })
                    : t('Join {name}’s table', { name: firstName })}
                </Button>
                <p className="invite-entry-reassure">
                  {t('Your email stays private. Read our')} <Link to="/terms">{t('Terms')}</Link> {t('and')} <Link to="/privacy">{t('Privacy policy')}</Link>.
                </p>
                <div className="invite-inline-foot-links">
                  <button type="button" className="invite-entry-secondary-link" onClick={() => setSignupStep(false)}>
                    {t('Edit reply')}
                  </button>
                  <button type="button" className="invite-entry-secondary-link" onClick={() => onContinueLogin(reply.trim())}>
                    {t('Already have an account? Log in')}
                  </button>
                </div>
              </form>
            )}
          </motion.section>
        )}
      </main>
    </div>
  );
};
