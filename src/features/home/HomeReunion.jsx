import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { DuoIdentity } from '../../shared/components/DuoIdentity';
import { getContractSides } from '../friendship/contractState';
import { useLanguage } from '../../i18n/LanguageContext';
import { decryptEnvelope, peekDecryptedEnvelope } from '../../services/e2eeService';
import './HomeReunion.css';

const formatPreview = (text, kind, t) => (
  kind === 'IMAGE'
    ? (text ? `${t('Photo')}: ${text.slice(0, 110)}` : t('Photo'))
    : text.slice(0, 140)
);

export const HomeReunion = ({ friendship, userId, socialState, onOpenFriend, onAction }) => {
  const { t } = useLanguage();
  const { partner } = getContractSides(friendship, userId);
  const scopeId = friendship._id || friendship.id;
  const latest = socialState?.lastMessage;
  const unseen = socialState?.unseenActivity?.find(item => item.type === 'MESSAGE');
  const complete = friendship.season?.status === 'COMPLETE';
  const senderId = latest
    ? (latest.senderId || (latest.mine ? userId : (partner?._id || partner?.id)))
    : null;
  const [e2eeTick, setE2eeTick] = useState(0);
  const [decryptedText, setDecryptedText] = useState(() => (
    latest?.e2ee ? peekDecryptedEnvelope({ scopeId, senderId, envelope: latest.e2ee }) : null
  ));

  useEffect(() => {
    const onChange = () => setE2eeTick((n) => n + 1);
    window.addEventListener('hakoware-e2ee-change', onChange);
    return () => window.removeEventListener('hakoware-e2ee-change', onChange);
  }, []);

  useEffect(() => {
    let active = true;
    if (!latest?.e2ee) {
      setDecryptedText(null);
      return undefined;
    }
    const cached = peekDecryptedEnvelope({ scopeId, senderId, envelope: latest.e2ee });
    if (cached) {
      setDecryptedText(cached);
      return undefined;
    }
    void decryptEnvelope({
      userId,
      scopeId,
      senderId,
      envelope: latest.e2ee
    }).then((res) => {
      if (!active) return;
      setDecryptedText(res.ok && res.text ? res.text : null);
    });
    return () => { active = false; };
  }, [latest?.id, latest?.e2ee, latest?.e2ee?.ct, scopeId, senderId, userId, e2eeTick]);

  const displayText = latest
    ? (latest.e2ee
      ? (decryptedText ? formatPreview(decryptedText, latest.kind, t) : (latest.kind === 'IMAGE' ? t('Photo') : t('Encrypted message')))
      : latest.text)
    : '';
  const open = () => complete && !unseen ? onAction('RECAP', friendship) : onOpenFriend(friendship, { focusEventId: unseen?.id });
  return <div className="home-reunion">
    <DuoIdentity friendship={friendship} userId={userId} variant="hero">
      {latest ? <div className="home-reunion-preview"><span className="home-reunion-label"><MessageCircle size={14} aria-hidden="true" />{latest.mine ? t('Your last message') : t('{name} said', { name: partner?.displayName || t('Your friend') })}</span><blockquote>{displayText}</blockquote></div> : <p className="home-reunion-note">{complete ? t('A season worth looking back on.') : t('A little space for the two of you.')}</p>}
      <button className="home-reunion-action" type="button" onClick={open}>{unseen ? t('Read & reply') : complete ? t('Relive your season') : t('Pick up the conversation')}</button>
      {complete && unseen && <button className="home-reunion-recap" type="button" onClick={() => onAction('RECAP', friendship)}>{t('See season recap')}</button>}
    </DuoIdentity>
  </div>;
};
