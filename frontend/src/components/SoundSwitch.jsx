import { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { C, FONT } from '../constants.js';
import { soundOn, setSoundOn, onSoundChange, playAlert } from '../alertSound.js';

const btn = { height: 32, padding: '0 12px', borderRadius: 6, border: `1.5px solid ${C.border}`, background: C.cardBg, color: C.text, fontFamily: FONT, fontSize: 13, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 };
/** Sound on or off for this device, with a test. */
export default function SoundSwitch({ compact = false }) {
  const [on, setOn] = useState(soundOn);
  useEffect(() => onSoundChange(() => setOn(soundOn())), []);
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      <button type="button" aria-pressed={on} onClick={() => { setSoundOn(!on); if (!on) playAlert(); }} style={btn}>{on ? <Volume2 size={15} /> : <VolumeX size={15} />}{on ? 'Sound on' : 'Sound off'}</button>
      {!compact && <button type="button" onClick={playAlert} style={btn}>Test sound</button>}
    </span>
  );
}
