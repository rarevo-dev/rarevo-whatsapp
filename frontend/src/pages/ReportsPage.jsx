// Reports (brief §13). mode="business": the selected business's report. mode="platform": Super Admin.
// Date range filter + CSV/XLSX export (whole report or one section). Charts are plain SVG.
import { useState, useEffect, useCallback } from 'react';
import { BarChart3, Download, RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import ExportsPanel from '../components/ExportsPanel.jsx';
import { C, FONT } from '../constants.js';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT };
const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '7px 9px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text, boxSizing: 'border-box' };
const btn = (k = 'ghost') => ({ height: 34, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none',
  border: k === 'primary' ? 'none' : `1.5px solid ${C.border}`, background: k === 'primary' ? C.primary : C.cardBg, color: k === 'primary' ? '#fff' : C.text });
const th = { textAlign: 'left', padding: '7px 10px', position: 'sticky', top: 0, background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5, whiteSpace: 'nowrap', zIndex: 1 };
const td = { padding: '6px 10px', fontSize: 12.5, color: C.text, borderTop: `1px solid ${C.border}`, whiteSpace: 'nowrap' };
const S1 = '#2563EB', S2 = '#F59E0B';   // two series: blue / amber (distinct for colour-blind readers too)
const n = (v) => (v == null ? '—' : Number(v).toLocaleString());
const p = (v) => (v == null ? '—' : `${v}%`);
const bytes = (b) => { const v = Number(b || 0); if (v < 1024) return `${v} B`; const u = ['KB', 'MB', 'GB', 'TB']; let x = v / 1024, i = 0; while (x >= 1024 && i < 3) { x /= 1024; i++; } return `${x.toFixed(x < 10 ? 1 : 0)} ${u[i]}`; };
const when = (t) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const iso = (d) => d.toISOString().slice(0, 10);
const shortDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString([], { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Bars per day; one or two series side by side. Hover shows exact values.
function DayBars({ data, series, height = 150 }) {
  const W = 760, H = height, pad = { l: 34, r: 6, t: 8, b: 22 };
  const max = Math.max(1, ...data.flatMap(d => series.map(s => d[s.key])));
  const step = (W - pad.l - pad.r) / Math.max(1, data.length);
  const bw = Math.max(1.5, (step * 0.72) / series.length);
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const labelEvery = Math.ceil(data.length / 10);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label={series.map(s => s.label).join(' and ') + ' per day'}>
        {ticks.map(t => <g key={t}><line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={C.border} strokeWidth="1" /><text x={pad.l - 5} y={y(t) + 3.5} fontSize="10" textAnchor="end" fill={C.textMuted}>{t}</text></g>)}
        {data.map((d, i) => (
          <g key={d.day}>
            {series.map((s, j) => { const v = d[s.key]; const x = pad.l + i * step + (step - bw * series.length) / 2 + j * bw;
              return <rect key={s.key} x={x} y={y(v)} width={bw} height={Math.max(0, H - pad.b - y(v))} fill={s.color} rx="1"><title>{`${shortDay(d.day)} · ${s.label}: ${v}`}</title></rect>; })}
            {i % labelEvery === 0 && <text x={pad.l + i * step + step / 2} y={H - 6} fontSize="10" textAnchor="middle" fill={C.textMuted}>{shortDay(d.day)}</text>}
          </g>))}
      </svg>
      {series.length > 1 && <div style={{ display: 'flex', gap: 14, fontSize: 11.5, color: C.textSecondary, marginTop: 2 }}>{series.map(s => <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><i style={{ width: 10, height: 10, background: s.color, display: 'inline-block', borderRadius: 2 }} />{s.label}</span>)}</div>}
    </div>);
}
// Horizontal bars for categories (sorted by the caller).
function HBars({ rows, label, value, fmt = n, color = S1 }) {
  const max = Math.max(1, ...rows.map(r => r[value]));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {rows.map(r => (
        <div key={r[label]} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 64px', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: C.text }} title={r[label]}>{r[label]}</span>
          <span style={{ background: C.surfaceAlt, height: 12, borderRadius: 2 }}><span style={{ display: 'block', height: 12, width: `${(r[value] / max) * 100}%`, background: color, borderRadius: 2 }} /></span>
          <b style={{ textAlign: 'right', color: C.text }}>{fmt(r[value])}</b>
        </div>))}
      {!rows.length && <div style={{ color: C.textMuted, fontSize: 12.5 }}>No data in this period.</div>}
    </div>);
}
const Stat = ({ label, value, sub }) => (
  <div style={{ ...card, padding: '12px 14px', minWidth: 130, flex: '1 1 130px' }}>
    <div style={{ fontSize: 11.5, color: C.textSecondary, fontWeight: 700 }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 800, color: C.text, marginTop: 2 }}>{value}</div>
    {sub && <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 1 }}>{sub}</div>}
  </div>);
