import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { gameSoundsEnabled, previewGameSound, setGameSounds } from '../../lib/gameSounds';
import { useLanguage } from '../../i18n/LanguageContext';

export const GameSoundSettings = ({ userId }) => {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(() => gameSoundsEnabled(userId));
  const [error, setError] = useState('');
  useEffect(() => {
    const update = event => setEnabled(gameSoundsEnabled(userId, event));
    update(); window.addEventListener('storage', update); window.addEventListener('hakoware-sound-preference', update);
    return () => { window.removeEventListener('storage', update); window.removeEventListener('hakoware-sound-preference', update); };
  }, [userId]);
  const toggle = async () => {
    const next = !enabled; setGameSounds(userId, next); setError('');
    if (next && !await previewGameSound(userId)) setError('Sound couldn’t start. Check your media volume, then try again.');
  };
  return <div className="game-sound-settings"><button className="privacy-row" type="button" role="switch" aria-checked={enabled} aria-label={t('Game sounds')} onClick={() => void toggle()}>
    <span className="privacy-icon">{enabled ? <Volume2 size={20} /> : <VolumeX size={20} />}</span><span className="privacy-copy"><strong>{t('Game sounds')}</strong><small>{t('Quiet cues for cards, check-ins and wins.')} {enabled ? t('On for this device.') : t('Off.')}</small></span><span className={`privacy-switch ${enabled ? 'on' : ''}`} aria-hidden="true"><i /></span>
  </button>{enabled && <><button className="game-sound-preview" type="button" onClick={async () => { setError(''); if (!await previewGameSound(userId)) setError('Sound couldn’t start. Check your media volume, then try again.'); }}>{t('Try the sound')} <Volume2 size={14} /></button><p className="game-sound-note">{t('Use your phone’s media volume.')}</p></>}{error && <p className="game-sound-note" role="status">{error}</p>}</div>;
};
