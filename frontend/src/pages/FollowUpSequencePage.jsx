// Follow-up sequences: timed WhatsApp follow-ups for leads/contacts.
// List → editor (steps, working hours, stop rules) → enrolments with send history.
// The backend enforces Meta policy: outside the 24h window only approved templates are sent.
import { useState, useEffect, useCallback, Fragment } from 'react';
import { ListChecks, Plus, Trash2, X, Play, Square, RefreshCw, UserPlus, Clock, ChevronLeft } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT };
const btn = (k = 'ghost') => ({ height: 34, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6,
  border: k === 'primary' ? 'none' : `1.5px solid ${k === 'danger' ? '#FCA5A5' : C.border}`, background: k === 'primary' ? C.primary : C.cardBg, color: k === 'primary' ? '#fff' : k === 'danger' ? '#B91C1C' : C.text });
const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '7px 9px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text, boxSizing: 'border-box' };
const lbl = { fontSize: 12, fontWeight: 700, color: C.textSecondary, display: 'block', margin: '10px 0 4px' };
const th = { textAlign: 'left', padding: '8px 10px', position: 'sticky', top: 0, background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5, zIndex: 1, whiteSpace: 'nowrap' };
const td = { padding: '7px 10px', verticalAlign: 'top', fontSize: 12.5, color: C.text };
const STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN = { active: ['#DBEAFE', '#1E40AF'], completed: ['#DCFCE7', '#166534'], stopped: ['#F1F5F9', '#475569'], failed: ['#FEE2E2', '#991B1B'] };
const fmt = (t) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const Pill = ({ s }) => { const [bg, fg] = EN[s] || EN.stopped; return <span style={{ background: bg, color: fg, fontWeight: 700, fontSize: 11.5, padding: '2px 8px', borderRadius: 6, textTransform: 'capitalize' }}>{s}</span>; };

const blank = () => ({ name: '', active: true, trigger: 'manual', triggerSources: [], stopOnReply: true, stopOnStatus: ['won', 'lost'],
  workingHours: { enabled: true, start: '09:00', end: '19:00', days: [1, 2, 3, 4, 5, 6] },
  steps: [{ delayValue: 0, delayUnit: 'minutes', template: '', language: '', text: '' }] });

function Modal({ title, onClose, children, width = 520 }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()} style={{ ...card, width, maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto', padding: '18px 22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 17, color: C.text }}>{title}</h3>
          <button aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
        </div>{children}
      </div>
    </div>);
}

