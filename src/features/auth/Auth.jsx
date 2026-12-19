import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, AtSign, Eye, EyeOff, Lock, Mail, MessageCircle, Moon, Sun, UsersRound } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { applyTheme, getInitialTheme } from '../../lib/theme';
import { api } from '../../lib/api';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { Input } from '../../shared/components/Input';
import { Button } from '../../shared/components/Button';
import { ForgotPasswordModal } from './components/ForgotPasswordModal';
import './Auth.css';

const AuthBrand = ({ eyebrow, title, description }) => (
  <div className="auth-header">
    <img className="auth-logo" src="/hakoware-mark-v2.png" alt="" />
    <span className="auth-eyebrow">{eyebrow}</span>
    <h1>{title}</h1>
    <p>{description}</p>
  </div>
);

const PasswordInput = ({ autoComplete, ...props }) => {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  return <div className="auth-password">
    <Input label={t('Password')} type={visible ? 'text' : 'password'} icon={Lock} autoComplete={autoComplete} {...props} />
    <button type="button" className="auth-password-toggle" aria-label={visible ? t('Hide password') : t('Show password')} aria-pressed={visible} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</button>
  </div>;
};

const AuthShell = ({ children, onBack, signup = false }) => {
  const { t } = useLanguage();
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? t('Use light mode') : t('Use dark mode');

  return (
    <div className="auth-container">
      <div className="auth-orbit" aria-hidden="true" />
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
      <main className={`auth-layout ${signup ? 'is-signup' : ''}`}>
        {signup && <aside className="auth-invitation" aria-label="What your account unlocks">
          <span className="auth-invitation-tag"><UsersRound size={18} /> {t('BETTER TOGETHER')}</span>
          <h2>{t('The friend you keep meaning to catch up with?')}<br /><em>{t('Start there.')}</em></h2>
          <p>{t('A shared place to talk, show up and build a story. One person is all it takes.')}</p>
          <div className="auth-invitation-message"><MessageCircle size={22} /><span>{t('“Same time next week?”')}<small>{t('A small message. A reason to come back.')}</small></span></div>
          <ol><li>{t('Make your account.')}</li><li>{t('Invite your person.')}</li><li>{t('Check in together.')}</li></ol>
        </aside>}
        {children}
      </main>
    </div>
  );
};

const InviteWelcomeBanner = ({ token, inviteReply = '' }) => {
  const { t } = useLanguage();
  const [inviter, setInviter] = useState(null);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!token) { setInviter(null); setInvalid(false); return undefined; }
    let alive = true;
    setInvalid(false);
    void api.get(`/users/invite-preview/${encodeURIComponent(token)}`)
      .then((res) => { if (alive && res?.displayName) setInviter(res); })
      .catch((error) => {
        if (!alive) return;
        if (error?.status === 404) {
          setInviter(null);
          setInvalid(true);
        } else {
          setInviter({ displayName: t('A friend'), avatar: null });
        }
      });
    return () => { alive = false; };
  }, [token]);
  if (!token || invalid) return null;
  const label = inviter?.displayName || t('A friend');
  return (
    <div className="auth-invite-banner" role="status">
      {inviter?.displayName && <UserAvatar person={inviter} size="sm" decorative />}
      <div>
        <strong>{t('{name} saved a seat for you.', { name: label })}</strong>
        <small>
          {inviteReply
            ? t('Your reply is ready and will land straight in your Duo chat.')
            : t('Finish signing in and you’ll land straight in a Duo chat together.')}
        </small>
      </div>
    </div>
  );
};

export const Login = ({ onToggle, onBack, showToast, inviteToken = '', inviteReply = '' }) => {
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showForgot, setShowForgot] = useState(false);
  const { login } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await login(identifier, password);
      if (!result.success) setError(result.error || t('Could not sign you in.'));
    } catch {
      setError(t('Hakoware could not reach the server.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell onBack={onBack}>
      <motion.div className="auth-card" initial={reduceMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : .25 }}>
        <AuthBrand eyebrow={t('Pick up where you left off')} title={t('Your people are here.')} description={t('Sign in to your conversations, shared moments and Duos.')} />
        <InviteWelcomeBanner token={inviteToken} inviteReply={inviteReply} />
        <form className="auth-form" onSubmit={handleSubmit}>
          {error && <p className="auth-error-banner" role="alert"><AlertCircle size={15} strokeWidth={1.9} aria-hidden="true" /><span>{error}</span></p>}
          <Input
            label={t('Username or email')}
            type="text"
            placeholder={t('@username or you@example.com')}
            icon={AtSign}
            value={identifier}
            onChange={(e) => { setIdentifier(e.target.value); if (error) setError(''); }}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <div className="input-with-action-label">
            <PasswordInput placeholder={t('Your password')} autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }} required />
            <button type="button" className="forgot-link" onClick={() => setShowForgot(true)}>{t('Forgot password')}</button>
          </div>
          <Button variant="aura" className="w-full" size="lg" loading={loading} type="submit">{t('Log in')}</Button>
        </form>
        <div className="auth-footer"><p>{t('New here?')} <button type="button" onClick={onToggle}>{t('Create an account')}</button></p></div>
      </motion.div>
      <ForgotPasswordModal isOpen={showForgot} onClose={() => setShowForgot(false)} showToast={showToast} />
    </AuthShell>
  );
};

