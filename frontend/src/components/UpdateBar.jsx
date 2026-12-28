import { useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';
import { C, FONT } from '../constants.js';
import { newerVersion, safeToReload, firstTry } from '../appUpdate.js';

const EVERY = 10 * 60 * 1000;

/** Updates the app when it is opened again; asks first if something is typed or open. */
export default function UpdateBar({ reload = () => window.location.reload() }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let busy = false;
    const check = async (returning) => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const v = await newerVersion();
        if (!v) return;
        if (returning && safeToReload() && firstTry(v)) reload();
        else setReady(true);
      } finally { busy = false; }
    };
    const back = () => { if (document.visibilityState === 'visible') check(true); };
    const restored = (e) => { if (e.persisted) check(true); }; // iPhone: page brought back from memory
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', restored);
    const t = setInterval(() => check(false), EVERY);
    check(true);
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', restored); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!ready) return null;
  return (
    <div role="status" style={{ position: 'fixed', left: 12, right: 12, top: 'calc(10px + env(safe-area-inset-top))', zIndex: 2000, display: 'flex', justifyContent: 'center', pointerEvents: 'none', fontFamily: FONT }}>
      <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 12, background: '#111', color: '#fff', borderRadius: 10, padding: '8px 8px 8px 16px', fontSize: 14, boxShadow: C.shadowLg }}>
        A new version is ready.
        <button onClick={reload} style={{ height: 38, padding: '0 14px', border: 'none', borderRadius: 7, background: C.primary, color: '#fff', fontSize: 14, fontWeight: 700, fontFamily: FONT, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 }}><RefreshCw size={15} /> Update</button>
      </div>
    </div>
  );
}