function Section({ title, id, exportHref, children }) {
  return (
    <section style={{ ...card, padding: '14px 16px' }} aria-label={title}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 15, color: C.text }}>{title}</h2>
        {exportHref && <a style={{ ...btn(), height: 28, fontSize: 11.5 }} href={exportHref(id)} aria-label={`Download ${title} CSV`}><Download size={12} /> CSV</a>}
      </div>{children}
    </section>);
}
function Table({ cols, rows, empty = 'No data in this period.' }) {
  return (
    <div style={{ maxHeight: 360, overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 6 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{cols.map(c => <th key={c[0]} style={{ ...th, textAlign: c[2] === 'r' ? 'right' : 'left' }}>{c[1]}</th>)}</tr></thead>
        <tbody>{rows.length ? rows.map((r, i) => <tr key={r.id ?? i}>{cols.map(c => <td key={c[0]} style={{ ...td, textAlign: c[2] === 'r' ? 'right' : 'left' }}>{c[3] ? c[3](r[c[0]], r) : r[c[0]]}</td>)}</tr>)
          : <tr><td colSpan={cols.length} style={{ ...td, color: C.textMuted, textAlign: 'center', padding: 18 }}>{empty}</td></tr>}</tbody>
      </table>
    </div>);
}

function BusinessReport({ d, exportHref }) {
  const cv = d.conversations;
  return (<>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
      <Stat label="New customers" value={n(d.customers.new_in_range)} sub={`${n(d.customers.total)} total · ${n(d.customers.opted_out)} opted out`} />
      <Stat label="Enquiries (leads)" value={n(d.enquiries.total)} />
      <Stat label="Conversion" value={p(d.conversion.conversion_pct)} sub={`${n(d.conversion.won)} won · win rate ${p(d.conversion.win_rate_pct)}`} />
      <Stat label="Conversations" value={n(cv.conversations)} sub={`${n(cv.incoming)} in · ${n(cv.outgoing)} out${cv.failed ? ` · ${n(cv.failed)} failed` : ''}`} />
      <Stat label="Storage used" value={bytes(d.storage.usedBytes)} sub={d.storage.limitBytes ? `of ${bytes(d.storage.limitBytes)} (${d.storage.pct ?? 0}%)` : ''} />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12 }}>
      <Section title="Customer growth" id="customer-growth" exportHref={exportHref}><DayBars data={d.customers.daily} series={[{ key: 'new_customers', label: 'New customers', color: S1 }]} /></Section>
      <Section title="Enquiry trend" id="enquiry-trend" exportHref={exportHref}><DayBars data={d.enquiries.daily} series={[{ key: 'enquiries', label: 'Enquiries', color: S1 }]} /></Section>
      <Section title="WhatsApp conversations" id="conversations" exportHref={exportHref}><DayBars data={cv.daily} series={[{ key: 'incoming', label: 'Received', color: S1 }, { key: 'outgoing', label: 'Sent', color: S2 }]} /></Section>
      <Section title="Lead sources" id="lead-sources" exportHref={exportHref}>
        <HBars rows={d.leadSources} label="source" value="leads" />
        <div style={{ marginTop: 10 }}><Table cols={[['source', 'Source'], ['leads', 'Leads', 'r', n], ['won', 'Won', 'r', n], ['lost', 'Lost', 'r', n], ['conversion_pct', 'Conversion', 'r', p]]} rows={d.leadSources} /></div>
      </Section>
      <Section title="Conversion" id="conversion" exportHref={exportHref}>
        <HBars rows={d.conversion.byStatus} label="status" value="leads" />
        <div style={{ fontSize: 12, color: C.textMuted, marginTop: 8 }}>Conversion = won ÷ all leads in the period. Win rate = won ÷ (won + lost).</div>
      </Section>
      <Section title="Storage consumption" id="storage" exportHref={exportHref}>
        <HBars rows={d.storage.byCategory} label="category" value="bytes" fmt={bytes} />
      </Section>
    </div>
    <Section title="Agent performance" id="agent-performance" exportHref={exportHref}>
      <Table cols={[['name', 'Member'], ['role', 'Role', null, (v, r) => r.custom_role_name || String(v).replace(/_/g, ' ')], ['replies_sent', 'Replies sent', 'r', n], ['customers_assigned', 'Customers assigned', 'r', n],
        ['leads', 'Leads', 'r', n], ['won', 'Won', 'r', n], ['conversion_pct', 'Conversion', 'r', p], ['last_action_at', 'Last action', null, when]]} rows={d.agents} empty="No team members." />
      <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 6 }}>Replies sent counts messages sent from Chats by that person in the period (failed sends are not counted). Customers assigned is the current number.</div>
    </Section>
    <Section title="Campaign performance" id="campaigns" exportHref={exportHref}>
      <Table cols={[['name', 'Campaign'], ['created_at', 'Created', null, when], ['recipients', 'Recipients', 'r', n], ['sent', 'Sent', 'r', n], ['delivered', 'Delivered', 'r', n], ['read', 'Read', 'r', n], ['failed', 'Failed', 'r', n], ['delivery_pct', 'Delivery', 'r', p], ['read_pct', 'Read rate', 'r', p]]} rows={d.campaigns} empty="No campaigns created in this period." />
    </Section>
    <Section title="Automation performance" id="automations" exportHref={exportHref}>
      <Table cols={[['name', 'Automation'], ['automation_status', 'Status'], ['runs', 'Runs', 'r', n], ['completed', 'Completed', 'r', n], ['failed', 'Failed', 'r', n], ['in_progress', 'Waiting', 'r', n], ['customers', 'Customers', 'r', n], ['success_pct', 'Success', 'r', p]]} rows={d.automations} empty="No automations yet." />
    </Section>
  </>);
}

