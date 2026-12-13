import { useEffect, useState } from 'react';
import { Check, Clock3, MessageCircle } from 'lucide-react';
import { getNextMove } from '../../lib/nextMove';
import { useLanguage } from '../../i18n/LanguageContext';
import './NextMove.css';

export const NextMove = ({ friendships, userId, socialContracts, onOpenFriend, onAction, firstOnly = false, handledContractId }) => {
  const { lang, t } = useLanguage();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  const move = getNextMove(friendships, userId, socialContracts, now, handledContractId);
  if (!move || (move.kind === 'first') !== firstOnly) return null;
  const name = move.partner?.username ? `@${move.partner.username}` : move.partner?.displayName || t('Your friend');
  const date = move.kind === 'later' ? new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(move.at)) : null;
  const content = {
    first: { label: t('Your first shared win'), title: move.ownDone ? t('You showed up. Their move is next.') : move.partnerDone ? t('{name} made the first move.', { name }) : t('Two check-ins. One Duo.'), copy: move.ownDone ? t('Keep the conversation going while you wait for their check-in.') : t('A valid check-in from each of you starts your shared story.'), action: move.ownDone ? t('Keep talking') : t('Make your first move') },
    reply: { label: t('Pick up the conversation'), title: t('{name} left you a message.', { name }), copy: t('Open their message and carry on where you left off.'), action: t('Read & reply') },
    recap: { label: t('Your season, together'), title: t('See what you built with {name}.', { name }), copy: t('Your recap is ready. Relive the season, then decide whether to run it back.'), action: t('See your recap') },
    moment: { label: t('Something to share'), title: t('A moment with {name} is waiting.', { name }), copy: t('Open your friend space to see what’s up.'), action: t('Open your moment') },
    ready: { label: t('Make a little time'), title: t('Your next check-in with {name} is ready.', { name }), copy: t('Say hello, share a small win, or ask how their day went.'), action: t('Open your friend space') },
    later: { label: t('A rhythm you can keep'), title: t('Next check-in · {date}', { date }), copy: t('Your check-in with {name} is in. You can keep chatting anytime; the next check-in window opens then.', { name }), action: t('Keep talking') },
  }[move.kind];
  const open = () => move.kind === 'recap' ? onAction('RECAP', move.contract) : onOpenFriend(move.contract, { focusEventId: move.eventId });
  return <section className={`next-move ${firstOnly ? 'is-first' : ''}`} aria-label={content.label}>
    <div className="next-move-copy"><span className="next-move-label">{content.label}</span><h2>{content.title}</h2><p>{content.copy}</p></div>
    {firstOnly && <div className="next-move-progress" aria-label={`${Number(move.ownDone) + Number(move.partnerDone)} of 2 first check-ins complete`}>
      <span className={move.ownDone ? 'done' : ''}>{move.ownDone ? <Check size={15} /> : <MessageCircle size={15} />} {t('You')}</span>
      <span className={move.partnerDone ? 'done' : ''}>{move.partnerDone ? <Check size={15} /> : <Clock3 size={15} />} {t('Your friend')}</span>
    </div>}
    <button type="button" className="next-move-action" onClick={open}>{content.action}</button>
  </section>;
};
