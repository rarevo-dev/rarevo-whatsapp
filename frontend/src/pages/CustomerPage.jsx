// One customer on one screen: details, leads, deals, follow-ups, automation & AI runs, campaigns,
// notes and the latest messages. Route: #/customer/<phone>
import { useState, useEffect, useCallback } from 'react';
import { User, MessageCircle, ArrowLeft, Trash2, Tag, Clock } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT, padding: '12px 14px' };
const btn = (k) => ({ height: 32, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6,
  border: k === 'primary' ? 'none' : `1.5px solid ${C.border}`, background: k === 'primary' ? C.primary : C.cardBg, color: k === 'primary' ? '#fff' : C.text });
const when = (t) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const Pill = ({ children, tone = 'neutral' }) => {
  const t = { good: ['#DCFCE7', '#166534'], bad: ['#FEE2E2', '#991B1B'], warn: ['#FEF3C7', '#92400E'], info: ['#DBEAFE', '#1E40AF'], neutral: ['#F1F5F9', '#475569'] }[tone];
  return <span style={{ background: t[0], color: t[1], fontWeight: 700, fontSize: 11, padding: '2px 7px', borderRadius: 6, whiteSpace: 'nowrap', textTransform: 'capitalize' }}>{children}</span>;
};
const toneOf = (s) => (/won|success|completed|read|delivered|sent|active|applied/i.test(s) ? 'good' : /fail|error|lost|stopped/i.test(s) ? 'bad' : /pending|paused|running|queued|new/i.test(s) ? 'warn' : 'neutral');
function Section({ title, count, children, empty }) {
  return (
    <section style={card} aria-label={title}>
      <h2 style={{ margin: '0 0 8px', fontSize: 14, color: C.text }}>{title}{count != null && <span style={{ color: C.textMuted, fontWeight: 600 }}> · {count}</span>}</h2>
      {count === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted }}>{empty}</div> : children}
    </section>);
}
const Row = ({ left, right, sub }) => (
  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '6px 0', borderTop: `1px solid ${C.border}`, fontSize: 12.5, color: C.text }}>
    <div style={{ flex: 1, minWidth: 0 }}>{left}{sub && <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 1 }}>{sub}</div>}</div>{right}
  </div>);

