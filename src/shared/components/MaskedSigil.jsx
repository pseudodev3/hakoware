import React from 'react';

const hashSeed = (seed) => {
  const input = String(seed || 'hakoware');
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const sigilToneFor = (seed) => `sigil-tone-${hashSeed(seed) % 6}`;

export const MaskedSigil = ({ seed }) => {
  const hash = hashSeed(seed);
  const motif = (hash >>> 4) % 6;
  const rotate = ((hash >>> 8) % 4) * 90;

  return (
    <svg
      className="masked-sigil"
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g transform={`rotate(${rotate} 18 18)`} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {motif === 0 && (
          <>
            <circle cx="18" cy="18" r="10.5" opacity="0.55" />
            <circle cx="18" cy="18" r="5" />
            <line x1="18" y1="5" x2="18" y2="11" opacity="0.7" />
            <circle cx="18" cy="18" r="1.4" fill="currentColor" stroke="none" />
          </>
        )}
        {motif === 1 && (
          <>
            <rect x="10.5" y="10.5" width="15" height="15" rx="2" transform="rotate(45 18 18)" opacity="0.65" />
            <circle cx="18" cy="18" r="4.5" />
            <circle cx="18" cy="18" r="1.3" fill="currentColor" stroke="none" />
          </>
        )}
        {motif === 2 && (
          <>
            <path d="M10 25V16a8 8 0 0 1 16 0v9" opacity="0.75" />
            <line x1="8" y1="25" x2="28" y2="25" opacity="0.5" />
            <circle cx="18" cy="16" r="3.2" />
          </>
        )}
        {motif === 3 && (
          <>
            <circle cx="14.5" cy="18" r="7" opacity="0.65" />
            <circle cx="21.5" cy="18" r="7" opacity="0.9" />
            <circle cx="18" cy="18" r="1.5" fill="currentColor" stroke="none" />
          </>
        )}
        {motif === 4 && (
          <>
            <circle cx="18" cy="18" r="10.5" opacity="0.45" />
            <path d="M18 8.5L20.4 15.6L27.5 18L20.4 20.4L18 27.5L15.6 20.4L8.5 18L15.6 15.6Z" />
          </>
        )}
        {motif === 5 && (
          <>
            <rect x="9.5" y="9.5" width="17" height="17" rx="4" opacity="0.5" />
            <path d="M14 23V13l8 10V13" opacity="0.9" />
          </>
        )}
      </g>
    </svg>
  );
};
