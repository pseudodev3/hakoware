import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, EyeOff, LoaderCircle, MessageCircle, Reply, Send, Sparkles, Swords, UserCheck, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { UserAvatar } from '../../shared/components/UserAvatar';
import { people, connectionAction, seeConnection } from '../../services/peopleService';
import { ChatMessageText } from '../../shared/components/ChatMessageText';
import { PersonActions } from './PersonActions';
import { formatPresenceStatus } from '../../lib/chatPresence';
import { useLanguage } from '../../i18n/LanguageContext';

export const Connections = ({ connectionId, onNavigate, onAddFriend }) => {
  const { user } = useAuth(), userId = String(user._id || user.id || user.uid);
  const { lang, t } = useLanguage();
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [text, setText] = useState(''), [older, setOlder] = useState(false);
  const [revealedConnection, setRevealedConnection] = useState(null);
  const [presence, setPresence] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [jumpHighlightId, setJumpHighlightId] = useState(null);
  const [pendingMessages, setPendingMessages] = useState([]);
  const alive = useRef(false), sequence = useRef(0), busyRef = useRef(false), context = useRef(''), messages = useRef(null), acknowledged = useRef('');
  const latestConnectionRef = useRef(null), sendQueueRef = useRef([]), drainingRef = useRef(false);
  const composerRef = useRef(null), typingActiveRef = useRef(false), lastTypingPingRef = useRef(0), typingStopTimerRef = useRef(null), prevPartnerTypingRef = useRef(false), jumpTimerRef = useRef(null);
  useEffect(() => () => { if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current); }, []);
  const acknowledge = useCallback(connection => {
    const key = `${connection.id}:${connection.revision}`;
    if (acknowledged.current === key) return;
    acknowledged.current = key; void seeConnection(connection).catch(() => { if (acknowledged.current === key) acknowledged.current = ''; });
  }, []);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const result = await (connectionId ? people.chat(connectionId) : people.connections());
      if (!alive.current || request !== sequence.current) return;
      if (connectionId) {
        latestConnectionRef.current = result.connection;
        setData(current => ({ ...result, messages: [...(current?.messages || []).filter(value => value.sequence < (result.messages[0]?.sequence || Infinity)), ...result.messages], next: current?.messages?.length > 30 ? current.next : result.next }));
        if (result.presence) {
          prevPartnerTypingRef.current = Boolean(result.presence.typing);
          setPresence(result.presence);
        }
        acknowledge(result.connection);
      } else setData(result);
      setError('');
    } catch (err) { if (alive.current && request === sequence.current) { setError(err.message); if ([403, 404].includes(err.status)) setData(null); } }
  }, [connectionId, acknowledge]);
  useEffect(() => {
    alive.current = true; context.current = `${userId}:${connectionId || 'list'}`; busyRef.current = false; setBusy(false); setData(null); setText(''); setError(''); setPresence(null); setReplyTo(null); setPendingMessages([]); sendQueueRef.current = []; drainingRef.current = false; latestConnectionRef.current = null; acknowledged.current = ''; void load();
    const visible = () => { if (document.visibilityState === 'visible' && !busyRef.current && !drainingRef.current) void load(); };
    const onIncoming = (event) => { if (connectionId && event.detail?.connectionId === connectionId && !drainingRef.current) void load(); };
    const interval = setInterval(visible, connectionId ? 5000 : 30000);
    window.addEventListener('focus', visible); document.addEventListener('visibilitychange', visible); window.addEventListener('hakoware-incoming-message', onIncoming);
    return () => { alive.current = false; sequence.current += 1; clearInterval(interval); window.removeEventListener('focus', visible); document.removeEventListener('visibilitychange', visible); window.removeEventListener('hakoware-incoming-message', onIncoming); };
  }, [userId, connectionId, load]);
  const sendPresencePing = useCallback((isTyping) => {
    if (!alive.current || !connectionId) return;
    void people.presence(connectionId, isTyping).then((res) => {
      if (!alive.current || !res?.presence) return;
      const wasTyping = prevPartnerTypingRef.current;
      prevPartnerTypingRef.current = Boolean(res.presence.typing);
      setPresence(res.presence);
      if (wasTyping && !res.presence.typing && !busyRef.current) void load();
    }).catch(() => {});
  }, [connectionId, load]);
  const stopTypingNow = useCallback(() => {
    if (typingStopTimerRef.current) { clearTimeout(typingStopTimerRef.current); typingStopTimerRef.current = null; }
    if (typingActiveRef.current) { typingActiveRef.current = false; sendPresencePing(false); }
  }, [sendPresencePing]);
  const signalTyping = useCallback((nextValue) => {
    if (!connectionId) return;
    if (nextValue.trim().length > 0) {
      if (typingStopTimerRef.current) clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = setTimeout(() => {
        typingStopTimerRef.current = null;
        if (typingActiveRef.current) { typingActiveRef.current = false; sendPresencePing(false); }
      }, 3200);
      const now = Date.now();
      if (!typingActiveRef.current || now - lastTypingPingRef.current > 2200) {
        typingActiveRef.current = true;
        lastTypingPingRef.current = now;
        sendPresencePing(true);
      }
    } else stopTypingNow();
  }, [connectionId, sendPresencePing, stopTypingNow]);
  useEffect(() => {
    if (!connectionId || !data?.connection) return undefined;
    const tick = () => { if (document.visibilityState === 'visible') sendPresencePing(typingActiveRef.current); };
    const timer = setInterval(tick, 3000);
    return () => {
      clearInterval(timer);
      if (typingStopTimerRef.current) { clearTimeout(typingStopTimerRef.current); typingStopTimerRef.current = null; }
      if (typingActiveRef.current) { typingActiveRef.current = false; void people.presence(connectionId, false).catch(() => {}); }
    };
  }, [connectionId, data?.connection, sendPresencePing]);
  const nearBottom = useRef(true);
  const followPreview = useCallback(() => { if (nearBottom.current && messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, []);
  useLayoutEffect(followPreview, [data?.messages, pendingMessages, presence?.typing, replyTo, followPreview]);
  const hasChat = Boolean(connectionId && data?.connection);
  useEffect(() => { if (hasChat && messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [hasChat]);
  const startReply = (message) => {
    setReplyTo({
      id: message.id,
      fromMe: Boolean(message.fromMe),
      actorName: message.fromMe ? t('You') : (data?.connection?.partner?.displayName || t('Connected')),
      text: String(message.text || '').replace(/\s+/g, ' ').trim().slice(0, 140)
    });
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const jumpToMessage = (targetId) => {
    if (!targetId || !messages.current) return;
    const node = Array.from(messages.current.querySelectorAll('[data-conn-message]')).find(el => el.dataset.connMessage === targetId);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setJumpHighlightId(targetId);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(() => setJumpHighlightId(null), 1400);
  };
  const drainMessageQueue = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;
    const requestContext = context.current;
    let anySucceeded = false;
    try {
      while (sendQueueRef.current.length > 0 && alive.current && requestContext === context.current) {
        const job = sendQueueRef.current.shift();
        const conn = latestConnectionRef.current || data?.connection;
        if (!conn) break;
        try {
          const values = { text: job.text, ...(job.replyToId ? { replyToId: job.replyToId } : {}) };
          const updated = await connectionAction(userId, conn, 'MESSAGE', values);
          if (!alive.current || requestContext !== context.current) break;
          latestConnectionRef.current = updated || conn;
          anySucceeded = true;
          const result = await people.chat(connectionId);
          if (alive.current && requestContext === context.current) {
            latestConnectionRef.current = result.connection;
            setData(current => ({
              ...result,
              messages: [...(current?.messages || []).filter(value => value.sequence < (result.messages[0]?.sequence || Infinity)), ...result.messages],
              next: current?.messages?.length > 30 ? current.next : result.next
            }));
            setPendingMessages(prev => prev.filter(item => item.id !== job.id));
            acknowledge(result.connection);
          }
        } catch (err) {
          if (!alive.current || requestContext !== context.current) break;
          if (err.status === 409) {
            await load();
            if (alive.current && requestContext === context.current && !job.retriedConflict) {
              sendQueueRef.current.unshift({ ...job, retriedConflict: true });
              continue;
            }
          }
          setPendingMessages(prev => prev.map(item => (
            item.id === job.id ? { ...item, status: 'FAILED', error: err.message } : item
          )));
        }
      }
    } finally {
      drainingRef.current = false;
      if (anySucceeded && alive.current && requestContext === context.current) {
        requestAnimationFrame(() => { if (messages.current && nearBottom.current) messages.current.scrollTop = messages.current.scrollHeight; });
      }
    }
  }, [userId, connectionId, data?.connection, acknowledge, load]);
  const enqueueMessage = (rawText = text, explicitReply = replyTo) => {
    const clean = rawText.trim();
    if (!clean || !data?.connection) return;
    stopTypingNow();
    const id = `pending:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const optimistic = {
      id,
      fromMe: true,
      text: clean,
      replyTo: explicitReply || null,
      createdAt: new Date().toISOString(),
      status: 'SENDING'
    };
    setText('');
    setReplyTo(null);
    setError('');
    nearBottom.current = true;
    setPendingMessages(prev => [...prev, optimistic]);
    sendQueueRef.current.push({ id, text: clean, replyToId: explicitReply?.id || null });
    void drainMessageQueue();
    requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
  };
  const retryPendingConnMessage = (entry) => {
    if (!entry?.id || entry.status === 'SENDING') return;
    setPendingMessages(prev => prev.map(item => (item.id === entry.id ? { ...item, status: 'SENDING', error: '' } : item)));
    sendQueueRef.current.push({ id: entry.id, text: entry.text, replyToId: entry.replyTo?.id || null });
    void drainMessageQueue();
  };
  const act = async (connection, action) => {
    if (busyRef.current) return; const requestContext = context.current;
    busyRef.current = true; setBusy(true); setError(''); sequence.current += 1;
    try {
      const updated = await connectionAction(userId, connection, action, {});
      if (!alive.current || requestContext !== context.current) return;
      if (action === 'ACCEPT' && updated?.status === 'CONNECTED' && !updated?.partner?.masked) {
        setRevealedConnection(updated);
      }
      await load();
    } catch (err) { if (alive.current && requestContext === context.current) { if (err.status === 409) await load(); setError(err.message); } }
    finally { if (requestContext === context.current) { busyRef.current = false; if (alive.current) setBusy(false); } }
  };
  const loadOlder = async () => {
    if (older || !data?.next) return; setOlder(true); const requestContext = context.current, cursor = data.next;
    const oldHeight = messages.current?.scrollHeight || 0; nearBottom.current = false;
    try { const result = await people.chat(connectionId, cursor); if (alive.current && requestContext === context.current) { setData(current => ({ ...current, next: result.next, messages: [...result.messages.filter(value => !current.messages.some(existing => existing.id === value.id)), ...current.messages] })); requestAnimationFrame(() => { if (messages.current) messages.current.scrollTop += messages.current.scrollHeight - oldHeight; }); } }
    catch (err) { if (alive.current && requestContext === context.current) setError(err.message); }
    finally { if (alive.current && requestContext === context.current) setOlder(false); }
  };
  const presenceStatus = formatPresenceStatus(presence, t);
  if (connectionId) return <section className="connection-chat" aria-label={t('Connections')}>
    <header className="connection-chat-header">
      <button type="button" className="people-more" aria-label={t('Back')} onClick={() => onNavigate('contracts', { section: 'connections' })}><ArrowLeft size={20} /></button>
      {data?.connection && <>
        <span className="connection-avatar-wrap">
          <UserAvatar person={data.connection.partner} size="sm" decorative />
          {(presence?.online || presence?.typing) && <span className="connection-presence-dot" aria-hidden="true" />}
        </span>
        <div>
          <h1>{data.connection.partner.displayName}</h1>
          <p>
            {presenceStatus ? (
              <span className={`connection-presence-status is-${presenceStatus.state}`}>
                {(presenceStatus.state === 'online' || presenceStatus.state === 'typing') && <i aria-hidden="true" />}
                {presenceStatus.label}
              </span>
            ) : (
              data.connection.partner.username ? `@${data.connection.partner.username}` : t('Connected')
            )}
          </p>
        </div>
        <PersonActions person={data.connection.partner} connectionId={data.connection.id} onBlocked={() => onNavigate('contracts', { section: 'connections' })} />
      </>}
    </header>
    {error && <div role="alert" className="people-error"><p>{error}</p><button type="button" onClick={() => void load()}>{t('Retry')}</button></div>}
    {!data && !error && <p role="status">{t('Opening your conversation…')}</p>}
    {data?.connection && <>
      <div className="connection-chat-tools">
        <button type="button" className="people-text-button" onClick={() => onNavigate('arena', { section: 'duels', duelId: data.connection.id })}><Swords size={16} />{t('Card duel')}</button>
        <button type="button" className="people-text-button" onClick={() => onAddFriend(data.connection.partner)}>{t('Start a Duo')}</button>
      </div>
      <div className="connection-messages" ref={messages} onScroll={() => { const list = messages.current; nearBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 100; }} role="log" aria-label="Messages" aria-live="polite" aria-relevant="additions text">
        {data.next && <button type="button" className="people-text-button" disabled={older} onClick={() => void loadOlder()}>{older ? t('Loading…') : t('Earlier messages')}</button>}
        {!data.messages.length && <div className="people-empty"><MessageCircle size={27} /><h2>{t('You’re connected.')}</h2><p>{t('Say hello. No feeds, no daily pressure until you choose a Duo.')}</p></div>}
        {data.messages.map(message => (
          <div key={message.id} className={`connection-message-row ${message.fromMe ? 'from-me' : ''}`}>
            <div data-conn-message={message.id} className={`connection-message ${message.fromMe ? 'from-me' : ''} ${jumpHighlightId === message.id ? 'is-jump-highlight' : ''}`}>
              {message.replyTo?.id && (
                <button type="button" className="connection-reply-quote" aria-label={t('Jump to replied message')} onClick={() => jumpToMessage(message.replyTo.id)}>
                  <strong>{message.replyTo.fromMe ? t('You') : message.replyTo.actorName}</strong>
                  <span>{message.replyTo.text}</span>
                </button>
              )}
              <ChatMessageText text={message.text} kind="connection" messageId={message.id} onLayout={followPreview} />
              <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : undefined, { hour: 'numeric', minute: '2-digit' })}</time>
            </div>
            <button type="button" className="connection-reply-btn" aria-label={t('Reply to message')} title={t('Reply')} onClick={() => startReply(message)}>
              <Reply size={14} />
            </button>
          </div>
        ))}
        {pendingMessages.map(pending => (
          <div key={pending.id} className="connection-message-row from-me">
            <div className={`connection-message from-me is-pending ${pending.status === 'FAILED' ? 'is-failed' : ''}`}>
              {pending.replyTo?.id && (
                <div className="connection-reply-quote">
                  <strong>{pending.replyTo.fromMe ? t('You') : pending.replyTo.actorName}</strong>
                  <span>{pending.replyTo.text}</span>
                </div>
              )}
              <p>{pending.text}</p>
              <time>{pending.status === 'SENDING' ? t('Sending') : t('Delivery unconfirmed')}</time>
              {pending.status === 'FAILED' && (
                <button type="button" className="connection-retry-btn" onClick={() => retryPendingConnMessage(pending)}>{t('Retry message')}</button>
              )}
            </div>
          </div>
        ))}
        {presence?.typing && (
          <div className="connection-typing-row" role="status" aria-live="polite">
            <div className="connection-typing-bubble">
              <span className="connection-typing-dots" aria-hidden="true"><i /><i /><i /></span>
              <span className="people-sr-only">{t('{name} is typing…', { name: data.connection.partner.displayName })}</span>
            </div>
          </div>
        )}
      </div>
      {replyTo && (
        <div className="connection-reply-banner" role="region" aria-label={t('Replying to {name}', { name: replyTo.actorName })}>
          <div className="connection-reply-banner-copy">
            <strong>{t('Replying to {name}', { name: replyTo.actorName })}</strong>
            <span>{replyTo.text}</span>
          </div>
          <button type="button" className="connection-reply-banner-close" aria-label={t('Cancel reply')} onClick={() => setReplyTo(null)}>
            <X size={15} />
          </button>
        </div>
      )}
      <form className="connection-composer" onSubmit={event => { event.preventDefault(); enqueueMessage(); }}>
        <textarea ref={composerRef} aria-label={t('Write to {name}…', { name: data.connection.partner.displayName })} placeholder={t('Write to {name}…', { name: data.connection.partner.displayName })} rows={1} maxLength={1000} value={text} onChange={event => { const nextVal = event.target.value; setText(nextVal); signalTyping(nextVal); }} onBlur={stopTypingNow} onKeyDown={event => { if (event.key === 'Escape') setReplyTo(null); if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing && event.keyCode !== 229) { event.preventDefault(); enqueueMessage(); } }} />
        <button type="submit" className="connection-compose-send" aria-label={t('Send message')} disabled={!text.trim()}><Send size={17} /></button>
      </form>
      <p className="people-note connection-note">{t('A Duo adds a shared rhythm only when you both accept it.')}</p>
    </>}
  </section>;
  const connections = data?.connections || [], pending = connections.filter(value => value.status === 'PENDING'), accepted = connections.filter(value => value.status === 'CONNECTED');
  return <section className="people-connections">
    <div className="people-intro">
      <h1>{t('Connections')}</h1>
      <p>{t('People you’ve met through play. Identities stay veiled until you both choose to stay in touch.')}</p>
    </div>
    {revealedConnection && (
      <aside className="unmask-reveal-card is-banner" aria-live="polite">
        <div className="unmask-card-head">
          <UserAvatar person={revealedConnection.partner} size="md" decorative />
          <div className="unmask-card-identity">
            <span className="quiet-identity-badge is-revealed">
              <Sparkles size={12} aria-hidden="true" />
              <span>{t('Identities revealed')}</span>
            </span>
            <h2>{revealedConnection.partner.displayName}</h2>
            <p className="unmask-card-sub">
              {revealedConnection.partner.maskName || t('Connected')}
              {revealedConnection.partner.username ? ` · @${revealedConnection.partner.username}` : ''}
            </p>
          </div>
          <button type="button" className="people-more" aria-label={t('Close')} onClick={() => setRevealedConnection(null)}>
            <X size={18} />
          </button>
        </div>
        <div className="duel-connection-actions">
          <button
            type="button"
            className="people-primary"
            onClick={() => {
              const id = revealedConnection.id;
              setRevealedConnection(null);
              onNavigate('contracts', { section: 'connections', connectionId: id });
            }}
          >
            <MessageCircle size={15} />
            <span>{t('Open conversation')}</span>
          </button>
        </div>
      </aside>
    )}
    {error && <div role="alert" className="people-error"><p>{error}</p><button type="button" onClick={() => void load()}>{t('Try again')}</button></div>}
    {!data && !error && <p role="status">{t('Loading…')}</p>}
    {pending.length > 0 && (
      <section className="people-connection-list">
        <h2>{t('Invitations')}</h2>
        {pending.map(connection => (
          <article className="people-connection-row" key={connection.id}>
            <UserAvatar person={connection.partner} size="sm" decorative />
            <div>
              <strong>{connection.partner.displayName}</strong>
              <small className="people-connection-status">
                {connection.partner.masked && <EyeOff size={12} aria-hidden="true" />}
                <span>
                  {connection.requestedByMe
                    ? t('Waiting for them to accept & reveal')
                    : t('Wants to stay in touch. Accept to reveal identities')}
                </span>
              </small>
            </div>
            {connection.requestedByMe ? (
              <button type="button" className="people-pill-button" disabled={busy} onClick={() => void act(connection, 'CANCEL')}>{t('Cancel')}</button>
            ) : (
              <div className="people-invite-actions">
                <button
                  type="button"
                  className="people-pill-button is-primary"
                  disabled={busy}
                  onClick={() => void act(connection, 'ACCEPT')}
                >
                  <UserCheck size={15} />
                  <span>{t('Accept & reveal')}</span>
                </button>
                <button
                  type="button"
                  className="people-more"
                  disabled={busy}
                  aria-label={t('Decline')}
                  onClick={() => void act(connection, 'DECLINE')}
                >
                  <X size={18} />
                </button>
              </div>
            )}
            <PersonActions person={connection.partner} connectionId={connection.id} onBlocked={() => void load()} />
          </article>
        ))}
      </section>
    )}
    <section className="people-connection-list">
      <h2>{t('Conversations')}</h2>
      {accepted.map(connection => (
        <article className="people-connection-row" key={connection.id}>
          <button type="button" className="people-connection-open" onClick={() => onNavigate('contracts', { section: 'connections', connectionId: connection.id })}>
            <UserAvatar person={connection.partner} size="sm" decorative />
            <span className="people-connection-copy">
              <strong>{connection.partner.displayName}</strong>
              <small>{connection.partner.username ? `@${connection.partner.username}` : t('Connected')}</small>
            </span>
            <MessageCircle size={20} />
          </button>
          <PersonActions person={connection.partner} connectionId={connection.id} onBlocked={() => void load()} />
        </article>
      ))}
      {data && !accepted.length && (
        <div className="people-empty">
          <p>{t('Play a veiled round at an open table, then reveal identities afterward if you both click.')}</p>
          <button type="button" className="people-pill-button is-primary" onClick={() => onNavigate('arena', { section: 'duels' })}>{t('Play someone new')}</button>
        </div>
      )}
    </section>
  </section>;
};
