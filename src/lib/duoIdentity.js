export const DUO_PALETTES = {
  citron: { name: 'Citron', color: '#d8f478', ink: '#29350f' },
  clay: { name: 'Clay', color: '#ee9b73', ink: '#4d2212' },
  matcha: { name: 'Matcha', color: '#8fd6a5', ink: '#173c26' },
  sky: { name: 'Sky', color: '#8ecae0', ink: '#1a3f4f' },
  iris: { name: 'Iris', color: '#b9a8f5', ink: '#352463' },
  rose: { name: 'Rose', color: '#eca0b9', ink: '#572638' },
  sand: { name: 'Sand', color: '#e9c474', ink: '#4a3812' },
  cobalt: { name: 'Cobalt', color: '#8fb7fa', ink: '#182f57' }
};

export const DUO_COVERS = {
  monolith: 'Block',
  arch: 'Archway',
  stripe: 'Ribbon',
  checker: 'Tiles',
  terrazzo: 'Pebble',
  linen: 'Stamp'
};

const LEGACY_COVER_MAP = {
  orbits: 'monolith',
  waves: 'arch',
  rays: 'stripe'
};

export const normalizeDuoCover = (cover) => {
  if (cover && Object.hasOwn(DUO_COVERS, cover)) return cover;
  if (cover && Object.hasOwn(LEGACY_COVER_MAP, cover)) return LEGACY_COVER_MAP[cover];
  return 'monolith';
};

export const duoPalette = (friendship) => DUO_PALETTES[friendship?.identity?.palette] || DUO_PALETTES.citron;
export const duoLabel = (friendship, fallback = 'Your Duo') => friendship?.identity?.name || fallback;
export const duoStyle = (friendship) => {
  const palette = duoPalette(friendship);
  return { '--duo-accent': palette.color, '--duo-ink': palette.ink };
};