export const Signup = ({ onToggle, onBack, inviteToken = '', inviteReply = '' }) => {
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { signup } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await signup(username, email, password);
      if (!result.success) setError(result.error || t('Could not create your account.'));
    } catch {
      setError(t('Hakoware could not complete registration.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell onBack={onBack} signup>
      <motion.div className="auth-card" initial={reduceMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : .25 }}>
        <div className="auth-journey" aria-label="Step 1: your account. Next: invite your person."><span className="current">{t('01 Your account')}</span><ArrowRight size={14} aria-hidden="true" /><span>{t('02 Your person')}</span></div>
        <AuthBrand eyebrow={t('Start something together')} title={t('Your Duo starts here.')} description={t('Claim a username. Then bring the person you want to stay close to.')} />
        <InviteWelcomeBanner token={inviteToken} inviteReply={inviteReply} />
        <form className="auth-form" onSubmit={handleSubmit}>
          {error && <p className="auth-error-banner" role="alert"><AlertCircle size={15} strokeWidth={1.9} aria-hidden="true" /><span>{error}</span></p>}
          <Input
            label={t('Username')}
            type="text"
            placeholder="ghostt"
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
          <p className="auth-field-note">{t('3-20 characters. Letters, numbers, dots and underscores.')}</p>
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
          <p className="auth-field-note">{t('Used for recovery and important account notifications.')}</p>
          <PasswordInput placeholder={t('At least 8 characters')} value={password} onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }} autoComplete="new-password" minLength={8} required />
          <Button variant="aura" className="w-full" size="lg" loading={loading} type="submit">{t('Create account')}</Button>
        </form>
        <p className="auth-legal">{t('Your email stays private. Read our')} <Link to="/terms">{t('Terms')}</Link> {t('and')} <Link to="/privacy">{t('Privacy policy')}</Link>.</p>
        <div className="auth-footer"><p>{t('Already have an account?')} <button type="button" onClick={onToggle}>{t('Log in')}</button></p></div>
      </motion.div>
    </AuthShell>
  );
};

export const ClaimUsername = () => {
  const { t } = useLanguage();
  const [username, setUsername] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { user, claimUsername, logout } = useAuth();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const result = await claimUsername(username);
    if (!result.success) setError(result.error || t('Could not claim that username.'));
    setSaving(false);
  };

  return (
    <div className="auth-container">
      <div className="auth-orbit" aria-hidden="true" />
      <motion.div className="auth-card" initial={{ opacity: 0, y: 14, scale: .99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', duration: .45, bounce: 0 }}>
        <AuthBrand
          eyebrow={t('One-time setup')}
          title={t('Claim your Hakoware username')}
          description={t('This becomes your public @username. Your email stays private and continues handling recovery and important account messages.')}
        />
        <form className="auth-form" onSubmit={handleSubmit}>
          {error && <p className="auth-error-banner" role="alert"><AlertCircle size={15} strokeWidth={1.9} aria-hidden="true" /><span>{error}</span></p>}
          <Input
            label={t('Username')}
            type="text"
            placeholder="ghostt"
            icon={AtSign}
            value={username}
            onChange={(event) => { setUsername(event.target.value); if (error) setError(''); }}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={20}
            required
          />
          <p className="auth-field-note">{t('3-20 characters. Letters, numbers, dots and underscores. Usernames are unique.')}</p>
          <Button variant="aura" className="w-full" size="lg" loading={saving} type="submit">{t('Claim @{name}', { name: username.replace(/^@+/, '') || 'username' })}</Button>
        </form>
        <div className="auth-footer">
          <p>{t('Signed in as {email}.', { email: user?.email })} <button type="button" onClick={logout}>{t('Use another account')}</button></p>
        </div>
      </motion.div>
    </div>
  );
};