export default function CustomerPage({ phone, user, bizActions = [], navigate }) {
  const can = (a) => user?.role === 'admin' || bizActions.includes(a);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => { if (phone) api.customers.get(phone).then(setD).catch(e => setErr(e.message)); }, [phone]);
  useEffect(() => { load(); }, [load]);
  const addNote = async () => { try { await api.customers.addNote(phone, note); setNote(''); load(); } catch (e) { setErr(e.message); } };
  const delNote = async (id) => { try { await api.customers.deleteNote(phone, id); load(); } catch (e) { setErr(e.message); } };
  if (err && !d) return <div style={{ padding: 24, fontFamily: FONT }}><button style={btn()} onClick={() => window.history.back()}><ArrowLeft size={14} /> Back</button><div role="alert" style={{ color: '#B91C1C', marginTop: 12 }}>{err}</div></div>;
  if (!d) return <div style={{ padding: 40, textAlign: 'center', color: C.textMuted, fontFamily: FONT }}>Loading customer…</div>;
  const c = d.contact || {}; const s = d.stats || {};
  const wa = (c.waNumbers && c.waNumbers[0]) || (d.messages[0] && d.messages[0].wa_number);
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button style={btn()} onClick={() => window.history.back()}><ArrowLeft size={14} /> Back</button>
        <div style={{ width: 44, height: 44, borderRadius: 22, background: C.surfaceAlt, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><User size={20} color={C.textSecondary} /></div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ margin: 0, fontSize: 21, color: C.text }}>{d.name || `+${d.phone}`}</h1>
          <div style={{ fontSize: 12.5, color: C.textSecondary, marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span>+{d.phone}</span>
            {c.assignedName ? <span>· Assigned to <b>{c.assignedName}</b></span> : <span>· Unassigned</span>}
            {c.optedOut && <Pill tone="bad">opted out</Pill>}
            {s.within24h ? <Pill tone="good">can reply freely (24 h window open)</Pill> : <Pill tone="warn">needs an approved template</Pill>}
            {(c.tags || []).map(t => <span key={typeof t === 'string' ? t : t.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11.5 }}><Tag size={11} />{typeof t === 'string' ? t : t.name || t.id}</span>)}
          </div>
        </div>
        {wa && can('chats.view') && <button style={btn('primary')} onClick={() => navigate(`chats/${wa}/${d.phone}`)}><MessageCircle size={14} /> Open chat</button>}
      </div>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5 }}>{err}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        {[['Messages received', s.received], ['Messages sent', s.sent], ['Failed sends', s.failed], ['First contact', when(s.first_at)], ['Last message', when(s.last_at)]].map(([l, v]) => (
          <div key={l} style={card}><div style={{ fontSize: 11.5, color: C.textSecondary, fontWeight: 700 }}>{l}</div><div style={{ fontSize: typeof v === 'number' ? 20 : 13.5, fontWeight: 800, color: C.text, marginTop: 3 }}>{v ?? 0}</div></div>))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))', gap: 12, alignItems: 'start' }}>
        <Section title="Leads" count={d.leads.length} empty="No leads for this customer.">
          {d.leads.map(l => <Row key={l.id} left={<b>{l.product || l.requirement || l.name || 'Lead'}</b>} right={<Pill tone={toneOf(l.status)}>{l.status}</Pill>}
            sub={[l.source, `enquiry ${when(l.enquiry_at)}`, l.assigned_name && `→ ${l.assigned_name}`, l.notes && `“${String(l.notes).slice(0, 80)}”`].filter(Boolean).join(' · ')} />)}
        </Section>
        <Section title="Notes" count={null}>
          {can('customers.edit') && <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
            <textarea aria-label="New note" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note for your team…" style={{ flex: 1, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: 7, fontFamily: FONT, fontSize: 12.5, resize: 'vertical', background: C.cardBg, color: C.text }} />
            <button style={btn('primary')} disabled={!note.trim()} onClick={addNote}>Add</button></div>}
          {!d.notes.length ? <div style={{ fontSize: 12.5, color: C.textMuted }}>No notes yet.</div> : d.notes.map(n => (
            <Row key={n.id} left={<span style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span>} sub={`${n.author || 'Someone'} · ${when(n.created_at)}`}
              right={can('customers.edit') && <button aria-label="Delete note" onClick={() => delNote(n.id)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><Trash2 size={13} /></button>} />))}
        </Section>
        <Section title="Latest messages" count={d.messages.length} empty="No messages yet.">
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {d.messages.map(m => <Row key={m.id} left={<span><b style={{ color: m.direction === 'incoming' ? '#2563EB' : '#B45309' }}>{m.direction === 'incoming' ? 'Customer' : 'You'}:</b> {m.body || `[${m.message_type}]`}</span>}
              right={m.direction === 'outgoing' && <Pill tone={toneOf(m.status)}>{m.status}</Pill>} sub={`${when(m.timestamp)}${m.error_message ? ` · ${m.error_message}` : ''}`} />)}
          </div>
        </Section>
        <Section title="Follow-ups" count={d.followUps.length} empty="Not in any follow-up sequence.">
          {d.followUps.map(f => <Row key={f.id} left={<b>{f.sequence}</b>} right={<Pill tone={toneOf(f.status)}>{f.status}</Pill>}
            sub={[`step ${Math.min(f.step_index + (f.status === 'active' ? 1 : 0), f.steps)} of ${f.steps}`, f.status === 'active' && f.next_run_at && `next ${when(f.next_run_at)}`, f.stop_reason].filter(Boolean).join(' · ')} />)}
        </Section>
        <Section title="Automation runs" count={d.automationRuns.length} empty="No automation has run for this customer.">
          {d.automationRuns.map(r => <Row key={r.id} left={r.automation || 'Automation'} right={<Pill tone={toneOf(r.status)}>{r.status}</Pill>} sub={`${when(r.started_at)}${r.error_message ? ` · ${r.error_message}` : ''}`} />)}
        </Section>
        {d.agentRuns.length > 0 && <Section title="AI agent replies" count={d.agentRuns.length}>
          {d.agentRuns.map(r => <Row key={r.id} left={r.reply || r.agent} right={<Pill tone={toneOf(r.status)}>{r.status}</Pill>} sub={`${r.agent || ''} · ${when(r.started_at)}${r.error_message ? ` · ${r.error_message}` : ''}`} />)}
        </Section>}
        {d.deals.length > 0 && <Section title="Deals" count={d.deals.length} empty="No deals.">
          {d.deals.map(x => <Row key={x.id} left={<b>{x.title}</b>} right={<Pill tone={toneOf(x.status)}>{x.status}</Pill>} sub={[x.pipeline && `${x.pipeline} → ${x.stage}`, x.value != null && `${x.currency || ''} ${Number(x.value).toLocaleString()}`].filter(Boolean).join(' · ')} />)}
        </Section>}
        <Section title="Campaigns received" count={d.campaigns.length} empty="No campaigns sent to this customer.">
          {d.campaigns.map(x => <Row key={`${x.id}-${x.sent_at}`} left={x.name || `Broadcast #${x.id}`} right={<Pill tone={toneOf(x.status)}>{x.status}</Pill>} sub={`${when(x.sent_at)}${x.error_message ? ` · ${x.error_message}` : ''}`} />)}
        </Section>
        {c.customFields && Object.keys(c.customFields).length > 0 && <Section title="Custom fields" count={null}>
          {Object.entries(c.customFields).map(([k, v]) => <Row key={k} left={k} right={<b>{String(v)}</b>} />)}
        </Section>}
      </div>
      <div style={{ fontSize: 11.5, color: C.textMuted, display: 'flex', gap: 5, alignItems: 'center' }}><Clock size={12} /> Customer since {when(c.createdAt || s.first_at)}</div>
    </div>);
}
