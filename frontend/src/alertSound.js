// Sound for customers who wait for a person. Repeats until someone accepts, or it is switched off.
// Browsers only allow sound after the page was clicked once, so the first click unlocks it.
const KEY = 'rarevo.waitingSound';
let ctx = null;
const audio = () => { try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } return ctx; };
if (typeof window !== 'undefined') {
  const unlock = () => { const c = audio(); if (c && c.state === 'suspended') c.resume().catch(() => {}); };
  ['pointerdown', 'keydown'].forEach(e => window.addEventListener(e, unlock, { passive: true }));
}
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setSoundOn = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* storage blocked */ } window.dispatchEvent(new Event(KEY)); };
export const onSoundChange = (fn) => { window.addEventListener(KEY, fn); return () => window.removeEventListener(KEY, fn); };
/** Three rising notes. Returns false when the browser still blocks sound. */
export function playAlert() {
  const c = audio(); if (!c) return false;
  if (c.state === 'suspended') c.resume().catch(() => {});
  [[660, 0], [880, 0.2], [1100, 0.4]].forEach(([hz, t]) => {
    const o = c.createOscillator(); const g = c.createGain(); const at = c.currentTime + t;
    o.type = 'triangle'; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.35, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.19);
    o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + 0.2);
  });
  return c.state === 'running';
}
