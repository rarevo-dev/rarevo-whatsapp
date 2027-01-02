// "Customer waiting" popup. A chat handed to the team is offered to every eligible
// member at once; the first to press Accept gets it and lands straight in the chat.
// Others see the card disappear (live via /api/events, with a 20 s poll as backup).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Headset, X, Check } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';
import { useServerEvents } from '../hooks/useServerEvents.js';
import { playAlert, soundOn } from '../alertSound.js';
import SoundSwitch from './SoundSwitch.jsx';
import { useIsPhone } from '../hooks/useIsPhone.js';

const EVENTS = ['chat-request', 'chat-request-closed'];

function ago(ts) {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

export default function ChatRequestPopup({ businessId, onOpenChat }) {
  const [items, setItems] = useState([]);
  const [hidden, setHidden] = useState(() => new Set());
  const [busy, setBusy] = useState(null);
  const [toast, setToast] = useState('');
  const known = useRef(new Set());
  const [, tick] = useState(0);
  const isPhone = useIsPhone();

  const merge = useCallback((list, { alert = true } = {}) => {
    const fresh = list.filter(r => !known.current.has(r.id));
    fresh.forEach(r => known.current.add(r.id));
    if (alert && fresh.length) {
      if (soundOn()) playAlert();
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        const r = fresh[0];
        try { new Notification('Customer waiting', { body: `${r.contactName || `+${r.contactNumber}`}${r.reason ? ` · ${r.reason}` : ''}` }); } catch { /* ignore */ }
      }
    }
    setItems(list);
  }, []);

  const load = useCallback(() => {
    api.chatRequests.list().then(r => merge(r.requests || [])).catch(() => {});
  }, [merge]);

  useEffect(() => {
    known.current = new Set(); setItems([]); setHidden(new Set());
    if (!businessId) return undefined;
    api.chatRequests.list().then(r => merge(r.requests || [], { alert: (r.requests || []).length > 0 })).catch(() => {});
    const t = setInterval(load, 20000);
    const clock = setInterval(() => tick(n => n + 1), 15000); // refresh "waiting 2m"
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    return () => { clearInterval(t); clearInterval(clock); };
  }, [businessId, load, merge]);

  const onEvent = useCallback((ev) => {
    if (ev.type === 'chat-request') load();
    if (ev.type === 'chat-request-closed') setItems(list => list.filter(r => r.id !== ev.data.id));
  }, [load]);
  useServerEvents(onEvent, EVENTS, businessId);

  const accept = async (r) => {
    setBusy(r.id);
    try {
      await api.chatRequests.accept(r.id);
      setItems(list => list.filter(x => x.id !== r.id));
      onOpenChat(r.waNumber, r.contactNumber);
    } catch (e) {
      setItems(list => list.filter(x => x.id !== r.id));
      setToast(e.message || 'Could not accept this chat');
      setTimeout(() => setToast(''), 5000);
    } finally { setBusy(null); }
  };

  const handled = async (r) => {
    setBusy(r.id);
    try { await api.chatRequests.handled(r.id); } catch (e) { setToast(e.message || 'Could not save this'); setTimeout(() => setToast(''), 5000); }
    setItems(list => list.filter(x => x.id !== r.id)); setBusy(null); load();
  };

  // Ring again every 10 seconds until someone accepts, the card is hidden, or the sound is off.
  const waitingCount = items.filter(r => !hidden.has(r.id)).length;
  useEffect(() => {
    if (!waitingCount) return undefined;
    const t = setInterval(() => { if (soundOn()) playAlert(); }, 10000);
    return () => clearInterval(t);
  }, [waitingCount]);

  const visible = items.filter(r => !hidden.has(r.id)).slice(0, isPhone ? 1 : 2);
  const more = items.filter(r => !hidden.has(r.id)).length - visible.length;
  if (!visible.length && !toast) return null;

  return (
    <div style={{ position: 'fixed', right: isPhone ? 12 : 18, bottom: 100, /* above the message box of a chat */ zIndex: 1000, display: 'flex', flexDirection: 'column', gap: 10, width: 'min(330px, calc(100vw - 36px))', fontFamily: FONT }}>
      {toast && (
        <div role="status" style={{ background: '#111', color: '#fff', borderRadius: 6, padding: '10px 12px', fontSize: 13, boxShadow: '0 6px 20px rgba(0,0,0,.25)' }}>{toast}</div>
      )}
      {visible.map(r => (
        <div key={r.id} role="alertdialog" aria-label="Customer waiting" style={{
          background: C.cardBg || '#fff', border: `1px solid ${C.border}`, borderLeft: '4px solid #16A34A', borderRadius: 6,
          boxShadow: '0 10px 30px rgba(0,0,0,.18)', padding: 14, color: C.text, animation: 'crpop .25s ease-out',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ width: 30, height: 30, borderRadius: 15, background: '#DCFCE7', color: '#15803D', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Headset size={16} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#15803D', textTransform: 'uppercase', letterSpacing: '.05em' }}>Customer waiting · {ago(r.createdAt)}</div>
              <div style={{ fontSize: 14, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.contactName || `+${r.contactNumber}`}</div>
            </div>
            <button aria-label="Hide" title="Hide (others can still accept)" onClick={() => setHidden(h => new Set(h).add(r.id))}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: C.textMuted, padding: 4 }}><X size={15} /></button>
          </div>
          {r.contactName && <div style={{ fontSize: 12, color: C.textMuted }}>+{r.contactNumber}</div>}
          {r.reason && <div style={{ fontSize: 12.5, color: C.textSecondary, marginTop: 4 }}>{r.reason}</div>}
          <button onClick={() => accept(r)} disabled={busy === r.id} style={{
            marginTop: 10, width: '100%', height: 36, border: 'none', borderRadius: 4, background: '#16A34A', color: '#fff',
            fontWeight: 800, fontSize: 13.5, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontFamily: FONT,
          }}><Check size={15} />{busy === r.id ? 'Please wait…' : 'Accept & open chat'}</button>
          <button type="button" onClick={() => handled(r)} disabled={busy === r.id} title="Use this when you already spoke to them by call or somewhere else" style={{ marginTop: 6, width: '100%', height: 34, border: `1px solid ${C.border}`, borderRadius: 4, background: C.cardBg, color: C.text, fontWeight: 600, fontSize: 13.5, cursor: 'pointer', fontFamily: FONT }}>Already handled</button>
        </div>
      ))}
      {visible.length > 0 && <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {more > 0 && <span style={{ fontSize: 13, fontWeight: 600, color: C.text, background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 6, padding: '6px 10px' }}>{more} more waiting</span>}
        <button type="button" onClick={() => setHidden(h => new Set([...h, ...items.map(r => r.id)]))} style={{ height: 32, padding: '0 12px', borderRadius: 6, border: `1.5px solid ${C.border}`, background: C.cardBg, color: C.text, fontFamily: FONT, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Hide all</button>
        <SoundSwitch compact />
      </div>}
      <style>{'@keyframes crpop{from{transform:translateY(12px);opacity:0}to{transform:none;opacity:1}}'}</style>
    </div>
  );
}
