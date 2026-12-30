// Bell in the top bar of a phone, or a row of the side bar (`side`): unread count (checked every 60 s), list, mark read, open the linked page
// (switching to the right business), and the person's e-mail preference + test e-mail.
import { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, Check, Mail, X } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, relativeTime } from '../constants.js';

const SEV = { critical: '#DC2626', warning: '#D97706', info: '#2563EB' };

/** `business` { id, name }: only its notifications. Without it (all businesses): each one with its business's name. */
export default function NotificationBell({ onOpenLink, side = null, business = null }) {
  const bid = business?.id || null;
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unread: 0, items: [] });
  const [settings, setSettings] = useState(null);
  const [msg, setMsg] = useState('');
  const ref = useRef(null);
  const now = useRef(bid); now.current = bid;
  const load = useCallback(() => api.notifications.list(bid).then(d => { if (now.current === bid) setData(d); }).catch(() => {}), [bid]);
  // Another business: its predecessor's list and number disappear at once.
  useEffect(() => { setData({ unread: 0, items: [] }); setOpen(false); load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    if (!open) return undefined;
    load(); api.notifications.settings().then(setSettings).catch(() => {});
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const k = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open, load]);
  const markAll = async () => { await api.notifications.read({ all: true, ...(bid ? { business: bid } : {}) }).catch(() => {}); load(); };
  const openItem = async (n) => {
    if (!n.read_at) await api.notifications.read({ ids: [n.id] }).catch(() => {});
    setOpen(false); load();
    if (n.link && onOpenLink) onOpenLink(n.business_id, n.link);
  };
  const toggleEmail = async () => { const v = !settings.email; setSettings(s => ({ ...s, email: v })); await api.notifications.saveSettings({ email: v }).catch(() => {}); };
  const testEmail = async () => { setMsg('Sending…'); try { await api.notifications.testEmail(); setMsg(`Test e-mail sent to ${settings.address}`); } catch (e) { setMsg(e.message); } };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {side ? <button type="button" className="rv-side" aria-expanded={open} aria-label={`Notifications${data.unread ? ` (${data.unread} unread)` : ''}`} onClick={() => setOpen(o => !o)}
        style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 12, width: '100%', height: side.phone ? 46 : 40, padding: side.small ? 0 : '0 12px', justifyContent: side.small ? 'center' : 'flex-start', border: 'none', borderRadius: 10, background: 'none', color: '#27272A', fontFamily: FONT, fontSize: side.phone ? 15.5 : 14.5, fontWeight: 500, textAlign: 'left', cursor: 'pointer' }}>
        <Bell size={19} strokeWidth={1.9} style={{ flexShrink: 0 }} />{!side.small && <span style={{ flex: 1 }}>Notifications</span>}
        {data.unread > 0 && <span data-unread style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: side.accent, color: '#fff', fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', ...(side.small ? { position: 'absolute', top: 1, right: 2, minWidth: 18, height: 18, padding: '0 4px', fontSize: 11 } : {}) }}>{data.unread > 99 ? '99+' : data.unread}</span>}
      </button> : <button aria-label={`Notifications${data.unread ? ` (${data.unread} unread)` : ''}`} onClick={() => setOpen(o => !o)}
        style={{ position: 'relative', width: 34, height: 34, borderRadius: 4, border: `1px solid ${C.border}`, background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.text }}>
        <Bell size={16} />
        {data.unread > 0 && <span data-unread style={{ position: 'absolute', top: -5, right: -5, minWidth: 17, height: 17, padding: '0 4px', borderRadius: 9, background: '#DC2626', color: '#fff', fontSize: 10.5, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>}
      {open && (
        <div role="dialog" aria-label="Notifications" style={{ position: 'absolute', ...(!side ? { right: 0, top: 40 } : side.phone ? { left: 0, bottom: 50 } : { left: 'calc(100% + 20px)', bottom: -60 }), width: side?.phone ? 'calc(min(300px, 86vw) - 24px)' : 380, maxWidth: '92vw', background: 'var(--c-cardBg)', border: `1px solid ${C.border}`, borderRadius: 4, boxShadow: '0 12px 32px rgba(0,0,0,.16)', zIndex: 400, fontFamily: FONT }}>
          <div style={{ display: 'flex', alignItems: 'center', padding: '10px 12px', borderBottom: `1px solid ${C.border}`, gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 14.5, color: C.text }}>Notifications</b><span style={{ display: 'block', fontSize: 12.5, color: C.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{business ? business.name : 'All businesses'}</span></span>
            {data.unread > 0 && <button onClick={markAll} style={{ border: 'none', background: 'none', color: C.primary, fontWeight: 700, fontSize: 12, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Check size={13} /> Mark all read</button>}
            <button aria-label="Close" onClick={() => setOpen(false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={15} /></button>
          </div>
          <div style={{ maxHeight: 420, overflowY: 'auto' }}>
            {!data.items.length ? <div style={{ padding: 26, textAlign: 'center', color: C.textMuted, fontSize: 12.5 }}>You're all caught up.</div> : data.items.map(n => (
              <button key={n.id} data-notification onClick={() => openItem(n)} style={{ display: 'flex', gap: 9, width: '100%', textAlign: 'left', border: 'none', borderBottom: `1px solid ${C.border}`, padding: '10px 12px', cursor: 'pointer', fontFamily: FONT,
                background: n.read_at ? 'transparent' : 'rgba(37,99,235,.06)' }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, marginTop: 5, flexShrink: 0, background: n.read_at ? 'transparent' : (SEV[n.severity] || SEV.info) }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  {!business && n.business_name && <span style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.textSecondary, marginBottom: 1 }}>{n.business_name}</span>}
                  <span style={{ display: 'block', fontSize: 12.5, fontWeight: n.read_at ? 500 : 700, color: C.text }}>{n.title}</span>
                  {n.body && <span style={{ display: 'block', fontSize: 11.5, color: C.textSecondary, marginTop: 2, whiteSpace: 'pre-line', overflow: 'hidden', maxHeight: 48 }}>{n.body}</span>}
                  <span style={{ display: 'block', fontSize: 10.5, color: C.textMuted, marginTop: 3 }}>{relativeTime(n.created_at)}{n.emailed_at ? ' · e-mailed' : ''}</span>
                </span>
              </button>))}
          </div>
          {settings && (
            <div style={{ padding: '9px 12px', borderTop: `1px solid ${C.border}`, fontSize: 12, color: C.textSecondary, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Mail size={13} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}><input type="checkbox" aria-label="E-mail me notifications" checked={settings.email} onChange={toggleEmail} /> E-mail me too</label>
              {settings.emailConfigured ? (settings.address ? <button onClick={testEmail} style={{ border: 'none', background: 'none', color: C.primary, cursor: 'pointer', fontSize: 12, fontWeight: 700, fontFamily: FONT }}>Send test</button> : <span>No e-mail address on your account</span>)
                : <span style={{ color: '#B45309' }}>E-mail is not set up on this server</span>}
              {msg && <span role="status" style={{ width: '100%' }}>{msg}</span>}
            </div>)}
        </div>)}
    </div>);
}
