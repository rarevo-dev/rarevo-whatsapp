// Login codes (OTP): status, every code sent, and the apps that send them.
// Used by the OTP-only panel (pages/OtpWorkspace.jsx) and by Settings, Integrations.
import { useCallback, useEffect, useState } from 'react';
import { Check, X, Clock, Send, CheckCheck, Eye, AlertTriangle, Globe, Smartphone, Server, Plus, Search, Copy } from 'lucide-react';
import { api } from '../../api.js';
import { C, FONT, MONO } from '../../constants.js';
import { CODE, OWN_CODE, Usage } from './otpParts.jsx';

export const ACCENT = '#0F6E56';
const card = { background: '#fff', border: `1px solid ${C.border}`, borderRadius: 12, padding: 18 };
const field = { display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 42, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '8px 11px', fontSize: 15, fontFamily: FONT, background: '#fff', color: C.text };
const label = { display: 'block', fontSize: 13.5, fontWeight: 700, color: '#374151', flex: '1 1 200px', minWidth: 0 };
const text = { fontSize: 14.5, lineHeight: 1.55, color: '#4B5563', margin: 0 };
const h2 = { fontSize: 17, fontWeight: 700, color: C.text, margin: '0 0 12px' };
const btn = (primary, off) => ({ minHeight: 40, padding: '0 16px', borderRadius: 8, fontSize: 14, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? ACCENT : '#fff', color: primary ? '#fff' : C.text, display: 'inline-flex', alignItems: 'center', gap: 7 });
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const when = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' });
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
      <span role="cell" style={{ flex: '1 1 165px' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: fg, background: bg, borderRadius: 20, padding: '4px 11px', fontSize: 13.5, fontWeight: 700 }}><Icon size={14} />{t}</span></span>
      <span role="cell" style={{ flex: '0 1 90px', color: c.result === 'used' ? '#166534' : '#4B5563', fontWeight: c.result === 'used' ? 700 : 400 }}>{c.state === 'failed' ? '' : RESULT[c.result]}</span>
      <span role="cell" style={{ flex: '0 1 170px', color: '#4B5563', fontSize: 13.5 }}>{when(c.at)}</span>
      {c.reason && <span style={{ flexBasis: '100%', fontSize: 13.5, color: '#7F1D1D', lineHeight: 1.5 }}>{c.reason}{c.fix ? `. ${c.fix}` : ''}</span>}
    </div>; })}</div>;
}

/** Codes for each of the last 14 days. */
function Days({ days }) {
  const max = Math.max(1, ...days.map(d => d.sent)); const [on, setOn] = useState(null); const name = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); const total = days.reduce((n, d) => n + d.sent, 0);
  return <div>
    <div style={{ minHeight: 22, fontSize: 14, color: '#374151' }}>{on ? <><b>{num(on.sent)}</b> on {name(on.day)}</> : <><b>{num(total)}</b> in 14 days</>}</div>
    <div onMouseLeave={() => setOn(null)} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 120, borderBottom: `1px solid ${C.border}`, marginTop: 6 }}>
      {days.map(d => <button key={d.day} type="button" aria-label={`${name(d.day)}: ${d.sent} codes`} onMouseEnter={() => setOn(d)} onFocus={() => setOn(d)} onBlur={() => setOn(null)} style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', border: 'none', background: on === d ? '#F3F4F6' : 'none', padding: 0, cursor: 'default' }}>
        <span style={{ width: '100%', maxWidth: 24, height: d.sent ? `max(3px, ${(d.sent / max) * 100}%)` : 0, background: ACCENT, borderRadius: '4px 4px 0 0' }} /></button>)}
    </div>
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#4B5563', marginTop: 6 }}><span>{name(days[0].day)}</span><span>Today</span></div>
  </div>;
}

function useEvery(load, ms) { useEffect(() => { load(); const t = setInterval(() => document.visibilityState === 'visible' && load(), ms); return () => clearInterval(t); }, [load, ms]); }

