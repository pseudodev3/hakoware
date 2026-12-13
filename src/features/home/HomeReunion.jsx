import { MessageCircle } from 'lucide-react';
import { DuoIdentity } from '../../shared/components/DuoIdentity';
import { getContractSides } from '../friendship/contractState';
import { useLanguage } from '../../i18n/LanguageContext';
import './HomeReunion.css';

export const HomeReunion = ({ friendship, userId, socialState, onOpenFriend, onAction }) => {
  const { t } = useLanguage();
  const { partner } = getContractSides(friendship, userId);
  const latest = socialState?.lastMessage;
  const unseen = socialState?.unseenActivity?.find(item => item.type === 'MESSAGE');
  const complete = friendship.season?.status === 'COMPLETE';
  const open = () => complete && !unseen ? onAction('RECAP', friendship) : onOpenFriend(friendship, { focusEventId: unseen?.id });
  return <div className="home-reunion">
    <DuoIdentity friendship={friendship} userId={userId} variant="hero">
      {latest ? <div className="home-reunion-preview"><span className="home-reunion-label"><MessageCircle size={14} aria-hidden="true" />{latest.mine ? t('Your last message') : t('{name} said', { name: partner?.displayName || t('Your friend') })}</span><blockquote>{latest.text}</blockquote></div> : <p className="home-reunion-note">{complete ? t('A season worth looking back on.') : t('A little space for the two of you.')}</p>}
      <button className="home-reunion-action" type="button" onClick={open}>{unseen ? t('Read & reply') : complete ? t('Relive your season') : t('Pick up the conversation')}</button>
      {complete && unseen && <button className="home-reunion-recap" type="button" onClick={() => onAction('RECAP', friendship)}>{t('See season recap')}</button>}
    </DuoIdentity>
  </div>;
};