// ── Editor ────────────────────────────────────────────────────────────────
function Editor({ initial, templates, onSaved, onClose }) {
  const [s, setS] = useState(() => ({ ...blank(), ...initial, triggerSources: initial?.triggerSources || [] }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setS(x => ({ ...x, [k]: v }));
  const setStep = (i, k, v) => setS(x => ({ ...x, steps: x.steps.map((st, j) => (j === i ? { ...st, [k]: v } : st)) }));
  const setWh = (k, v) => setS(x => ({ ...x, workingHours: { ...x.workingHours, [k]: v } }));
  const toggle = (arr, v) => (arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const body = { ...s, triggerSources: s.triggerSources };
      const r = s.id ? await api.followUps.update(s.id, body) : await api.followUps.create(body);
      onSaved(r.sequence);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={s.id ? 'Edit follow-up sequence' : 'New follow-up sequence'} onClose={onClose} width={720}>
      <label style={lbl}>Name</label>
      <input aria-label="Sequence name" style={{ ...inp, width: '100%' }} value={s.name} onChange={e => set('name', e.target.value)} placeholder="e.g. New enquiry follow-up" />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div><label style={lbl}>Start when</label>
          <select aria-label="Start when" style={inp} value={s.trigger} onChange={e => set('trigger', e.target.value)}>
            <option value="manual">I enrol leads (or an automation does)</option>
            <option value="lead_created">A new lead is created</option>
          </select></div>
        {s.trigger === 'lead_created' && <div style={{ flex: 1, minWidth: 200 }}><label style={lbl}>Only leads from these sources (comma-separated, blank = any)</label>
          <input aria-label="Lead sources" style={{ ...inp, width: '100%' }} value={s.triggerSources.join(', ')} onChange={e => set('triggerSources', e.target.value.split(',').map(x => x.trim()).filter(Boolean))} placeholder="website, manual" /></div>}
        <label style={{ ...lbl, display: 'flex', alignItems: 'center', gap: 6, marginTop: 30 }}><input type="checkbox" checked={s.active} onChange={e => set('active', e.target.checked)} /> Active</label>
      </div>

      <label style={lbl}>Steps</label>
      <p style={{ margin: '0 0 6px', fontSize: 11.5, color: C.textMuted }}>The wait counts from the previous step (step 1: from enrolment). Free text only sends while the customer messaged in the last 24 hours; otherwise the approved template is used, so a template is required for messages that may go out later.</p>
      {s.steps.map((st, i) => (
        <div key={i} style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: 10, marginBottom: 8, background: C.surfaceAlt }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ fontSize: 12.5 }}>Step {i + 1}</b>
            <Clock size={13} color={C.textMuted} /> wait
            <input aria-label={`Step ${i + 1} wait`} type="number" min="0" style={{ ...inp, width: 70 }} value={st.delayValue} onChange={e => setStep(i, 'delayValue', e.target.value)} />
            <select aria-label={`Step ${i + 1} unit`} style={inp} value={st.delayUnit} onChange={e => setStep(i, 'delayUnit', e.target.value)}><option>minutes</option><option>hours</option><option>days</option></select>
            <select aria-label={`Step ${i + 1} template`} style={{ ...inp, flex: 1, minWidth: 180 }} value={st.template ? `${st.template}|${st.language || ''}` : ''}
              onChange={e => { const [t, l] = e.target.value.split('|'); setS(x => ({ ...x, steps: x.steps.map((q, j) => (j === i ? { ...q, template: t || '', language: l || '' } : q)) })); }}>
              <option value="">— no template (text only inside 24h) —</option>
              {templates.map(t => <option key={t.id} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
            </select>
            {s.steps.length > 1 && <button aria-label={`Remove step ${i + 1}`} style={btn('danger')} onClick={() => set('steps', s.steps.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}
          </div>
          <textarea aria-label={`Step ${i + 1} text`} rows={2} style={{ ...inp, width: '100%', marginTop: 6, resize: 'vertical' }} value={st.text || ''} onChange={e => setStep(i, 'text', e.target.value)}
            placeholder="Text to send inside the 24h window. {{name}} and {{first_name}} work." />
        </div>))}
      {s.steps.length < 20 && <button style={btn()} onClick={() => set('steps', [...s.steps, { delayValue: 1, delayUnit: 'days', template: '', language: '', text: '' }])}><Plus size={13} /> Add step</button>}

      <label style={lbl}>Working hours (business time zone)</label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
        <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={s.workingHours.enabled} onChange={e => setWh('enabled', e.target.checked)} /> Only send between</label>
        <input aria-label="Start time" type="time" style={inp} value={s.workingHours.start} onChange={e => setWh('start', e.target.value)} disabled={!s.workingHours.enabled} /> and
        <input aria-label="End time" type="time" style={inp} value={s.workingHours.end} onChange={e => setWh('end', e.target.value)} disabled={!s.workingHours.enabled} />
        {DAYS.map((d, i) => <label key={d} style={{ display: 'flex', gap: 3, alignItems: 'center' }}><input type="checkbox" disabled={!s.workingHours.enabled} checked={s.workingHours.days.includes(i)} onChange={() => setWh('days', toggle(s.workingHours.days, i))} />{d}</label>)}
      </div>

      <label style={lbl}>Stop rules</label>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12.5, alignItems: 'center' }}>
        <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="checkbox" checked={s.stopOnReply} onChange={e => set('stopOnReply', e.target.checked)} /> Stop when the customer replies</label>
        <span style={{ color: C.textMuted }}>· Stop when lead becomes:</span>
        {STATUSES.map(st => <label key={st} style={{ display: 'flex', gap: 3, alignItems: 'center', textTransform: 'capitalize' }}><input type="checkbox" checked={s.stopOnStatus.includes(st)} onChange={() => set('stopOnStatus', toggle(s.stopOnStatus, st))} />{st}</label>)}
      </div>
      <p style={{ fontSize: 11.5, color: C.textMuted, margin: '6px 0 0' }}>Customers who send STOP are opted out of every sequence automatically (START opts them back in).</p>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5, marginTop: 10 }}>{err}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
        <button style={btn()} onClick={onClose}>Cancel</button>
        <button style={btn('primary')} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save sequence'}</button>
      </div>
    </Modal>);
}

