import React, { useEffect, useMemo, useState } from 'react';
import { AtSign, Check, Clock3, Copy, Share2, SlidersHorizontal, UsersRound } from 'lucide-react';
import { Modal } from '../../../shared/components/Modal';
import { Input } from '../../../shared/components/Input';
import { Button } from '../../../shared/components/Button';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { TableInviteCard } from '../../../shared/components/TableInviteCard';
import { useAuth } from '../../../contexts/AuthContext';
import { sendFriendInvitation } from '../../../services/friendshipService';
import { shareHakoware } from '../../../lib/share';
import { useLanguage } from '../../../i18n/LanguageContext';
import './AddFriendModal.css';

const SIMPLE_PACES = [
  { id: 'DONT_GHOST', name: 'Gentle (every 3 days)', limit: 3 },
  { id: 'LONG_DISTANCE', name: 'Relaxed (every 4 days)', limit: 4 },
  { id: 'LOCK_IN', name: 'Daily check-in', limit: 1 },
  { id: 'CUSTOM', name: 'Custom days', limit: 7 }
];

export const AddFriendModal = ({ isOpen, onClose, onRefresh, showToast, prefillPerson = null, initialTemplateId = 'DONT_GHOST', source = 'DIRECT' }) => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [friendIdentifier, setFriendIdentifier] = useState('');
  const [templateId, setTemplateId] = useState('DONT_GHOST');
  const [limit, setLimit] = useState(3);
  const [loading, setLoading] = useState(false);
  const [stepError, setStepError] = useState('');
  const [shareInvite, setShareInvite] = useState(null);
  const [copied, setCopied] = useState(false);

  const selected = useMemo(
    () => SIMPLE_PACES.find((p) => p.id === templateId) || SIMPLE_PACES[0],
    [templateId]
  );

  useEffect(() => {
    if (!isOpen) return;
    setTemplateId(SIMPLE_PACES.some((p) => p.id === initialTemplateId) ? initialTemplateId : 'DONT_GHOST');
    setStepError('');
  }, [isOpen, initialTemplateId]);

  useEffect(() => {
    if (!isOpen || !prefillPerson?.username) return;
    setFriendIdentifier(`@${prefillPerson.username}`);
    setStepError('');
  }, [isOpen, prefillPerson?.username]);

  const reset = () => {
    setFriendIdentifier('');
    setTemplateId('DONT_GHOST');
    setLimit(3);
    setStepError('');
    setShareInvite(null);
    setCopied(false);
  };

  const close = () => {
    reset();
    onClose();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const value = friendIdentifier.trim();
    if (!value) {
      setStepError(t('Enter their @username or email first.'));
      return;
    }
    const effectiveLimit = selected.id === 'CUSTOM' ? Number(limit) : selected.limit;
    if (!Number.isInteger(effectiveLimit) || effectiveLimit < 1 || effectiveLimit > 30) {
      setStepError(t('Choose a pace between 1 and 30 days.'));
      return;
    }

    setLoading(true);
    setStepError('');
    const result = await sendFriendInvitation(value, effectiveLimit, selected.id, source);
    if (result.success && result.inviteReady && result.requiresSignup) {
      setShareInvite({ ...result, modeName: 'Hakoware table' });
      await onRefresh?.();
      showToast?.(t('Invite ready to share'), 'SUCCESS');
    } else if (result.success) {
      showToast?.(t('Table invite sent'), 'SUCCESS');
      reset();
      await onRefresh?.();
      onClose();
    } else {
      setStepError(result.error || t('Could not send invite'));
    }
    setLoading(false);
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(shareInvite.inviteUrl);
      setCopied(true);
      showToast?.(t('Invite link copied'), 'SUCCESS');
    } catch {
      showToast?.(t('Could not copy the invite link'), 'ERROR');
    }
  };

  const share = async () => {
    if (!shareInvite) return;
    const shareText = shareInvite.requiresSignup
      ? `I saved a seat for you at my Hakoware table. Join with ${shareInvite.recipientEmail} to sit down.`
      : 'I saved a seat for you at my Hakoware table.';
    const result = await shareHakoware({
      source: 'INVITE',
      title: 'Hakoware table invite',
      text: shareText,
      url: shareInvite.inviteUrl
    });
    if (result.cancelled) return;
    if (result.success && result.method === 'CLIPBOARD') {
      setCopied(true);
      showToast?.(t('Invite copied. Send it anywhere.'), 'SUCCESS');
    } else if (!result.success) {
      showToast?.(result.error || t('Could not share the invite'), 'ERROR');
    }
  };

  return (
    <Modal isOpen={isOpen} initialFocusSelector="[data-add-friend-input]" onClose={close} title={shareInvite ? t('Invite ready') : t('Save a seat at your table')} size="md">
      {shareInvite ? (
        <div className="invite-share-state">
          <div className="invite-share-icon"><Check size={20} strokeWidth={2} /></div>
          <div className="invite-share-copy">
            <strong>{t('Invite ready.')}</strong>
            <p>{t('Send this link to')} <b>{shareInvite.recipientLabel}</b>.</p>
          </div>
          <button type="button" className="invite-link" onClick={copyInvite} aria-label="Copy Hakoware invite link">
            <span>{shareInvite.inviteUrl}</span>
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </button>
          <div className="new-contract-actions">
            <Button type="button" variant="secondary" onClick={close}>{t('Done')}</Button>
            <Button type="button" variant="aura" icon={Share2} onClick={share}>{t('Share invite')}</Button>
          </div>
        </div>
      ) : (
        <form className="contract-step-panel" onSubmit={handleSubmit}>
          {!prefillPerson && user?.username && (
            <TableInviteCard
              username={user.username}
              displayName={user.displayName}
              showToast={showToast}
              compact
            />
          )}
          <div className="contract-step-intro">
            <span className="contract-step-icon">
              {prefillPerson ? <UserAvatar person={prefillPerson} size="sm" decorative /> : <UsersRound size={20} strokeWidth={1.8} />}
            </span>
            <div>
              <h3>{t('Who are you inviting?')}</h3>
              <p>{t('Type their @username or email. No setup quiz; you can chat, play, and plan hangouts right away.')}</p>
            </div>
          </div>

          <Input
            label={t('Username or email')}
            type="text"
            placeholder={t('@username or friend@example.com')}
            icon={AtSign}
            value={friendIdentifier}
            onChange={(event) => {
              setFriendIdentifier(event.target.value);
              setStepError('');
            }}
            autoCapitalize="none"
            spellCheck={false}
            data-add-friend-input="true"
            required
          />

          <details className="invite-pace-details">
            <summary>
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span>{t('Check-in pace: {name}', { name: t(selected.name) })}</span>
            </summary>
            <div className="invite-pace-options" role="radiogroup" aria-label="Check-in pace">
              {SIMPLE_PACES.map((pace) => (
                <button
                  key={pace.id}
                  type="button"
                  role="radio"
                  aria-checked={templateId === pace.id}
                  className={`invite-pace-chip ${templateId === pace.id ? 'is-selected' : ''}`}
                  onClick={() => {
                    setTemplateId(pace.id);
                    if (pace.id !== 'CUSTOM') setLimit(pace.limit);
                  }}
                >
                  {t(pace.name)}
                </button>
              ))}
            </div>
            {templateId === 'CUSTOM' && (
              <Input
                label={t('Days between check-ins')}
                type="number"
                min="1"
                max="30"
                icon={Clock3}
                value={limit}
                disabled={loading}
                onChange={(event) => setLimit(Number(event.target.value))}
              />
            )}
          </details>

          {stepError && <p className="contract-step-error" role="alert">{stepError}</p>}

          <div className="new-contract-actions single-primary">
            <Button type="button" variant="secondary" disabled={loading} onClick={close}>{t('Cancel')}</Button>
            <Button type="submit" variant="aura" loading={loading}>{t('Send invite')}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
};
