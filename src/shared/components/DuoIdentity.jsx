import { UserAvatar } from './UserAvatar';
import { duoLabel, duoStyle, normalizeDuoCover } from '../../lib/duoIdentity';
import { useLanguage } from '../../i18n/LanguageContext';
import './DuoIdentity.css';

const renderSolidCover = (cover) => {
  switch (cover) {
    case 'arch':
      return (
        <g fill="currentColor">
          <path d="M356 300V128a112 112 0 0 1 224 0v172H356Z" fillOpacity=".34" />
          <path d="M446 300V162a77 77 0 0 1 154 0v138H446Z" fillOpacity=".62" />
          <circle cx="378" cy="64" r="18" fillOpacity=".78" />
        </g>
      );
    case 'stripe':
      return (
        <g fill="currentColor">
          <polygon points="368,0 448,0 326,300 246,300" fillOpacity=".26" />
          <polygon points="468,0 554,0 432,300 346,300" fillOpacity=".48" />
          <polygon points="574,0 620,0 620,300 452,300" fillOpacity=".72" />
        </g>
      );
    case 'checker':
      return (
        <g fill="currentColor">
          <rect x="444" y="24" width="62" height="62" rx="12" fillOpacity=".30" />
          <rect x="518" y="24" width="62" height="62" rx="12" fillOpacity=".78" />
          <rect x="370" y="98" width="62" height="62" rx="12" fillOpacity=".22" />
          <rect x="444" y="98" width="62" height="62" rx="12" fillOpacity=".64" />
          <rect x="518" y="98" width="62" height="62" rx="12" fillOpacity=".36" />
          <rect x="444" y="172" width="62" height="62" rx="12" fillOpacity=".34" />
          <rect x="518" y="172" width="62" height="62" rx="12" fillOpacity=".86" />
          <rect x="370" y="172" width="62" height="62" rx="12" fillOpacity=".52" />
          <rect x="444" y="246" width="62" height="62" rx="12" fillOpacity=".70" />
        </g>
      );
    case 'terrazzo':
      return (
        <g fill="currentColor">
          <path d="M432 34c54-24 128 12 138 72 9 54-30 116-88 122-54 6-102-36-104-90-2-46 14-86 54-104Z" fillOpacity=".46" />
          <path d="M510 156c42-16 96 14 102 64 5 46-32 88-80 90-44 2-82-32-82-76 0-38 24-64 60-78Z" fillOpacity=".76" />
          <path d="M352 192c24-12 58 2 62 30 4 28-18 54-48 54-28 0-50-20-48-46 2-18 14-28 34-38Z" fillOpacity=".34" />
          <circle cx="380" cy="76" r="18" fillOpacity=".72" />
        </g>
      );
    case 'linen':
      return (
        <g fill="currentColor">
          <rect x="386" y="34" width="184" height="232" rx="22" fillOpacity=".24" />
          <circle cx="478" cy="134" r="56" fillOpacity=".72" />
          <rect x="424" y="212" width="108" height="14" rx="7" fillOpacity=".62" />
          <rect x="448" y="236" width="60" height="10" rx="5" fillOpacity=".40" />
        </g>
      );
    case 'monolith':
    default:
      return (
        <g fill="currentColor">
          <rect x="394" y="0" width="206" height="300" fillOpacity=".34" />
          <rect x="476" y="42" width="124" height="216" rx="24" fillOpacity=".66" />
          <rect x="348" y="196" width="84" height="84" rx="20" fillOpacity=".82" />
        </g>
      );
  }
};

export const DuoCover = ({ cover = 'monolith', className = '' }) => {
  const normalized = normalizeDuoCover(cover);
  return (
    <svg className={`duo-cover duo-cover-${normalized} ${className}`} viewBox="0 0 600 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      {renderSolidCover(normalized)}
    </svg>
  );
};

export const DuoIdentity = ({ friendship, userId, variant = 'card', children }) => {
  const { t } = useLanguage();
  const ownFirst = String(friendship.user1?._id || friendship.user1) === String(userId);
  const own = ownFirst ? friendship.user1 : friendship.user2;
  const partner = ownFirst ? friendship.user2 : friendship.user1;
  const partnerLabel = partner?.displayName === 'Friend' ? t('Friend') : (partner?.displayName || t('Your friend'));
  return (
    <section className={`duo-identity duo-identity-${variant}`} style={duoStyle(friendship)} aria-label={t('Your shared space')}>
      <DuoCover cover={friendship.identity?.cover} />
      <div className="duo-identity-people">
        <UserAvatar person={own} size="lg" decorative />
        <UserAvatar person={partner} size="lg" decorative />
        <span>{t('You + {name}', { name: partnerLabel })}</span>
      </div>
      <div className="duo-identity-copy">
        <span className="duo-identity-kicker">
          <span>{t('Season {count}', { count: friendship.season?.number || 1 })}</span>
          <span aria-hidden="true">·</span>
          <span>{t('Duo Lv. {level}', { level: friendship.duoLevel || 1 })}</span>
        </span>
        <h2>{duoLabel(friendship, `${own?.displayName || t('You')} + ${partnerLabel}`)}</h2>
        {children}
      </div>
    </section>
  );
};