function PlatformReport({ d, exportHref, onOpenBusiness }) {
  const t = d.totals;
  return (<>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
      <Stat label="Businesses" value={n(t.businesses)} sub={`${n(t.active)} active · ${n(t.suspended)} suspended · ${n(t.onboarding)} onboarding`} />
      <Stat label="Employees" value={n(t.employees)} sub="active members (counted once)" />
      <Stat label="Customers" value={n(t.customers)} />
      <Stat label="Conversations" value={n(t.conversations)} sub={`everyone who ever chatted, saved in Contacts or not · ${n(t.messages_in_range)} messages in period`} />
      <Stat label="Leads in period" value={n(t.leads_in_range)} />
      <Stat label="Storage" value={bytes(t.storageUsedBytes)} sub={`of ${bytes(t.storageAllocatedBytes)} allocated`} />
    </div>
    <Section title="Platform activity" id="daily-activity" exportHref={exportHref}>
      <DayBars data={d.activity} series={[{ key: 'messages', label: 'Messages', color: S1 }, { key: 'leads', label: 'Leads', color: S2 }]} />
    </Section>
    <Section title="Business-wise usage" id="businesses" exportHref={exportHref}>
      <Table cols={[['name', 'Business', null, (v, r) => onOpenBusiness ? <button onClick={() => onOpenBusiness(r.id, 'reports')} style={{ border: 'none', background: 'none', padding: 0, color: C.primary, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, fontSize: 12.5 }}>{v}</button> : v],
        ['status', 'Status', null, (v) => (v === 'paused' ? 'suspended' : v)], ['employees', 'Employees', 'r', n], ['customers', 'Customers', 'r', n], ['conversations', 'Conversations', 'r', n],
        ['messages', 'Messages (period)', 'r', n], ['leads', 'Leads (period)', 'r', n], ['automation_runs', 'Automation runs', 'r', n],
        ['storage_used_bytes', 'Storage', 'r', (v, r) => `${bytes(v)}${r.storage_pct != null ? ` · ${r.storage_pct}%` : ''}`], ['last_message_at', 'Last message', null, when]]} rows={d.businesses} />
    </Section>
  </>);
}