// ── Enrol leads ───────────────────────────────────────────────────────────
function EnrollModal({ seq, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [leads, setLeads] = useState([]);
  const [pick, setPick] = useState([]);
  const [phones, setPhones] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { const t = setTimeout(() => api.leads.list({ q, pageSize: 50 }).then(d => setLeads(d.leads || [])).catch(e => setMsg(e.message)), 200); return () => clearTimeout(t); }, [q]);
  const go = async () => {
    try {
      const r = await api.followUps.enroll(seq.id, { leadIds: pick, phones: phones.split(/[\s,;]+/).filter(Boolean) });
      const why = r.skipped.length ? ` · ${r.skipped.length} skipped (${[...new Set(r.skipped.map(x => x.reason || x.error))].join(', ')})` : '';
      setMsg(`Enrolled ${r.enrolled}${why}`); onDone();
    } catch (e) { setMsg(e.message); }
  };
  return (
    <Modal title={`Enrol in "${seq.name}"`} onClose={onClose} width={620}>
      <input aria-label="Search leads to enrol" style={{ ...inp, width: '100%' }} value={q} onChange={e => setQ(e.target.value)} placeholder="Search leads by name or phone" />
      <div style={{ maxHeight: 260, overflowY: 'auto', border: `1px solid ${C.border}`, marginTop: 8 }}>
        {leads.map(l => <label key={l.id} style={{ display: 'flex', gap: 8, padding: '6px 10px', fontSize: 12.5, borderBottom: `1px solid ${C.border}`, cursor: 'pointer' }}>
          <input type="checkbox" checked={pick.includes(l.id)} onChange={() => setPick(p => (p.includes(l.id) ? p.filter(x => x !== l.id) : [...p, l.id]))} />
          <b>{l.name || '—'}</b> <span style={{ color: C.textMuted }}>{l.phone}</span> <span style={{ marginLeft: 'auto', color: C.textMuted, textTransform: 'capitalize' }}>{l.status}</span></label>)}
        {!leads.length && <div style={{ padding: 14, color: C.textMuted, fontSize: 12.5 }}>No leads found.</div>}
      </div>
      <label style={lbl}>…or phone numbers (one per line)</label>
      <textarea aria-label="Phone numbers" rows={2} style={{ ...inp, width: '100%' }} value={phones} onChange={e => setPhones(e.target.value)} placeholder="9876543210" />
      {msg && <div role="status" style={{ fontSize: 12.5, marginTop: 8, color: C.text }}>{msg}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
        <button style={btn()} onClick={onClose}>Close</button>
        <button style={btn('primary')} disabled={!pick.length && !phones.trim()} onClick={go}><UserPlus size={13} /> Enrol {pick.length || ''}</button>
      </div>
    </Modal>);
}

// ── Enrolments for one sequence ───────────────────────────────────────────
function Enrollments({ seq, canEdit, onBack }) {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [enrol, setEnrol] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.followUps.enrollments(seq.id, status).then(d => setRows(d.enrollments)).catch(e => setErr(e.message)), [seq.id, status]);
  useEffect(() => { load(); }, [load]);
  const stop = async (id) => { try { await api.followUps.stop(id); load(); } catch (e) { setErr(e.message); } };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button style={btn()} onClick={onBack}><ChevronLeft size={14} /> All sequences</button>
        <h2 style={{ margin: 0, fontSize: 17, color: C.text }}>{seq.name}</h2>
        <select aria-label="Enrolment status" style={{ ...inp, marginLeft: 'auto' }} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All</option>{Object.keys(EN).map(s => <option key={s} value={s}>{s}</option>)}</select>
        <button style={btn()} onClick={load}><RefreshCw size={13} /> Refresh</button>
        {canEdit && <button style={btn('primary')} onClick={() => setEnrol(true)}><UserPlus size={13} /> Enrol leads</button>}
      </div>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5 }}>{err}</div>}
      <div style={{ ...card, maxHeight: '62vh', overflow: 'auto' }}>
        {!rows ? <div style={{ padding: 20, color: C.textMuted }}>Loading…</div> : !rows.length ? <div style={{ padding: 24, color: C.textMuted, fontSize: 13, textAlign: 'center' }}>Nobody enrolled yet.</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Customer</th><th style={th}>Status</th><th style={th}>Step</th><th style={th}>Next send</th><th style={th}>Enrolled</th><th style={th} /></tr></thead>
            <tbody>{rows.map(r => (<Fragment key={r.id}>
              <tr style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <td style={td}><b>{r.name || '—'}</b><div style={{ color: C.textMuted }}>{r.phone}</div></td>
                <td style={td}><Pill s={r.status} />{r.stop_reason && <div style={{ color: C.textMuted, fontSize: 11.5, marginTop: 2 }}>{r.stop_reason}</div>}</td>
                <td style={td}>{Math.min(r.step_index + (r.status === 'active' ? 1 : 0), seq.steps.length)} / {seq.steps.length}</td>
                <td style={td}>{r.status === 'active' ? fmt(r.next_run_at) : '—'}</td>
                <td style={td}>{fmt(r.created_at)}</td>
                <td style={td}>{canEdit && r.status === 'active' && <button style={btn('danger')} onClick={e => { e.stopPropagation(); stop(r.id); }}><Square size={12} /> Stop</button>}</td>
              </tr>
              {open === r.id && <tr><td colSpan={6} style={{ ...td, background: C.surfaceAlt }}>
                {(r.history || []).length ? (r.history || []).map((h, i) => <div key={i} style={{ fontSize: 12 }}>{fmt(h.at)} · step {Number(h.step) + 1} · <b>{h.result}</b>{h.kind ? ` (${h.kind})` : ''}{h.error ? ` — ${h.error}` : ''}</div>) : <span style={{ color: C.textMuted, fontSize: 12 }}>Nothing sent yet.</span>}
              </td></tr>}
            </Fragment>))}</tbody>
          </table>)}
      </div>
      {enrol && <EnrollModal seq={seq} onClose={() => setEnrol(false)} onDone={load} />}
    </div>);
}

