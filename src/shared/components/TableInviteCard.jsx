import React, { useMemo, useState } from 'react';
import { Check, Copy, Link2, QrCode, Share2 } from 'lucide-react';
import { encode } from 'uqr';
import { shareHakoware } from '../../lib/share';
import { useLanguage } from '../../i18n/LanguageContext';
import './TableInviteCard.css';

const QrMatrixSvg = ({ value, size = 168 }) => {
  const qr = useMemo(() => {
    try {
      return encode(value, { ecc: 'M', border: 2 });
    } catch {
      return null;
    }
  }, [value]);

  if (!qr?.data?.length) return null;
  const cells = qr.data.length;
  return (
    <svg
      className="table-invite-qr-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${cells} ${cells}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={value}
    >
      <rect width={cells} height={cells} fill="#FAF8F4" />
      {qr.data.map((row, y) => row.map((on, x) => (
        on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#141210" /> : null
      )))}
    </svg>
  );
};

export const TableInviteCard = ({ username, displayName, showToast, compact = false }) => {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  if (!username) return null;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://hakoware.xyz';
  const inviteUrl = `${origin}/?invite=${encodeURIComponent(username)}`;
  const shortUrl = `${origin.replace(/^https?:\/\//, '')}/?invite=${username}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      showToast?.(t('Table invite link copied.'), 'SUCCESS');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast?.(t('Could not copy the invite link'), 'ERROR');
    }
  };

  const shareLink = async () => {
    const result = await shareHakoware({
      source: 'INVITE',
      title: t('Join my Hakoware table'),
      text: t('{name} saved a seat for you at their Hakoware table.', { name: displayName || `@${username}` }),
      url: inviteUrl
    });
    if (result.cancelled) return;
    if (result.success && result.method === 'CLIPBOARD') {
      setCopied(true);
      showToast?.(t('Table invite link copied.'), 'SUCCESS');
      setTimeout(() => setCopied(false), 1800);
    } else if (!result.success) {
      showToast?.(result.error || t('Could not share the invite'), 'ERROR');
    }
  };

  return (
    <div className={`table-invite-card ${compact ? 'is-compact' : ''}`}>
      <div className="table-invite-head">
        <span className="table-invite-kicker">
          <Link2 size={14} aria-hidden="true" />
          <span>{t('Your personal table link')}</span>
        </span>
        <p>{t('Send this link or QR code. When your friend joins, they land right inside a Duo chat with you.')}</p>
      </div>

      <div className="table-invite-bar">
        <button type="button" className="table-invite-url" onClick={() => void copyLink()} title={inviteUrl}>
          <span>{shortUrl}</span>
          {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        </button>
        <button type="button" className="table-invite-action is-primary" onClick={() => void shareLink()}>
          <Share2 size={14} aria-hidden="true" />
          <span>{t('Share')}</span>
        </button>
        <button
          type="button"
          className={`table-invite-action ${showQr ? 'is-active' : ''}`}
          aria-pressed={showQr}
          aria-label={t('Toggle QR code')}
          onClick={() => setShowQr((v) => !v)}
        >
          <QrCode size={15} aria-hidden="true" />
          <span>{t('QR')}</span>
        </button>
      </div>

      {showQr && (
        <div className="table-invite-qr-panel">
          <div className="table-invite-qr-frame">
            <QrMatrixSvg value={inviteUrl} size={172} />
          </div>
          <small>{t('Have your friend scan this camera-to-screen to sit down at your table.')}</small>
        </div>
      )}
    </div>
  );
};