export default function ReportsPage({ mode = 'business', user, bizActions = [], onOpenBusiness }) {
  const platform = mode === 'platform';
  const can = (a) => user?.role === 'admin' || bizActions.includes(a);
  const today = new Date();
  const [range, setRange] = useState(() => { const f = new Date(today); f.setDate(f.getDate() - 29); return { from: iso(f), to: iso(today) }; });
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showExports, setShowExports] = useState(false);
  const [bump, setBump] = useState(0);
  const load = useCallback(() => {
    setBusy(true); setErr('');
    (platform ? api.reports.platform(range) : api.reports.business(range)).then(setD).catch(e => setErr(e.message)).finally(() => setBusy(false));
  }, [platform, range]);
  useEffect(() => { load(); }, [load]);
  const preset = (days) => { const f = new Date(); f.setDate(f.getDate() - (days - 1)); setRange({ from: iso(f), to: iso(new Date()) }); };
  const canExport = platform ? user?.role === 'admin' : can('reports.export');
  const href = (params) => api.reports.exportUrl({ ...range, ...params }, platform);
  const exportHref = canExport ? (section) => href({ format: 'csv', section }) : null;
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <div><h1 style={{ margin: 0, fontSize: 22, color: C.text, display: 'flex', gap: 8, alignItems: 'center' }}><BarChart3 size={20} /> {platform ? 'Platform reports' : 'Reports'}</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.textMuted }}>{platform ? 'All businesses on Rarevo.' : 'This business only.'} Days follow {d ? d.range.timezone : 'the business time zone'}.</p></div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {[[7, '7 days'], [30, '30 days'], [90, '90 days']].map(([k, l]) => <button key={k} style={btn()} onClick={() => preset(k)}>{l}</button>)}
          <label style={{ fontSize: 12, color: C.textSecondary }}>From <input aria-label="From" type="date" style={inp} value={range.from} max={range.to} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
          <label style={{ fontSize: 12, color: C.textSecondary }}>To <input aria-label="To" type="date" style={inp} value={range.to} min={range.from} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
          <button style={btn()} onClick={load} aria-label="Refresh"><RefreshCw size={13} /></button>
          {canExport && <><a style={btn('primary')} href={href({ format: 'xlsx' })}><Download size={13} /> Excel</a><a style={btn()} href={href({ format: 'csv' })}><Download size={13} /> CSV</a></>}
          {canExport && !platform && <button style={btn()} onClick={async () => { try { await api.exports.start({ kind: 'report', format: 'xlsx', params: range }); setShowExports(true); setBump(b => b + 1); } catch (e) { setErr(e.message); } }}>Excel in background</button>}
        </div>
      </div>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5 }}>{err}</div>}
      {showExports && !platform && <ExportsPanel bump={bump} />}
      {!d ? <div style={{ padding: 40, textAlign: 'center', color: C.textMuted }}>{busy ? 'Building report…' : ''}</div>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 12, opacity: busy ? 0.6 : 1 }}>
          {platform ? <PlatformReport d={d} exportHref={exportHref} onOpenBusiness={onOpenBusiness} /> : <BusinessReport d={d} exportHref={exportHref} />}
        </div>}
    </div>);
}