export default function FollowUpSequencePage({ user, bizActions = [] }) {
  const can = (a) => user?.role === 'admin' || bizActions.includes(a);
  const canEdit = can('automations.edit');
  const [list, setList] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => api.followUps.list().then(d => setList(d.sequences)).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); api.templates.list({ status: 'APPROVED' }).then(t => setTemplates(Array.isArray(t) ? t : t.templates || [])).catch(() => {}); }, [load]);
  const toggle = async (s) => { try { await api.followUps.update(s.id, { ...s, active: !s.active }); load(); } catch (e) { setErr(e.message); } };
  const remove = async (s) => { if (!window.confirm(`Delete "${s.name}" and its enrolment history?`)) return; try { await api.followUps.remove(s.id); load(); } catch (e) { setErr(e.message); } };
  const runNow = async () => { try { const r = await api.followUps.runNow(); setNote(`Processed due steps: ${r.sent ?? 0} sent, ${r.failed ?? 0} failed, ${r.completed ?? 0} completed.`); load(); } catch (e) { setErr(e.message); } };
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div><h1 style={{ margin: 0, fontSize: 22, color: C.text, display: 'flex', gap: 8, alignItems: 'center' }}><ListChecks size={20} /> Follow-up Sequences</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.textMuted }}>Timed WhatsApp follow-ups that stop automatically on reply, on a won/lost lead, or when the customer sends STOP.</p></div>
        {!view && canEdit && <div style={{ display: 'flex', gap: 8 }}>
          <button style={btn()} onClick={runNow}><Play size={13} /> Send due now</button>
          <button style={btn('primary')} onClick={() => setEdit({})}><Plus size={14} /> New sequence</button></div>}
      </div>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5 }}>{err}</div>}
      {note && <div role="status" style={{ fontSize: 12.5, color: C.text }}>{note}</div>}
      {view ? <Enrollments seq={view} canEdit={can('customers.edit')} onBack={() => { setView(null); load(); }} /> : (
        <div style={card}>
          {!list ? <div style={{ padding: 24, color: C.textMuted }}>Loading…</div> : !list.length ? (
            <div style={{ padding: 30, textAlign: 'center', color: C.textMuted, fontSize: 13 }}>No sequences yet.{canEdit && <> <button style={{ ...btn('primary'), marginLeft: 8 }} onClick={() => setEdit({})}><Plus size={13} /> Create your first</button></>}</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Sequence</th><th style={th}>Starts</th><th style={th}>Steps</th><th style={th}>Active / done / stopped / failed</th><th style={th}>Status</th><th style={th} /></tr></thead>
              <tbody>{list.map(s => { const c = s.counts || {}; return (
                <tr key={s.id} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={td}><button onClick={() => setView(s)} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontWeight: 700, color: C.primary, fontFamily: FONT, fontSize: 13 }}>{s.name}</button></td>
                  <td style={td}>{s.trigger === 'lead_created' ? `New lead${s.triggerSources?.length ? ` (${s.triggerSources.join(', ')})` : ''}` : 'Manual / automation'}</td>
                  <td style={td}>{s.steps.length}</td>
                  <td style={td}>{c.active || 0} / {c.completed || 0} / {c.stopped || 0} / {c.failed || 0}</td>
                  <td style={td}>{canEdit ? <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input aria-label={`Active ${s.name}`} type="checkbox" checked={s.active} onChange={() => toggle(s)} />{s.active ? 'On' : 'Off'}</label> : (s.active ? 'On' : 'Off')}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    <button style={btn()} onClick={() => setView(s)}>Enrolments</button>{' '}
                    {canEdit && <><button style={btn()} onClick={() => setEdit(s)}>Edit</button>{' '}<button aria-label={`Delete ${s.name}`} style={btn('danger')} onClick={() => remove(s)}><Trash2 size={13} /></button></>}
                  </td>
                </tr>); })}</tbody>
            </table>)}
        </div>)}
      {edit && <Editor initial={edit} templates={templates} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>);
}
