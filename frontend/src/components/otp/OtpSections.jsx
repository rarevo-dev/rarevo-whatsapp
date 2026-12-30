// Login codes (OTP): status, every code sent, and the apps that send them.
// Used by the OTP-only panel (pages/OtpWorkspace.jsx) and by Settings, Integrations.
import { useCallback, useEffect, useState } from 'react';
import { MessageSquareText, Zap, IndianRupee, Check, X, Clock, Send, CheckCheck, Eye, AlertTriangle, Globe, Smartphone, Server, Plus, Search, Copy } from 'lucide-react';
import { api } from '../../api.js';
import { C, FONT, MONO } from '../../constants.js';
import { PaymentState } from '../MessageUsage.jsx';
import { CODE, OWN_CODE, Usage, monthName } from './otpParts.jsx';

export const ACCENT = '#0F6E56';
const card = { background: '#fff', border: `1px solid ${C.border}`, borderRadius: 12, padding: 18 };
const field = { display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 42, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '8px 11px', fontSize: 15, fontFamily: FONT, background: '#fff', color: C.text };
const label = { display: 'block', fontSize: 13.5, fontWeight: 700, color: '#374151', flex: '1 1 200px', minWidth: 0 };
const text = { fontSize: 14.5, lineHeight: 1.55, color: '#4B5563', margin: 0 };
const h2 = { fontSize: 17, fontWeight: 700, color: C.text, margin: '0 0 12px' };
const btn = (primary, off) => ({ minHeight: 40, padding: '0 16px', borderRadius: 8, fontSize: 14, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? ACCENT : '#fff', color: primary ? '#fff' : C.text, display: 'inline-flex', alignItems: 'center', gap: 7 });
const num = (n) => Number(n || 0).toLocaleString('en-IN');
/** 3.24 -> "3.2 seconds", 95 -> "1 min 35 s" */
const speed = (s) => (s < 60 ? `${s < 10 ? Math.round(s * 10) / 10 : Math.round(s)} second${s >= 0.95 && s < 1.05 ? '' : 's'}` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);
const percent = (part, all) => `${part && part < all ? Math.min(99.9, Math.round((part / all) * 1000) / 10) : all ? Math.round((part / all) * 100) : 0}%`;
const when = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' });
/** Totals with two decimals; the price of one code with all of its decimals. */
const rupees = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n || 0);
const unit = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
const phoneText = (p) => (/^91\d{10}$/.test(p) ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`);
const Err = ({ children }) => (children ? <p role="alert" style={{ ...text, color: '#B91C1C', margin: '0 0 12px' }}>{children}</p> : null);

const STATE = {
  sending: ['Sending', Clock, '#4B5563', '#F3F4F6'], sent: ['Sent to WhatsApp', Check, '#1D4ED8', '#EFF6FF'], delivered: ['Reached the phone', CheckCheck, '#166534', '#F0FDF4'],
  read: ['Read', Eye, '#166534', '#F0FDF4'], failed: ['Not delivered', X, '#B91C1C', '#FEF2F2'], unknown: ['No report yet', AlertTriangle, '#92400E', '#FFFBEB'],
};
const RESULT = { used: 'Logged in', not_used: 'Not used', waiting: 'Waiting', own: 'Checked by you' };
const KIND = { website: ['Website', Globe], app: ['Mobile app', Smartphone], backend: ['Backend', Server] };

/** One line for each code: when, to whom, from which app, and what happened. */
function CodeRows({ codes }) {
  return <div role="table" aria-label="Codes">{codes.map((c, i) => {
    const [t, Icon, fg, bg] = STATE[c.state];
    return <div key={c.id} role="row" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', padding: '12px 0', borderTop: i ? `1px solid ${C.border}` : 'none', fontSize: 14.5, color: C.text }}>
      <b role="cell" style={{ flex: '1 1 150px', whiteSpace: 'nowrap' }}>{phoneText(c.phone)}</b>
      <span role="cell" style={{ flex: '1 1 130px', overflowWrap: 'anywhere' }}>{c.app}</span>
      <span role="cell" style={{ flex: '1 1 165px' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: fg, background: bg, borderRadius: 20, padding: '4px 11px', fontSize: 13.5, fontWeight: 700 }}><Icon size={14} />{t}</span>{c.seconds != null && <span style={{ display: 'block', fontSize: 13, color: '#4B5563', margin: '3px 0 0 4px' }}>in {speed(c.seconds)}</span>}</span>
      <span role="cell" style={{ flex: '0 1 90px', color: c.result === 'used' ? '#166534' : '#4B5563', fontWeight: c.result === 'used' ? 700 : 400 }}>{c.state === 'failed' ? '' : RESULT[c.result]}</span>
      <span role="cell" style={{ flex: '0 1 70px' }}>{c.cost != null ? unit(c.cost) : ''}</span>
      <span role="cell" style={{ flex: '0 1 170px', color: '#4B5563', fontSize: 13.5 }}>{when(c.at)}</span>
      {c.reason && <span style={{ flexBasis: '100%', fontSize: 13.5, color: '#7F1D1D', lineHeight: 1.5 }}>{c.reason}{c.fix ? `. ${c.fix}` : ''}</span>}
    </div>; })}</div>;
}

/** Codes for each of the last 14 days. */
function Days({ days }) {
  const max = Math.max(1, ...days.map(d => d.sent)); const [on, setOn] = useState(null); const name = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); const total = days.reduce((n, d) => n + d.sent, 0);
  return <div>
    <div style={{ minHeight: 22, fontSize: 14, color: '#374151' }}>{on ? <><b>{num(on.sent)}</b> on {name(on.day)}</> : <><b>{num(total)}</b> in 14 days</>}</div>
    <div onMouseLeave={() => setOn(null)} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 190, borderBottom: `1px solid ${C.border}`, marginTop: 6 }}>
      {days.map(d => <button key={d.day} type="button" aria-label={`${name(d.day)}: ${d.sent} codes`} onMouseEnter={() => setOn(d)} onFocus={() => setOn(d)} onBlur={() => setOn(null)} style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', border: 'none', background: on === d ? '#F3F4F6' : 'none', padding: 0, cursor: 'default' }}>
        <span style={{ width: '100%', maxWidth: 24, height: d.sent ? `max(3px, ${(d.sent / max) * 100}%)` : 0, background: ACCENT, borderRadius: '4px 4px 0 0' }} /></button>)}
    </div>
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#4B5563', marginTop: 6 }}><span>{name(days[0].day)}</span><span>Today</span></div>
  </div>;
}

function useEvery(load, ms) { useEffect(() => { load(); const t = setInterval(() => document.visibilityState === 'visible' && load(), ms); return () => clearInterval(t); }, [load, ms]); }

export function OtpOverview({ canManage, go }) {
  const [d, setD] = useState(null); const [cost, setCost] = useState(null); const [codes, setCodes] = useState([]); const [err, setErr] = useState(''); const [phone, setPhone] = useState(''); const [busy, setBusy] = useState(''); const [msg, setMsg] = useState('');
  const load = useCallback(() => Promise.all([api.otp.overview().then(setD), api.otp.cost({}).then(setCost), api.otp.codes({ page: 1 }).then(r => setCodes(r.codes.slice(0, 8)))]).catch(e => setErr(e.message)), []);
  useEvery(load, 10000);
  const run = async (what, fn) => { setBusy(what); setErr(''); setMsg(''); try { await fn(); await load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  if (!d) return err ? <Err>{err}</Err> : <p style={text}>Loading…</p>;
  const n = d.numbers; const todo = d.steps.find(s => !s.done); const canTest = d.steps.filter(s => s.key !== 'app').every(s => s.done);
  const tiles = [[MessageSquareText, 'Codes today', num(n.today), `${num(n.week)} in 7 days`, '#E6F4EF', ACCENT], [CheckCheck, 'Reached the phone', num(n.reached), 'in 7 days', '#EFF6FF', '#1D4ED8'],
    [Zap, 'Usual speed', n.speed == null ? 'No result yet' : speed(n.speed), n.speed == null ? 'after the first code' : `slowest ${speed(n.slowest)}`, '#FFF7E6', '#92400E'], [IndianRupee, 'Cost this month', cost ? rupees(cost.total) : '…', cost ? `${unit(cost.price)} for each code` : '', '#F3F0FF', '#5B21B6']];
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
    <Err>{err}</Err>
    {d.ready ? <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px' }}><h1 style={{ fontSize: 24, margin: 0, flex: '1 1 200px' }}>Overview</h1><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#E9F9EF', color: '#14532D', borderRadius: 20, padding: '8px 15px', fontSize: 14.5, fontWeight: 700 }}><CheckCheck size={18} /> Ready to send codes</span></div>
      : <section style={{ ...card, background: '#FFFBEB', borderColor: '#FDE68A' }}>
        <h1 style={{ fontSize: 22, margin: '0 0 4px', color: '#78350F', display: 'flex', gap: 10, alignItems: 'center' }}><AlertTriangle size={24} />Codes cannot be sent yet</h1>
        <p style={{ ...text, color: '#374151' }}>Next: <b>{todo.label}</b>. {todo.text}</p>
        <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 215px), 1fr))', gap: 10 }}>
          {d.steps.map(s => <li key={s.key} style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
            <b style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14.5, color: s.done ? '#166534' : '#92400E' }}>{s.done ? <Check size={16} /> : <Clock size={16} />}{s.label}</b>
            <span style={{ display: 'block', fontSize: 13.5, lineHeight: 1.5, color: '#4B5563', marginTop: 4 }}>{s.text}</span>
            {s.link && <a href={s.link} target="_blank" rel="noreferrer" style={{ fontSize: 13.5, fontWeight: 700, color: ACCENT }}>Open in Meta</a>}
            {s.canSubmit && canManage && <button disabled={!!busy} style={{ ...btn(true, !!busy), marginTop: 10, minHeight: 36 }} onClick={() => run('template', () => api.otp.submitTemplate())}>{busy === 'template' ? 'Sending…' : 'Send to Meta'}</button>}
            {s.key === 'app' && !s.done && canManage && <button style={{ ...btn(true), marginTop: 10, minHeight: 36 }} onClick={() => go('connect')}>Add an app</button>}
          </li>)}
        </ul>
      </section>}
    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 215px), 1fr))', gap: 18, margin: 0 }}>
      {tiles.map(([Icon, l, v, sub, bg, fg]) => <div key={l} style={{ ...card, display: 'flex', gap: 14, alignItems: 'center' }}><span aria-hidden style={{ width: 46, height: 46, borderRadius: 12, background: bg, color: fg, display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon size={22} /></span><div style={{ minWidth: 0 }}><dt style={{ fontSize: 14, color: '#4B5563' }}>{l}</dt><dd style={{ margin: 0 }}><b style={{ display: 'block', fontSize: v.length > 11 ? 18 : 24, lineHeight: 1.25, color: C.text }}>{v}</b><span style={{ fontSize: 13, color: '#4B5563' }}>{sub}</span></dd></div></div>)}
    </dl>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
      <section style={{ ...card, flex: '2 1 440px', minWidth: 0 }}><h2 style={h2}>Codes each day</h2><Days days={d.days} /></section>
      <section style={{ ...card, flex: '1 1 270px', minWidth: 0 }}><h2 style={h2}>Success, 7 days</h2><Ring part={n.reached} all={n.answered} />
        <dl style={{ margin: '14px 0 0', fontSize: 14.5 }}>{[['Reached the phone', n.reached], ['Not delivered', n.failed], ...(n.checked ? [['Logged in', n.used]] : [])].map(([l, v]) => <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderTop: `1px solid ${C.border}` }}><dt style={{ color: '#4B5563' }}>{l}</dt><dd style={{ margin: 0, fontWeight: 700 }}>{num(v)}</dd></div>)}</dl></section>
    </div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
      <section style={{ ...card, flex: '3 1 560px', minWidth: 0, boxSizing: 'border-box' }}><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><h2 style={{ ...h2, margin: 0, flex: 1 }}>Latest codes</h2>{codes.length > 0 && <button style={btn(false)} onClick={() => go('codes')}>See all</button>}</div>
        {codes.length ? <CodeRows codes={codes} /> : <p style={{ ...text, marginTop: 10 }}>Every code you send appears here, with the number and whether it reached WhatsApp.</p>}</section>
      <div style={{ flex: '1 1 270px', minWidth: 0, display: 'grid', gap: 18 }}>
        {canManage && <form style={card} onSubmit={e => { e.preventDefault(); run('test', async () => { await api.otp.test(phone); setMsg('Code sent. Watch it in the list.'); }); }}><h2 style={h2}>Send a test code</h2><label style={label}>WhatsApp number with country code<input required inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="91 98765 43210" style={field} /></label>
          <button disabled={!!busy || !canTest} style={{ ...btn(true, !!busy || !canTest), marginTop: 12 }}><Send size={15} />{busy === 'test' ? 'Sending…' : 'Send code'}</button>{msg && <p role="status" style={{ ...text, color: '#166534', marginTop: 10 }}>{msg}</p>}</form>}
        {d.payment && <section style={card}><h2 style={h2}>Payment in Meta</h2><PaymentState payment={d.payment} /></section>}
        {d.apps.length > 0 && <section style={card}><h2 style={h2}>Websites and apps</h2>{d.apps.map((a, i) => { const Icon = KIND[a.kind][1]; return <div key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '9px 0', borderTop: i ? `1px solid ${C.border}` : 'none', fontSize: 14.5 }}><Icon size={18} color={a.isActive ? ACCENT : '#6B7280'} style={{ flexShrink: 0 }} /><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}{!a.isActive && ' (off)'}</span><b>{num(a.sent30)}</b></div>; })}<p style={{ ...text, fontSize: 13, marginTop: 6 }}>Codes in 30 days</p></section>}
      </div>
    </div>
  </div>;
}

/** Share of the codes with a result that reached the phone. */
function Ring({ part, all }) {
  const R = 58; const L = 2 * Math.PI * R; const share = all ? part / all : 0;
  return <div style={{ position: 'relative', width: 168, height: 168, margin: '0 auto' }}><svg viewBox="0 0 150 150" width="168" height="168" aria-hidden><circle cx="75" cy="75" r={R} fill="none" stroke="#E8EFEC" strokeWidth="14" />{share > 0 && <circle cx="75" cy="75" r={R} fill="none" stroke={ACCENT} strokeWidth="14" strokeLinecap="round" strokeDasharray={`${Math.max(1, share * L - (share < 1 ? 14 : 0))} ${L}`} transform="rotate(-90 75 75)" />}</svg>
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}><div><b style={{ fontSize: all ? 28 : 16, color: C.text }}>{all ? percent(part, all) : 'No result yet'}</b>{all > 0 && <div style={{ fontSize: 13.5, color: '#4B5563' }}>arrived</div>}</div></div></div>;
}

export function OtpCodes() {
  const [f, setF] = useState({ app: '', state: '', q: '' }); const [typed, setTyped] = useState(''); const [page, setPage] = useState(1); const [d, setD] = useState(null); const [apps, setApps] = useState([]); const [err, setErr] = useState('');
  useEffect(() => { const t = setTimeout(() => { setF(p => ({ ...p, q: typed.trim() })); setPage(1); }, 300); return () => clearTimeout(t); }, [typed]);
  useEffect(() => { api.otp.overview().then(r => setApps(r.apps)).catch(() => {}); }, []);
  const load = useCallback(() => api.otp.codes({ ...f, page }).then(r => { setD(r); setErr(''); }).catch(e => setErr(e.message)), [f, page]); useEvery(load, 10000);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1); }; const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1; const sel = { ...field, width: 'auto', marginTop: 0, flex: '1 1 160px' };
  return <section style={card}><h1 style={{ fontSize: 22, margin: '0 0 14px' }}>Codes {d && <span style={{ fontSize: 15, fontWeight: 500, color: '#4B5563' }}>{num(d.total)}</span>}</h1><Err>{err}</Err>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
      <label style={{ ...sel, flex: '2 1 220px', display: 'flex', alignItems: 'center', gap: 8 }}><Search size={16} /><input aria-label="Search by number" inputMode="tel" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Phone number" style={{ border: 'none', outline: 'none', flex: 1, minWidth: 0, fontSize: 15, fontFamily: FONT }} /></label>
      <select aria-label="Sent from" value={f.app} onChange={set('app')} style={sel}><option value="">From every app</option>{apps.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="test">Test from Rarevo</option></select>
      <select aria-label="Status" value={f.state} onChange={set('state')} style={sel}><option value="">Every status</option><option value="reached">Reached the phone</option><option value="sent">Sent to WhatsApp</option><option value="sending">Sending</option><option value="unknown">No report yet</option><option value="failed">Not delivered</option></select>
    </div>
    {!d ? <p style={text}>Loading…</p> : d.codes.length ? <CodeRows codes={d.codes} /> : <p style={{ ...text, padding: '26px 0', textAlign: 'center' }}>{f.app || f.state || f.q ? 'No codes match this search.' : 'No codes yet.'}</p>}
    {pages > 1 && <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12, fontSize: 14 }}><button disabled={page <= 1} style={btn(false, page <= 1)} onClick={() => setPage(page - 1)}>Back</button>Page {page} of {pages}<button disabled={page >= pages} style={btn(false, page >= pages)} onClick={() => setPage(page + 1)}>Next</button></div>}
  </section>;
}

function CopyBtn({ value, children = 'Copy' }) { const [ok, setOk] = useState(false); return <button type="button" style={{ ...btn(false), minHeight: 36 }} onClick={() => navigator.clipboard?.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1800); })}>{ok ? <Check size={15} /> : <Copy size={15} />}{ok ? 'Copied' : children}</button>; }

export function OtpConnect({ canManage }) {
  const [apps, setApps] = useState(null); const [add, setAdd] = useState(null); const [key, setKey] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [lang, setLang] = useState('Node.js');
  const load = useCallback(() => api.otp.overview().then(r => setApps(r.apps)).catch(e => setErr(e.message)), []); useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const [own, setOwn] = useState(true); const code = (own ? OWN_CODE : CODE)[lang](`${window.location.origin}/api/otp/v1`);
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
    <section style={card}><div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}><div style={{ flex: '1 1 260px' }}><h1 style={{ fontSize: 22, margin: '0 0 4px' }}>Websites and apps</h1><p style={text}>Each one has its own key, so you always see which one sent a code.</p></div>{canManage && !add && <button style={btn(true)} onClick={() => { setKey(null); setAdd({ name: '', kind: 'website' }); }}><Plus size={16} /> Add</button>}</div>
      <Err>{err}</Err>
      {add && <form onSubmit={e => { e.preventDefault(); run(async () => { const r = await api.otp.addApp(add); setKey({ name: r.app.name, value: r.apiKey }); setAdd(null); }); }} style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><label style={label}>Name<input required autoFocus maxLength={60} value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} placeholder="My website" style={field} /></label><label style={label}>What is it?<select value={add.kind} onChange={e => setAdd({ ...add, kind: e.target.value })} style={field}>{Object.entries(KIND).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></label></div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><button disabled={busy} style={btn(true, busy)}>Create key</button><button type="button" style={btn(false)} onClick={() => setAdd(null)}>Cancel</button></div></form>}
      {key && <div role="status" style={{ border: `1.5px solid ${ACCENT}`, borderRadius: 10, padding: 14, marginBottom: 14 }}><b style={{ fontSize: 15 }}>Key for {key.name}. Copy it now, it is shown only once.</b><code style={{ display: 'block', fontFamily: MONO, fontSize: 13.5, overflowWrap: 'anywhere', margin: '8px 0 10px' }}>{key.value}</code><CopyBtn value={key.value}>Copy key</CopyBtn></div>}
      {!apps ? <p style={text}>Loading…</p> : !apps.length && !add ? <p style={{ ...text, padding: '18px 0' }}>Nothing is connected yet.</p> : apps.map((a, i) => { const [t, Icon] = KIND[a.kind]; return <div key={a.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: '13px 0', borderTop: i ? `1px solid ${C.border}` : 'none' }}>
        <Icon size={20} color={a.isActive ? ACCENT : '#6B7280'} /><div style={{ flex: '1 1 220px', minWidth: 0 }}><b style={{ fontSize: 15.5, overflowWrap: 'anywhere' }}>{a.name}</b> {!a.isActive && <b style={{ color: '#B91C1C', fontSize: 13.5 }}>Off</b>}<div style={{ fontSize: 13.5, color: '#4B5563', marginTop: 2 }}>{t}, key ends in {a.last4}. {a.lastUsedAt ? `Last used ${when(a.lastUsedAt)}` : 'Not used yet'}. </div><div style={{ fontSize: 13.5, color: C.text, marginTop: 3 }}><b>{num(a.sent30)}</b> codes in 30 days{a.reached30 + a.failed30 > 0 && <>, <b>{percent(a.reached30, a.reached30 + a.failed30)}</b> success</>}{a.speed != null && <>, usually in <b>{speed(a.speed)}</b></>}</div></div>
        {canManage && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><button disabled={busy} style={btn(false, busy)} onClick={() => (!a.isActive || window.confirm(`Switch off ${a.name}? It cannot send codes until you switch it on.`)) && run(() => api.otp.setApp(a.id, !a.isActive))}>{a.isActive ? 'Switch off' : 'Switch on'}</button>
          <button disabled={busy} style={btn(false, busy)} onClick={() => window.confirm(`Make a new key for ${a.name}? The old key stops working at once.`) && run(async () => { const r = await api.otp.newKey(a.id); setKey({ name: a.name, value: r.apiKey }); })}>New key</button>
          <button disabled={busy} style={btn(false, busy)} onClick={() => window.confirm(`Delete ${a.name}? Its key stops working. Its codes stay in the list.`) && run(() => api.otp.removeApp(a.id))}>Delete</button></div>}
      </div>; })}
    </section>
    <section style={card}><h2 style={h2}>For your developer</h2><div role="group" aria-label="Who makes the code" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 10, marginBottom: 14 }}>
        {[[true, 'Your backend makes the code', 'Send us the number and the code. We only deliver it, and never keep it. You check it yourself.'], [false, 'Rarevo makes the code', 'Send us the number only. Then send us what the customer typed, and we say if it is right.']].map(([v, t, h]) => <button key={t} type="button" aria-pressed={own === v} onClick={() => setOwn(v)} style={{ textAlign: 'left', padding: 14, borderRadius: 10, cursor: 'pointer', fontFamily: FONT, border: `2px solid ${own === v ? ACCENT : C.border}`, background: own === v ? '#F0FAF6' : '#fff', color: C.text }}><b style={{ display: 'block', fontSize: 15 }}>{t}</b><span style={{ fontSize: 13.5, lineHeight: 1.5, color: '#4B5563' }}>{h}</span></button>)}
      </div>
      <p style={text}>Use the key on your server only, never inside a web page or app. One number can get one code a minute and 5 an hour. {own ? 'The WhatsApp message says the code ends in 5 minutes, so use the same time in your backend.' : 'A code works for 5 minutes and 5 tries.'}</p>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '14px 0 10px', alignItems: 'center' }}>{Object.keys(CODE).map(k => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} style={{ ...btn(false), minHeight: 36, borderColor: lang === k ? ACCENT : C.border, color: lang === k ? ACCENT : C.text }}>{k}</button>)}<span style={{ marginLeft: 'auto' }}><CopyBtn value={code}>Copy code</CopyBtn></span></div>
      <pre style={{ margin: 0, padding: 14, background: '#F7F7F5', border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: MONO, fontSize: 13, lineHeight: 1.6, overflowX: 'auto', color: C.text }}>{code}</pre></section>
  </div>;
}

const cell = (i) => ({ textAlign: i ? 'right' : 'left', padding: '11px clamp(5px, 1.2vw, 10px)', borderBottom: `1px solid ${C.border}`, whiteSpace: i ? 'nowrap' : 'normal' });
function Table({ head, rows }) {
  return <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14.5, color: C.text }}><thead><tr>{head.map((t, i) => <th key={t} style={{ ...cell(i), fontSize: 13.5, color: '#4B5563' }}>{t}</th>)}</tr></thead><tbody>{rows.map(r => <tr key={r[0]}>{r.map((v, i) => <td key={i} style={{ ...cell(i), fontVariantNumeric: 'tabular-nums' }}>{v}</td>)}</tr>)}</tbody></table></div>;
}
const monthDays = (today, back) => { const [y, m] = today.split('-').map(Number); const p = (n) => String(n).padStart(2, '0'); const a = new Date(Date.UTC(y, m - 1 - back, 1)); const b = new Date(Date.UTC(y, m - back, 0)); const f = (d) => `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`; return { from: f(a), to: back ? f(b) : today }; };

/** What the codes cost: one code, this month, last month, or any dates. */
function OtpCost({ canPrice }) {
  const [range, setRange] = useState({ kind: 'this' }); const [d, setD] = useState(null); const [err, setErr] = useState(''); const [price, setPrice] = useState(''); const [msg, setMsg] = useState('');
  const { from = '', to = '' } = range; const ready = range.kind !== 'custom' || (from && to);
  const load = useCallback(() => { if (!ready) return; api.otp.cost(from ? { from, to } : {}).then(r => { setD(r); setErr(''); setPrice(r.isMetaPrice ? '' : String(r.price)); }).catch(e => setErr(e.message)); }, [from, to, ready]); useEffect(() => { load(); }, [load]);
  const pick = (kind) => setRange(kind === 'this' ? { kind } : kind === 'last' ? { kind, ...monthDays(d.today, 1) } : { kind, from: d.from, to: d.to });
  const save = async (e) => { e.preventDefault(); setMsg(''); try { await api.otp.setPrice(price.trim() === '' ? null : Number(price)); setMsg('Saved. New codes use this price.'); load(); } catch (x) { setErr(x.message); } };
  const admin = d?.metaPrice !== undefined; const line = (r, first) => [first, num(r.sent), num(r.delivered), rupees(r.total), ...(admin ? [rupees(r.meta)] : [])]; const head = (t) => [t, 'Sent', 'Arrived', 'Cost', ...(admin ? ['Meta'] : [])];
  return <section style={card}><h1 style={{ fontSize: 22, margin: '0 0 12px' }}>Cost</h1><Err>{err}</Err>{!d ? !err && <p style={text}>Loading…</p> : <>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
      {[['this', 'This month'], ['last', 'Last month'], ['custom', 'Choose dates']].map(([k, t]) => <button key={k} aria-pressed={range.kind === k} onClick={() => pick(k)} style={{ ...btn(false), borderColor: range.kind === k ? ACCENT : C.border, color: range.kind === k ? ACCENT : C.text }}>{t}</button>)}
      {range.kind === 'custom' && <>{[['From', 'from', { max: to || d.today }], ['To', 'to', { min: from, max: d.today }]].map(([t, k, lim]) => <label key={k} style={{ ...label, flex: '0 1 160px' }}>{t}<input type="date" value={range[k]} {...lim} onChange={e => setRange({ ...range, [k]: e.target.value })} style={field} /></label>)}</>}
    </div>
    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: '0 0 6px' }}>
      {[['Price of one code', unit(d.price)], ['Reached the phone', num(d.delivered)], ['Total cost', rupees(d.total)], ...(admin ? [['Meta charges you', rupees(d.meta)]] : [])].map(([l, v]) => <div key={l} style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: 14 }}><dt style={{ fontSize: 13.5, color: '#4B5563' }}>{l}</dt><dd style={{ margin: '3px 0 0', fontSize: 23, fontWeight: 700 }}>{v}</dd></div>)}
    </dl>
    <p style={{ ...text, fontSize: 13.5 }}>Only codes that reached the phone cost money. {d.isMetaPrice ? 'This is Meta\'s list price for India, before tax. The bill from Meta is the exact amount.' : 'The price is before tax.'}{d.unpriced > 0 && ` Not in this total: ${num(d.unpriced)} ${d.unpriced === 1 ? 'code' : 'codes'} to other countries, because the price there is different.`}</p>
    {d.apps.length > 0 && <><h2 style={{ ...h2, margin: '20px 0 4px' }}>Each website and app</h2><Table head={head('App')} rows={d.apps.map(a => line(a, a.name))} /></>}
    {d.months.length > 0 && <><h2 style={{ ...h2, margin: '20px 0 4px' }}>Each month</h2><Table head={head('Month')} rows={d.months.map(m => line(m, monthName(m.month)))} /></>}
    {canPrice && <form onSubmit={save} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.border}` }}><label style={{ ...label, maxWidth: 330 }}>Your price for this business, for each code (₹)<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder={`Empty means Meta's price, ${d.metaPrice}`} style={field} /></label><button style={btn(true)}>Save price</button>{msg && <span role="status" style={{ ...text, color: '#166534' }}>{msg}</span>}</form>}
  </>}</section>;
}

export function OtpUsage({ canLimit }) {
  const [u, setU] = useState(null); const [err, setErr] = useState(''); useEffect(() => { api.otp.usage().then(setU).catch(e => setErr(e.message)); }, []);
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}><OtpCost canPrice={canLimit} /><section style={card}><h2 style={{ ...h2, margin: 0 }}>Usage</h2><Err>{err}</Err>{u && <Usage key={`${u.free}-${u.atLimit}`} u={u} canLimit={canLimit} onSaved={setU} />}</section></div>;
}
