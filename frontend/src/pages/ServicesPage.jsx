// "New services": a business asks Rarevo's team for something new, and sees what happened to its requests.
import { useCallback, useEffect, useState } from 'react';
import { Check, Send } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, PAGE_WIDTH, relativeTime } from '../constants.js';
import { SERVICES, CONNECT } from '../serviceList.js';

const soft = { fontSize: 14.5, lineHeight: 1.5, color: C.textSecondary, margin: 0 };
const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 18 };
const field = { display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 42, marginTop: 5, border: `1.5px solid ${C.borderDark}`, borderRadius: 8, padding: '9px 11px', fontSize: 15, fontFamily: FONT, background: C.cardBg, color: C.text };
const lab = { display: 'block', fontSize: 14.5, fontWeight: 600 };
const STATUS = { new: ['We have your request', '#1D4ED8', '#EFF4FF'], contacted: ['Our team is working on it', '#92400E', '#FFF7E0'], ready: ['Our team is working on it', '#92400E', '#FFF7E0'], approved: ['Ready', '#166534', '#F0FDF4'], rejected: ['Not possible now', '#52525B', '#F4F4F5'] };

export default function ServicesPage() {
  const [d, setD] = useState(null); const [pick, setPick] = useState([]); const [v, setV] = useState({ message: '', phone: '', connect: '' }); const [err, setErr] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.services.list().then(r => { setD(r); setV(o => (o.phone ? o : { ...o, phone: r.phone })); }).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const toggle = (k) => { setDone(false); setPick(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k])); };
  const send = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api.services.ask({ services: pick, ...v }); setPick([]); setV(o => ({ ...o, message: '', connect: '' })); setDone(true); load(); } catch (x) { setErr(x.message); } finally { setBusy(false); } };
  return <div style={{ padding: 'clamp(16px, 3vw, 28px)', fontFamily: FONT, color: C.text, display: 'grid', gap: 18, gridTemplateColumns: 'minmax(0, 1fr)', ...PAGE_WIDTH }}>
    <div><h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>New services</h1><p style={{ ...soft, marginTop: 4 }}>Choose what you would like. The Rarevo team contacts you and sets it up with you.</p></div>
    <form onSubmit={send} style={card}>
      <div role="group" aria-label="Services" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: 10 }}>{SERVICES.map(s => { const on = pick.includes(s.key); return <button key={s.key} type="button" aria-pressed={on} onClick={() => toggle(s.key)} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 13, textAlign: 'left', fontFamily: FONT, color: C.text, background: on ? '#F0FDF4' : C.cardBg, border: 'none', boxShadow: `inset 0 0 0 ${on ? 2 : 1}px ${on ? '#15803D' : C.border}`, borderRadius: 10, cursor: 'pointer' }}><span style={{ width: 38, height: 38, borderRadius: 19, background: s.color, color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>{on ? <Check size={20} /> : <s.Icon size={19} />}</span><span><b style={{ display: 'block', fontSize: 15, lineHeight: 1.35 }}>{s.label}</b><span style={{ ...soft, fontSize: 14 }}>{s.hint}</span></span></button>; })}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: 16, margin: '20px 0 16px' }}><label style={lab}>Tell us more (optional)<textarea rows={3} maxLength={1000} value={v.message} onChange={e => setV({ ...v, message: e.target.value })} style={field} /></label><div style={{ display: 'grid', gap: 14, alignContent: 'start' }}><label style={lab}>Connect it to your website or software?<select value={v.connect} onChange={e => setV({ ...v, connect: e.target.value })} style={field}><option value="">Choose</option>{CONNECT.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label><label style={lab}>Phone number we can call<input type="tel" value={v.phone} onChange={e => setV({ ...v, phone: e.target.value })} style={field} /></label></div></div>
      {err && <p role="alert" style={{ ...soft, color: '#B91C1C', marginBottom: 12 }}>{err}</p>}{done && <p role="status" style={{ ...soft, color: '#166534', marginBottom: 12 }}>Sent. Our team will contact you.</p>}
      <button type="submit" disabled={busy || (!pick.length && !v.message.trim())} style={{ minHeight: 44, padding: '0 20px', border: 'none', borderRadius: 8, background: C.primary, color: '#fff', fontFamily: FONT, fontSize: 15, fontWeight: 600, cursor: 'pointer', opacity: busy || (!pick.length && !v.message.trim()) ? .55 : 1, display: 'inline-flex', alignItems: 'center', gap: 8 }}><Send size={17} />{busy ? 'Sending…' : pick.length ? `Ask for ${pick.length} service${pick.length > 1 ? 's' : ''}` : 'Send my request'}</button>
    </form>
    <section style={card}><h2 style={{ margin: '0 0 4px', fontSize: 18 }}>Your requests</h2>{!d ? <p style={soft}>Loading…</p> : !d.items.length ? <p style={soft}>You have not asked for anything yet.</p> : d.items.map(r => <div key={r.id} style={{ display: 'flex', gap: '6px 16px', flexWrap: 'wrap', alignItems: 'center', padding: '12px 0', borderTop: `1px solid ${C.border}` }}><div style={{ flex: '1 1 280px', minWidth: 0 }}><b style={{ fontSize: 15 }}>{r.services.join(', ') || 'Your own request'}</b>{r.message && <p style={{ ...soft, overflowWrap: 'anywhere' }}>{r.message}</p>}</div><span style={{ padding: '3px 10px', borderRadius: 6, fontSize: 13.5, fontWeight: 600, color: STATUS[r.status][1], background: STATUS[r.status][2] }}>{STATUS[r.status][0]}</span><span style={{ ...soft, flex: '0 0 70px', textAlign: 'right' }}>{relativeTime(r.createdAt)}</span></div>)}</section>
  </div>;
}
