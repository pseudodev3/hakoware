import React from 'react';
import { Bookmark, Check, LockOpen, MessageCircle } from 'lucide-react';
import { UserAvatar } from '../../../shared/components/UserAvatar';
import { canCheckin, friendSummary, getContractSides } from '../contractState';
import './FriendCard.css';
import './DuoCare.css';
import { duoStyle } from '../../../lib/duoIdentity';
import { DuoCover } from '../../../shared/components/DuoIdentity';

const timestamp = (value) => {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};

const activityTime = (value) => {
  const time = timestamp(value);
  if (time === null) return null;
  const age = Math.max(0, Date.now() - time);
  if (age < 60000) return 'now';
  if (age < 3600000) return `${Math.floor(age / 60000)}m`;
  if (age < 86400000) return `${Math.floor(age / 3600000)}h`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(time);
};

export const FriendCard = ({ friendship, currentUserId, socialState, socialStatus = 'ready', onOpen, onAction }) => {
  const { partner, ownPerspective } = getContractSides(friendship, currentUserId);
  const name = partner?.displayName || 'Your friend';
  const summary = friendSummary(friendship, currentUserId);
  const available = canCheckin(friendship, currentUserId);
  const id = friendship._id || friendship.id;
  const latest = socialState?.lastMessage;
  const activity = socialState?.recentActivity?.[0];
  // Check-ins stay in the contract strip; a newer one should not bury a reply.
  const preview = latest ? `${latest.mine ? 'You: ' : ''}${latest.text}` : activity?.text || (socialStatus === 'loading' ? 'Opening your conversation…' : socialStatus === 'error' ? 'Open your conversation.' : 'Send the first message.');
  const previewAt = latest?.createdAt || activity?.createdAt;
  const time = activityTime(previewAt);
  const unread = socialState?.unseenActivity?.length || 0;
  const moment = socialState?.moment;
  const momentLabel = moment?.type === 'SPLIT_DECISION' ? 'Split Decision' : moment?.type === 'DOUBLE_DARE' ? 'Double Dare' : 'Hot Seat';
  const shared = socialState?.firstMutualCheckin;
  const story = friendship.story;
  const hasStoryPills = Boolean(story && (story.daysTogether > 1 || story.keepsakeCount > 0 || story.readyCapsuleCount > 0));
  const checkinLabel = available ? 'Check in' : friendship.status === 'ACTIVE' && ownPerspective ? 'Checked in' : 'Unavailable';
  return (
    <article
      className={`friend-card ${summary.tone} ${unread ? 'has-new' : ''}`}
      aria-label={`Friend space with ${name}`}
      style={duoStyle(friendship)}
    >
      <div className="friend-card-surface">
      <DuoCover cover={friendship.identity?.cover} className="friend-card-cover" />
      <div className="friend-card-main">
      <button
        type="button"
        id={`friend-open-${id}`}
        className="friend-card-open"
        aria-label={`Open conversation with ${name}`}
        aria-describedby={`friend-preview-${id}${unread ? ` friend-updates-${id}` : ''}`}
        onClick={() => onOpen(friendship)}
      >
        <UserAvatar person={partner} size="lg" decorative />
        <span className="friend-card-copy">
          {friendship.identity?.name && <span className="friend-card-duo-name">{friendship.identity.name}</span>}
          {unread > 0 && <span id={`friend-updates-${id}`} className="friend-card-unread">New updates</span>}
          <span className="friend-card-identity">
            <strong>{name}</strong>
            {time && <time className="friend-card-time" dateTime={new Date(previewAt).toISOString()}>{time}</time>}
          </span>
          <span className="friend-card-preview-line">
            <span id={`friend-preview-${id}`} className={`friend-card-preview ${!latest && !activity ? 'is-empty' : ''}`}>
              {preview}
            </span>
          </span>
          {hasStoryPills && (
            <span className="friend-card-story-pills">
              {story.daysTogether > 1 && <span className="friend-story-pill">Day {story.daysTogether}</span>}
              {story.keepsakeCount > 0 && (
                <span className="friend-story-pill">
                  <Bookmark size={11} aria-hidden="true" />
                  {story.keepsakeCount} keepsake{story.keepsakeCount === 1 ? '' : 's'}
                </span>
              )}
              {story.readyCapsuleCount > 0 && (
                <span className="friend-story-pill is-ready">
                  <LockOpen size={11} aria-hidden="true" />
                  {story.readyCapsuleCount} sealed note{story.readyCapsuleCount === 1 ? '' : 's'} ready
                </span>
              )}
            </span>
          )}
        </span>
      </button>
      <div className="friend-card-footer">
        <div className="friend-card-contract">
          <span className="friend-card-duo">Duo <b>Lv. {friendship.duoLevel || 1}</b></span>
          <span className={`friend-card-state ${summary.tone}`}>{summary.label}</span>
        </div>
        {friendship.season?.status === 'COMPLETE' ? (
          <button
            type="button"
            className="friend-card-checkin"
            aria-label={`Open recap with ${name}`}
            onClick={() => onAction('RECAP', friendship)}
          >
            Recap
          </button>
        ) : (
          <button
            type="button"
            className="friend-card-checkin"
            disabled={!available}
            aria-label={`${checkinLabel} with ${name}`}
            onClick={() => onAction('CHECKIN', friendship)}
          >
            {checkinLabel !== 'Unavailable' && <Check size={15} strokeWidth={2} aria-hidden="true" />}
            {checkinLabel}
          </button>
        )}
      </div>
      </div>
      {(shared || moment?.status === 'OPEN') && (
        <button
          type="button"
          className="friend-card-moment"
          onClick={() => onOpen(friendship, { contract: moment?.status === 'OPEN' })}
        >
          <MessageCircle size={15} aria-hidden="true" />
          <span>
            {moment?.status === 'OPEN'
              ? `${momentLabel} · ${moment.answered ? 'Waiting on them' : 'Your turn'}`
              : 'Both showed up. Your first check-in together.'}
          </span>

        </button>
      )}
      </div>
    </article>
  );
};