export function OtpOverview({ canManage, go }) {
  const [d, setD] = useState(null); const [codes, setCodes] = useState([]); const [err, setErr] = useState(''); const [phone, setPhone] = useState(''); const [busy, setBusy] = useState(''); const [msg, setMsg] = useState('');
  const load = useCallback(() => Promise.all([api.otp.overview().then(setD), api.otp.codes({ page: 1 }).then(r => setCodes(r.codes.slice(0, 8)))]).catch(e => setErr(e.message)), []);
  useEvery(load, 10000);
  const run = async (what, fn) => { setBusy(what); setErr(''); setMsg(''); try { await fn(); await load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  if (!d) return err ? <Err>{err}</Err> : <p style={text}>Loading…</p>;
  const n = d.numbers; const todo = d.steps.find(s => !s.done); const share = (x) => (n.week ? `${Math.round((x / n.week) * 100)}%` : 'No codes yet');
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 18 }}>
    <Err>{err}</Err>
    <section style={{ ...card, background: d.ready ? '#F0FDF4' : '#FFFBEB', borderColor: d.ready ? '#BBF7D0' : '#FDE68A' }}>
      <h1 style={{ fontSize: 22, margin: '0 0 4px', color: d.ready ? '#14532D' : '#78350F', display: 'flex', gap: 10, alignItems: 'center' }}>{d.ready ? <CheckCheck size={24} /> : <AlertTriangle size={24} />}{d.ready ? 'Ready to send codes' : 'Codes cannot be sent yet'}</h1>
      <p style={{ ...text, color: '#374151' }}>{d.ready ? 'Your website or app can send login codes on WhatsApp.' : <>Next: <b>{todo.label}</b>. {todo.text}</>}</p>
      <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 215px), 1fr))', gap: 10 }}>
        {d.steps.map(s => <li key={s.key} style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 10, padding: 12 }}>
          <b style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14.5, color: s.done ? '#166534' : '#92400E' }}>{s.done ? <Check size={16} /> : <Clock size={16} />}{s.label}</b>
          <span style={{ display: 'block', fontSize: 13.5, lineHeight: 1.5, color: '#4B5563', marginTop: 4 }}>{s.text}</span>
          {s.link && <a href={s.link} target="_blank" rel="noreferrer" style={{ fontSize: 13.5, fontWeight: 700, color: ACCENT }}>Open in Meta</a>}
          {s.canSubmit && canManage && <button disabled={!!busy} style={{ ...btn(true, !!busy), marginTop: 10, minHeight: 36 }} onClick={() => run('template', () => api.otp.submitTemplate())}>{busy === 'template' ? 'Sending…' : 'Send to Meta'}</button>}
          {s.key === 'app' && !s.done && canManage && <button style={{ ...btn(true), marginTop: 10, minHeight: 36 }} onClick={() => go('connect')}>Add an app</button>}
        </li>)}
      </ul>
    </section>
    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: 0 }}>
      {[['Today', num(n.today)], ['Last 7 days', num(n.week)], ['Reached the phone', share(n.reached)], ...(n.checked ? [['Logged in', `${Math.round((n.used / n.checked) * 100)}%`]] : []), ['Not delivered', num(n.failed)]].map(([l, v]) => <div key={l} style={{ ...card, padding: 14 }}><dt style={{ fontSize: 13.5, color: '#4B5563' }}>{l}</dt><dd style={{ margin: '3px 0 0', fontSize: v.length > 8 ? 16 : 25, fontWeight: 700, color: C.text }}>{v}</dd></div>)}
    </dl>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 18 }}>
      <section style={card}><h2 style={h2}>Codes each day</h2><Days days={d.days} /></section>
      {canManage && <form style={card} onSubmit={e => { e.preventDefault(); run('test', async () => { await api.otp.test(phone); setMsg('Code sent. Watch it below.'); }); }}><h2 style={h2}>Send a test code</h2><label style={label}>WhatsApp number with country code<input required inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="91 98765 43210" style={field} /></label>
        <button disabled={!!busy || !d.steps.slice(0, 3).every(s => s.done)} style={{ ...btn(true, !!busy || !d.steps.slice(0, 3).every(s => s.done)), marginTop: 12 }}><Send size={15} />{busy === 'test' ? 'Sending…' : 'Send code'}</button>{msg && <p role="status" style={{ ...text, color: '#166534', marginTop: 10 }}>{msg}</p>}</form>}
    </div>
    <section style={card}><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><h2 style={{ ...h2, margin: 0, flex: 1 }}>Latest codes</h2>{codes.length > 0 && <button style={btn(false)} onClick={() => go('codes')}>See all</button>}</div>
      {codes.length ? <CodeRows codes={codes} /> : <p style={{ ...text, marginTop: 10 }}>Every code you send appears here, with the number and whether it reached WhatsApp.</p>}</section>
  </div>;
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
        <Icon size={20} color={a.isActive ? ACCENT : '#6B7280'} /><div style={{ flex: '1 1 220px', minWidth: 0 }}><b style={{ fontSize: 15.5, overflowWrap: 'anywhere' }}>{a.name}</b> {!a.isActive && <b style={{ color: '#B91C1C', fontSize: 13.5 }}>Off</b>}<div style={{ fontSize: 13.5, color: '#4B5563', marginTop: 2 }}>{t}, key ends in {a.last4}. {a.lastUsedAt ? `Last used ${when(a.lastUsedAt)}` : 'Not used yet'}. {num(a.sent30)} codes in 30 days</div></div>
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

export function OtpUsage({ canLimit }) {
  const [u, setU] = useState(null); const [err, setErr] = useState(''); useEffect(() => { api.otp.usage().then(setU).catch(e => setErr(e.message)); }, []);
  return <section style={card}><h1 style={{ fontSize: 22, margin: 0 }}>Usage</h1><Err>{err}</Err>{u && <Usage key={`${u.free}-${u.atLimit}`} u={u} canLimit={canLimit} onSaved={setU} />}</section>;
}
