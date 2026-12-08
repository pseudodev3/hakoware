import React, { useEffect, useState } from 'react';
import { resolveApiMediaUrl } from '../../lib/api';
import { COSMETIC_FRAMES } from '../../lib/cosmetics';
import { MaskedSigil, sigilToneFor } from './MaskedSigil';
import './UserAvatar.css';

const initialFor = (person) => (
  person?.displayName?.[0]?.toUpperCase()
  || person?.username?.[0]?.toUpperCase()
  || '?'
);

export const UserAvatar = ({
  person,
  className = '',
  size = 'md',
  alt,
  decorative = false
}) => {
  const isMasked = Boolean(person?.masked);
  const src = isMasked ? null : resolveApiMediaUrl(person?.avatar);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  const label = alt ?? (person?.displayName || person?.username || 'User');
  const frame = !isMasked && ['linked', 'orbit', 'crown', ...COSMETIC_FRAMES.map(frame => frame.id)].includes(person?.avatarFrame) ? person.avatarFrame : 'plain';
  const toneClass = isMasked ? `user-avatar-masked ${sigilToneFor(person?.maskSeed || person?.displayName)}` : '';

  return (
    <span
      className={`user-avatar user-avatar-${size} avatar-frame-${frame} ${toneClass} ${className}`.trim()}
      aria-hidden={decorative ? 'true' : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
    >
      {isMasked ? (
        <MaskedSigil seed={person?.maskSeed || person?.displayName} />
      ) : src && !failed ? (
        <img
          src={src}
          alt=""
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{initialFor(person)}</span>
      )}
    </span>
  );
};
