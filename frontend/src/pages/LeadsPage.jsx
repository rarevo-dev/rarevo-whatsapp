// Leads: list + filters, manual add, Excel/CSV import wizard with history, website lead forms.
import { useState, useEffect, useCallback } from 'react';
import { Inbox, Upload, Globe, Plus, Search, RefreshCw, X, Copy, Download, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT };
const btn = (k = 'ghost') => ({ height: 34, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6,
  border: k === 'primary' ? 'none' : `1.5px solid ${k === 'danger' ? '#FCA5A5' : C.border}`, background: k === 'primary' ? C.primary : C.cardBg, color: k === 'primary' ? '#fff' : k === 'danger' ? '#B91C1C' : C.text });
const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '7px 9px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text, boxSizing: 'border-box' };
const lbl = { fontSize: 12, fontWeight: 700, color: C.textSecondary, display: 'block', margin: '10px 0 4px' };
const th = { textAlign: 'left', padding: '8px 10px', position: 'sticky', top: 0, background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5, zIndex: 1, whiteSpace: 'nowrap' };
const td = { padding: '7px 10px', verticalAlign: 'top' };
const STATUS = { new: ['#E0F2FE', '#075985'], contacted: ['#EDE9FE', '#5B21B6'], qualified: ['#FEF3C7', '#92400E'], proposal: ['#FCE7F3', '#9D174D'], won: ['#DCFCE7', '#166534'], lost: ['#F1F5F9', '#475569'] };
const fmtWhen = (t) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const ACTION = { create: ['New', '#166534', '#DCFCE7'], update: ['Update', '#1E40AF', '#DBEAFE'], merge: ['Merge', '#1E40AF', '#DBEAFE'], skip: ['Skip (duplicate)', '#92400E', '#FEF3C7'], reject: ['Rejected', '#991B1B', '#FEE2E2'] };

function Modal({ title, onClose, children, width = 560 }) {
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
const Pill = ({ s }) => { const [bg, fg] = STATUS[s] || STATUS.new; return <span style={{ background: bg, color: fg, fontWeight: 700, fontSize: 11.5, padding: '2px 8px', borderRadius: 6, textTransform: 'capitalize' }}>{s}</span>; };

// ── Leads list ────────────────────────────────────────────────────────────
function LeadsList({ meta, canEdit, canAssign, onImport, onOpenCustomer }) {
  const [f, setF] = useState({ q: '', status: '', source: '', assigned: '', from: '', to: '', page: 1 });
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState(null);
  const remove = async (l) => { if (!window.confirm(`Delete the lead ${l.name || l.phone}? The contact and the chat stay.`)) return; try { await api.leads.remove(l.id); load(); } catch (e) { setErr(e.message); } };
  const load = useCallback(() => {
    const p = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v != null));
    api.leads.list(p).then(setD).catch(e => setErr(e.message));
  }, [f]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const set = (k, v) => setF(x => ({ ...x, [k]: v, page: k === 'page' ? v : 1 }));
  const update = async (id, body) => { try { await api.leads.update(id, body); load(); } catch (e) { setErr(e.message); } };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ ...inp, display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 220px' }}><Search size={14} color={C.textMuted} />
          <input aria-label="Search leads" value={f.q} onChange={e => set('q', e.target.value)} placeholder="Name, phone, email, product" style={{ border: 'none', outline: 'none', flex: 1, fontFamily: FONT, fontSize: 13, background: 'transparent', color: C.text }} /></div>
        <select aria-label="Status" style={inp} value={f.status} onChange={e => set('status', e.target.value)}><option value="">All statuses</option>{meta.statuses.map(s => <option key={s} value={s}>{s}</option>)}</select>
        <select aria-label="Source" style={inp} value={f.source} onChange={e => set('source', e.target.value)}><option value="">All sources</option>{meta.sources.map(s => <option key={s.source} value={s.source}>{s.source} ({s.n})</option>)}</select>
        {canAssign && <select aria-label="Assigned" style={inp} value={f.assigned} onChange={e => set('assigned', e.target.value)}><option value="">Anyone</option><option value="none">Unassigned</option><option value="me">Mine</option>{meta.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}
        <label style={{ fontSize: 12, color: C.textSecondary }}>Enquiry from <input aria-label="From" type="date" style={inp} value={f.from} onChange={e => set('from', e.target.value)} /></label>
        <label style={{ fontSize: 12, color: C.textSecondary }}>to <input aria-label="To" type="date" style={inp} value={f.to} onChange={e => set('to', e.target.value)} /></label>
        {canEdit && <button style={btn('primary')} onClick={() => setAdd(true)}><Plus size={14} /> Add lead</button>}
      </div>
      {d && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>{meta.statuses.map(s => <span key={s} style={{ cursor: 'pointer' }} onClick={() => set('status', f.status === s ? '' : s)}><Pill s={s} /> <b>{d.byStatus[s] || 0}</b></span>)}</div>}
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5 }}>{err}</div>}
      <div style={card}>
        {!d ? <div style={{ padding: 24, color: C.textMuted }}>Loading…</div> : d.leads.length === 0 ? (
          <div style={{ padding: 30, textAlign: 'center', color: C.textMuted, fontSize: 13 }}>No leads match.{canEdit && <> <button style={{ ...btn(), marginLeft: 8 }} onClick={onImport}><Upload size={13} /> Import from Excel/CSV</button></>}</div>
        ) : (
          <div style={{ maxHeight: '62vh', overflow: 'auto' }}>
            <table style={{ width: '100%', minWidth: 1000, borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead><tr>{['Enquiry', 'Customer', 'Source', 'Product / requirement', 'Status', 'Assigned', 'Tags', ...(canEdit ? [''] : [])].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
              <tbody>{d.leads.map(l => (
                <tr key={l.id} data-lead={l.id} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }} title={l.enquiry_raw ? `As written: ${l.enquiry_raw}` : ''}>{fmtWhen(l.enquiry_at)}</td>
                  <td style={td}><b style={{ color: C.text }}>{onOpenCustomer ? <button onClick={() => onOpenCustomer(l.phone)} title="Open the customer profile" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: C.primary, fontWeight: 700, fontFamily: FONT, fontSize: 'inherit' }}>{l.name || `+${l.phone}`}</button> : (l.name || '—')}</b><br /><span style={{ color: C.textMuted }}>+{l.phone}{l.email ? ` · ${l.email}` : ''}</span></td>
                  <td style={td}>{l.source || '—'}</td>
                  <td style={{ ...td, maxWidth: 260 }}>{l.product || ''}{l.requirement ? <div style={{ color: C.textMuted }}>{l.requirement}</div> : null}</td>
                  <td style={td}>{canEdit ? <select aria-label="Lead status" style={{ ...inp, padding: '3px 6px' }} value={l.status} onChange={e => update(l.id, { status: e.target.value })}>{meta.statuses.map(s => <option key={s}>{s}</option>)}</select> : <Pill s={l.status} />}</td>
                  <td style={td}>{canAssign ? <select aria-label="Assign" style={{ ...inp, padding: '3px 6px' }} value={l.assigned_user_id || ''} onChange={e => update(l.id, { assigned_user_id: e.target.value || null })}><option value="">Unassigned</option>{meta.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select> : (l.assigned_name || '—')}</td>
                  <td style={td}>{(l.tags || []).join(', ')}</td>
                  {canEdit && <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}><button style={{ ...btn(), padding: '0 9px' }} onClick={() => setEdit(l)}>Edit</button> <button aria-label={`Delete ${l.name || l.phone}`} style={{ ...btn(), padding: '0 9px', color: '#B91C1C' }} onClick={() => remove(l)}>Delete</button></td>}
                </tr>))}</tbody>
            </table>
          </div>)}
      </div>
      {d && d.pages > 1 && <div style={{ display: 'flex', gap: 10, justifyContent: 'center', alignItems: 'center', fontSize: 12.5 }}>
        <button style={btn()} disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>‹ Prev</button> Page {d.page} of {d.pages} · {d.total} leads
        <button style={btn()} disabled={f.page >= d.pages} onClick={() => set('page', f.page + 1)}>Next ›</button></div>}
      {edit && <AddLead lead={edit} meta={meta} canAssign={canAssign} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {add && <AddLead meta={meta} canAssign={canAssign} onClose={() => setAdd(false)} onSaved={() => { setAdd(false); load(); }} />}
    </div>);
}

function AddLead({ lead = null, meta, canAssign, onClose, onSaved }) {
  const [v, setV] = useState(() => ({ ...{ name: '', phone: '', email: '', enquiry_date: new Date().toISOString().slice(0, 10), enquiry_time: new Date().toTimeString().slice(0, 5), source: '', product: '', requirement: '', status: 'new', assigned_user_id: '', notes: '' }, ...Object.fromEntries(Object.entries(lead || {}).map(([k, x]) => [k, x ?? ''])) }));
  const [err, setErr] = useState('');
  const save = async () => { setErr(''); try { if (lead) await api.leads.update(lead.id, Object.fromEntries(['name', 'phone', 'email', 'source', 'product', 'requirement', 'status', ...(canAssign ? ['assigned_user_id'] : [])].filter(k => String(v[k] ?? '') !== String(lead[k] ?? '')).map(k => [k, v[k] === '' && k === 'assigned_user_id' ? null : v[k]]))); else await api.leads.create({ ...v, assigned_user_id: v.assigned_user_id || undefined }); onSaved(); } catch (e) { setErr(e.message); } };
  const F = (k, label, type = 'text') => (<><label style={lbl} htmlFor={`l-${k}`}>{label}</label><input id={`l-${k}`} type={type} style={{ ...inp, width: '100%' }} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></>);
  return (
    <Modal title={lead ? 'Edit lead' : 'Add lead'} onClose={onClose}>
      {F('name', 'Customer name')}{F('phone', 'Phone (with or without country code)')}{F('email', 'Email', 'email')}
      {!lead && <div style={{ display: 'flex', gap: 8 }}><div style={{ flex: 1 }}>{F('enquiry_date', 'Enquiry date', 'date')}</div><div style={{ flex: 1 }}>{F('enquiry_time', 'Time', 'time')}</div></div>}
      {F('source', 'Lead source')}{F('product', 'Product / service')}{F('requirement', 'Requirement')}
      <label style={lbl} htmlFor="l-st">Status</label><select id="l-st" style={{ ...inp, width: '100%' }} value={v.status} onChange={e => setV({ ...v, status: e.target.value })}>{meta.statuses.map(s => <option key={s}>{s}</option>)}</select>
      {canAssign && <><label style={lbl} htmlFor="l-as">Assign to</label><select id="l-as" style={{ ...inp, width: '100%' }} value={v.assigned_user_id} onChange={e => setV({ ...v, assigned_user_id: e.target.value })}><option value="">Unassigned</option>{meta.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></>}
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5, marginTop: 8 }}>{err}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}><button style={btn()} onClick={onClose}>Cancel</button><button style={btn('primary')} onClick={save}>Save lead</button></div>
    </Modal>);
}

// ── Import wizard ────────────────────────────────────────────────────────
function ImportWizard({ onClose, onDone }) {
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [up, setUp] = useState(null);
  const [mapping, setMapping] = useState({});
  const [opt, setOpt] = useState({ duplicates: 'skip', dateOrder: 'DMY', countryCode: '91', defaultSource: '', allowSeparate: false });
  const [check, setCheck] = useState(null);
  const [result, setResult] = useState(null);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const upload = (file) => run(async () => { const r = await api.imports.upload(file); setUp(r); setMapping(r.mapping); setStep(2); });
  const validate = () => run(async () => { setCheck(await api.imports.validate(up.import.id, { mapping, options: opt })); setStep(3); });
  const commit = () => run(async () => { setResult(await api.imports.commit(up.import.id, { mapping, options: opt })); setStep(4); onDone && onDone(); });
  const steps = ['Upload', 'Map columns', 'Check', 'Done'];
  return (
    <Modal title="Import leads from Excel / CSV" onClose={onClose} width={980}>
      <div style={{ display: 'flex', gap: 6, margin: '6px 0 12px' }}>{steps.map((s, i) => <span key={s} style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 6, background: step === i + 1 ? C.primary : C.surfaceAlt, color: step === i + 1 ? '#fff' : C.textSecondary }}>{i + 1}. {s}</span>)}</div>
      {err && <div role="alert" style={{ color: '#991B1B', background: '#FEF2F2', padding: '8px 10px', borderRadius: 6, fontSize: 13, marginBottom: 10 }}>{err}</div>}
      {step === 1 && (
        <div style={{ border: `2px dashed ${C.border}`, borderRadius: 6, padding: 30, textAlign: 'center' }}>
          <Upload size={28} color={C.textMuted} />
          <p style={{ fontSize: 13.5, color: C.text }}>Choose a <b>.xlsx</b>, <b>.csv</b>, <b>.tsv</b> or <b>.txt</b> file. The first row must be the column names.</p>
          <input aria-label="Choose file" type="file" accept=".xlsx,.csv,.tsv,.txt,.xls" disabled={busy} onChange={e => e.target.files[0] && upload(e.target.files[0])} />
          <p style={{ fontSize: 12, color: C.textMuted }}>Original enquiry dates and times are kept. Up to 50,000 rows / 20 MB. Old .xls files: save as .xlsx first.</p>
          {busy && <p>Reading file…</p>}
        </div>)}
      {step === 2 && up && (<>
        <div style={{ fontSize: 13, color: C.textSecondary }}><b style={{ color: C.text }}>{up.import.filename}</b> · {up.import.rows} rows. Columns were matched automatically; check them.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 8, margin: '10px 0' }}>
          {up.headers.map(h => (
            <label key={h} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, border: `1px solid ${C.border}`, borderRadius: 6, padding: 8 }}>
              <span><b>{h}</b> <span style={{ color: C.textMuted }}>e.g. {String(up.preview[0]?.[h] ?? '').slice(0, 30)}</span></span>
              <select aria-label={`Map ${h}`} style={inp} value={mapping[h] || ''} onChange={e => setMapping({ ...mapping, [h]: e.target.value })}>
                <option value="">— Don't import —</option>
                {up.fields.map(f => <option key={f.key} value={f.key}>{f.label}{f.required ? ' *' : ''}</option>)}
                <option value={`custom:${h}`}>Custom field "{h}"</option>
              </select>
            </label>))}
        </div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, background: C.surfaceAlt, padding: 10, borderRadius: 6 }}>
          <label>Duplicates (same phone): <select aria-label="Duplicates" style={inp} value={opt.duplicates} onChange={e => setOpt({ ...opt, duplicates: e.target.value })}>
            <option value="skip">Skip them</option><option value="update">Update existing with file values</option><option value="merge">Merge (fill empty fields, add notes/tags)</option><option value="separate">Import as separate leads</option></select></label>
          {opt.duplicates === 'separate' && <label><input type="checkbox" checked={opt.allowSeparate} onChange={e => setOpt({ ...opt, allowSeparate: e.target.checked })} /> Yes, create duplicate leads</label>}
          <label>Dates are <select aria-label="Date order" style={inp} value={opt.dateOrder} onChange={e => setOpt({ ...opt, dateOrder: e.target.value })}><option value="DMY">DD/MM/YYYY</option><option value="MDY">MM/DD/YYYY</option></select></label>
          <label>Country code for 10-digit numbers <input aria-label="Country code" style={{ ...inp, width: 60 }} value={opt.countryCode} onChange={e => setOpt({ ...opt, countryCode: e.target.value })} /></label>
          <label>Source if empty <input aria-label="Default source" style={{ ...inp, width: 140 }} value={opt.defaultSource} placeholder="e.g. Trade fair" onChange={e => setOpt({ ...opt, defaultSource: e.target.value })} /></label>
        </div>
        <h4 style={{ fontSize: 13, margin: '12px 0 6px' }}>Preview (first rows)</h4>
        <div style={{ maxHeight: 220, overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 6 }}>
          <table style={{ borderCollapse: 'collapse', fontSize: 12, minWidth: '100%' }}><thead><tr>{up.headers.map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>{up.preview.map((r, i) => <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>{up.headers.map(h => <td key={h} style={{ ...td, whiteSpace: 'nowrap' }}>{String(r[h] ?? '')}</td>)}</tr>)}</tbody></table>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}><button style={btn()} onClick={() => setStep(1)}>Back</button><button style={btn('primary')} disabled={busy} onClick={validate}>{busy ? 'Checking…' : 'Check all rows'}</button></div>
      </>)}
      {step === 3 && check && (<>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {[['New leads', check.counts.create, '#166534'], ['Update', check.counts.update + check.counts.merge, '#1E40AF'], ['Skipped duplicates', check.counts.skip, '#92400E'], ['Rejected', check.counts.reject, '#991B1B'], ['With warnings', check.counts.warnings, C.textSecondary]].map(([l, n, c]) => (
            <div key={l} style={{ ...card, padding: '8px 14px' }}><div style={{ fontSize: 11, color: C.textMuted, fontWeight: 700, textTransform: 'uppercase' }}>{l}</div><div data-count={l} style={{ fontSize: 22, fontWeight: 800, color: c }}>{n}</div></div>))}
        </div>
        <h4 style={{ fontSize: 13, margin: '12px 0 6px' }}>Rows that need attention</h4>
        {check.problems.length === 0 ? <div style={{ fontSize: 12.5, color: '#166534' }}><CheckCircle2 size={14} /> Every row is valid.</div> : (
          <div style={{ maxHeight: 300, overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 6 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}><thead><tr>{['Row', 'Result', 'Name', 'Phone', 'Why'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{check.problems.map(p => { const [t, fg, bg] = ACTION[p.action]; return (
                <tr key={p.row} style={{ borderTop: `1px solid ${C.border}` }}><td style={td}>{p.row}</td><td style={td}><span style={{ background: bg, color: fg, fontWeight: 700, padding: '1px 6px', borderRadius: 6 }}>{t}</span></td>
                  <td style={td}>{p.name || ''}</td><td style={td}>{p.phone || ''}</td><td style={{ ...td, color: C.textSecondary }}>{[...p.reasons, ...p.warnings].join('; ')}</td></tr>); })}</tbody></table>
          </div>)}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button style={btn()} onClick={() => setStep(2)}>Back to mapping</button>
          <button style={btn('primary')} disabled={busy || (check.counts.create + check.counts.update + check.counts.merge) === 0} onClick={commit}>{busy ? 'Importing…' : `Import ${check.counts.create + check.counts.update + check.counts.merge} rows`}</button>
        </div>
      </>)}
      {step === 4 && result && (
        <div style={{ textAlign: 'center', padding: 20 }}>
          <CheckCircle2 size={34} color="#16A34A" />
          <h3 style={{ margin: '8px 0' }}>Import finished</h3>
          <p data-result style={{ fontSize: 13.5 }}>{result.created} created · {result.updated} updated · {result.merged} merged · {result.skipped} skipped · {result.rejected} rejected</p>
          {(result.rejected + result.skipped + result.warnings) > 0 && <a href={api.imports.reportUrl(result.importId)} style={btn()} download><Download size={14} /> Download error report (CSV)</a>}
          <div style={{ marginTop: 14 }}><button style={btn('primary')} onClick={onClose}>Done</button></div>
        </div>)}
    </Modal>);
}

function ImportHistory({ reload }) {
  const [list, setList] = useState(null);
  useEffect(() => { api.imports.list().then(r => setList(r.imports)).catch(() => setList([])); }, [reload]);
  if (!list) return <div style={{ padding: 20, color: C.textMuted }}>Loading…</div>;
  return (
    <div style={card}>{list.length === 0 ? <div style={{ padding: 20, color: C.textMuted, fontSize: 13 }}>No imports yet.</div> : (
      <div style={{ maxHeight: '60vh', overflow: 'auto' }}><table style={{ width: '100%', minWidth: 820, borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr>{['When', 'File', 'By', 'Status', 'Created', 'Updated', 'Merged', 'Skipped', 'Rejected', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>{list.map(i => (
          <tr key={i.id} style={{ borderTop: `1px solid ${C.border}` }}>
            <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtWhen(i.created_at)}</td><td style={td}>{i.filename} <span style={{ color: C.textMuted }}>({i.row_count} rows)</span></td><td style={td}>{i.created_by_name}</td>
            <td style={{ ...td, textTransform: 'capitalize', fontWeight: 700 }}>{i.status === 'uploaded' ? 'Not imported' : i.status}</td>
            <td style={td}>{i.created}</td><td style={td}>{i.updated}</td><td style={td}>{i.merged}</td><td style={td}>{i.skipped}</td><td style={{ ...td, color: i.rejected ? '#B91C1C' : undefined }}>{i.rejected}</td>
            <td style={td}>{i.status === 'completed' && (i.rejected + i.skipped) > 0 && <a style={btn()} href={api.imports.reportUrl(i.id)} download><Download size={12} /> Report</a>}</td>
          </tr>))}</tbody></table></div>)}
    </div>);
}

// ── Website forms ─────────────────────────────────────────────────────────
function Forms({ meta, canManage }) {
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [secret, setSecret] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api.leadForms.list().then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!d) return <div style={{ padding: 20, color: C.textMuted }}>{err || 'Loading…'}</div>;
  const save = async (f) => {
    setErr('');
    try {
      if (f.id) await api.leadForms.update(f.id, f); else { const r = await api.leadForms.create(f); setSecret({ form: r.form, key: r.secretKey }); }
      setEdit(null); load();
    } catch (e) { setErr(e.message); }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p style={{ fontSize: 12.5, color: C.textMuted, margin: 0 }}>Connect your website's enquiry form. Every submission becomes a lead here (with time, page and UTM), duplicates within the set hours are merged, it can be assigned automatically and get a WhatsApp welcome template.</p>
      {canManage && <div><button style={btn('primary')} onClick={() => setEdit({ name: '', allowedOrigins: '', defaultSource: 'Website', dedupeHours: 24, assignMode: 'none', assignRoles: ['sales_agent', 'support_agent'], welcomeTemplate: '', active: true })}><Plus size={14} /> New website form</button></div>}
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5 }}>{err}</div>}
      {secret && <div style={{ ...card, padding: 12, background: '#F0FDF4', borderColor: '#86EFAC' }}>
        <b>Secret key for "{secret.form.name}"</b> (shown once, for server-to-server posting):
        <code data-secret style={{ display: 'block', margin: '6px 0', wordBreak: 'break-all' }}>{secret.key}</code>
        <button style={btn()} onClick={() => setSecret(null)}>I saved it</button></div>}
      {d.forms.map(f => <FormCard key={f.id} f={f} endpoint={d.endpointBase + f.publicId} canManage={canManage} onEdit={() => setEdit(f)} onRotate={async () => { const r = await api.leadForms.rotateKey(f.id); setSecret({ form: f, key: r.secretKey }); }} />)}
      {d.forms.length === 0 && <div style={{ ...card, padding: 20, color: C.textMuted, fontSize: 13 }}>No website forms yet.</div>}
      {edit && <FormEditor f={edit} meta={meta} onClose={() => setEdit(null)} onSave={save} />}
    </div>);
}

function FormCard({ f, endpoint, canManage, onEdit, onRotate }) {
  const [show, setShow] = useState(false);
  const html = `<form id="rarevo-lead">
  <input name="name" placeholder="Your name" required>
  <input name="phone" placeholder="WhatsApp number" required>
  <input name="email" type="email" placeholder="Email">
  <textarea name="message" placeholder="What do you need?"></textarea>
  <input name="website" style="display:none" tabindex="-1" autocomplete="off"><!-- spam trap -->
  <button>Send</button>
</form>
<script>
document.getElementById('rarevo-lead').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  data.page = location.pathname;
  new URLSearchParams(location.search).forEach((v, k) => { if (k.startsWith('utm_')) data[k] = v; });
  const r = await fetch('${endpoint}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  e.target.innerHTML = r.ok ? 'Thank you! We will contact you on WhatsApp.' : 'Sorry, please try again.';
});
</script>`;
  const curl = `curl -X POST '${endpoint}' -H 'Content-Type: application/json' -H 'X-Rarevo-Key: <secret key>' \\\n  -d '{"name":"Asha","phone":"9876543210","message":"Need 50 bags","source":"Landing page"}'`;
  return (
    <div style={{ ...card, padding: 14 }} data-form={f.id}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div><b style={{ fontSize: 14 }}>{f.name}</b> {f.active ? <span style={{ color: '#166534', fontWeight: 700, fontSize: 12 }}>● Active</span> : <span style={{ color: '#B91C1C', fontWeight: 700, fontSize: 12 }}>● Off</span>}
          <div style={{ fontSize: 12, color: C.textSecondary, marginTop: 3 }}>{f.submissions} submissions{f.lastSubmitAt ? ` · last ${fmtWhen(f.lastSubmitAt)}` : ''} · source "{f.defaultSource}" · {f.assignMode === 'round_robin' ? 'round-robin assignment' : f.assignMode === 'user' ? 'assigned to one person' : 'not assigned'} · duplicates merged within {f.dedupeHours} h{f.welcomeTemplate ? ` · welcome template "${f.welcomeTemplate}"` : ''}</div>
          <div style={{ fontSize: 12, color: C.textMuted }}>Allowed websites: {f.allowedOrigins.length ? f.allowedOrigins.join(', ') : 'none (server-to-server key only)'}</div></div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button style={btn()} onClick={() => setShow(s => !s)}>{show ? 'Hide' : 'Embed code'}</button>
          {canManage && <><button style={btn()} onClick={onEdit}>Edit</button><button style={btn()} onClick={onRotate}>New key</button></>}
        </div>
      </div>
      {show && (<div style={{ marginTop: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700 }}>1. Paste on your website (the site must be in "Allowed websites"):</div>
        <pre data-embed style={{ background: '#0F172A', color: '#E2E8F0', padding: 10, borderRadius: 6, fontSize: 11.5, overflow: 'auto', maxHeight: 260 }}>{html}</pre>
        <button style={btn()} onClick={() => navigator.clipboard?.writeText(html)}><Copy size={12} /> Copy HTML</button>
        <div style={{ fontSize: 12, fontWeight: 700, marginTop: 10 }}>2. Or post from your server / Zapier / Make with the secret key:</div>
        <pre style={{ background: '#0F172A', color: '#E2E8F0', padding: 10, borderRadius: 6, fontSize: 11.5, overflow: 'auto' }}>{curl}</pre>
      </div>)}
    </div>);
}

function FormEditor({ f, meta, onClose, onSave }) {
  const [v, setV] = useState({ ...f, allowedOrigins: Array.isArray(f.allowedOrigins) ? f.allowedOrigins.join('\n') : f.allowedOrigins });
  const S = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Modal title={f.id ? 'Edit website form' : 'New website form'} onClose={onClose}>
      <label style={lbl} htmlFor="fn">Name</label><input id="fn" style={{ ...inp, width: '100%' }} value={v.name} onChange={S('name')} placeholder="Website contact form" />
      <label style={lbl} htmlFor="fo">Allowed websites (one per line)</label><textarea id="fo" style={{ ...inp, width: '100%' }} rows={2} value={v.allowedOrigins} onChange={S('allowedOrigins')} placeholder="https://www.yoursite.com" />
      <label style={lbl} htmlFor="fs">Lead source</label><input id="fs" style={{ ...inp, width: '100%' }} value={v.defaultSource} onChange={S('defaultSource')} />
      <label style={lbl} htmlFor="fd">Merge repeat submissions within (hours)</label><input id="fd" type="number" style={{ ...inp, width: 100 }} value={v.dedupeHours} onChange={S('dedupeHours')} />
      <label style={lbl} htmlFor="fa">Assign new leads</label>
      <select id="fa" style={{ ...inp, width: '100%' }} value={v.assignMode} onChange={S('assignMode')}><option value="none">Don't assign</option><option value="round_robin">Round-robin between Sales/Support agents</option><option value="user">Always to one person</option></select>
      {v.assignMode === 'user' && <select aria-label="Assign to" style={{ ...inp, width: '100%', marginTop: 6 }} value={v.assignUserId || ''} onChange={S('assignUserId')}><option value="">Choose…</option>{meta.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}
      <label style={lbl} htmlFor="fw">WhatsApp welcome template (optional)</label><input id="fw" style={{ ...inp, width: '100%' }} value={v.welcomeTemplate || ''} onChange={S('welcomeTemplate')} placeholder="approved template name, e.g. welcome_lead" />
      <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 4 }}>WhatsApp only allows an approved template as the first message to a new customer.</div>
      <label style={{ ...lbl, display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={v.active} onChange={S('active')} /> Accepting submissions</label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}><button style={btn()} onClick={onClose}>Cancel</button><button style={btn('primary')} onClick={() => onSave(v)}>Save</button></div>
    </Modal>);
}

export default function LeadsPage({ user, bizActions = [], navigate }) {
  const isSuper = user?.role === 'admin';
  const can = (a) => isSuper || bizActions.includes(a);
  const [tab, setTab] = useState('leads');
  const [meta, setMeta] = useState(null);
  const [wizard, setWizard] = useState(false);
  const [bump, setBump] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => { api.leads.meta().then(setMeta).catch(e => setErr(e.message)); }, [bump]);
  if (err) return <div style={{ padding: 24, color: '#B91C1C', fontFamily: FONT }}>{err}</div>;
  if (!meta) return <div style={{ padding: 40, textAlign: 'center', color: C.textMuted, fontFamily: FONT }}>Loading leads…</div>;
  const tabs = [['leads', 'Leads', Inbox], ['imports', 'Import history', Upload], (can('settings.edit') || can('customers.view')) && ['forms', 'Website forms', Globe]].filter(Boolean);
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 12 }} key={bump}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div><h1 style={{ margin: 0, fontSize: 22, color: C.text, display: 'flex', gap: 8, alignItems: 'center' }}><Inbox size={20} /> Leads</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.textMuted }}>Enquiries from imports, your website and your team, with their original date and time.</p></div>
        <div style={{ display: 'flex', gap: 8 }}><button style={btn()} onClick={() => setBump(b => b + 1)}><RefreshCw size={14} /> Refresh</button>
          {can('customers.edit') && <button style={btn('primary')} onClick={() => setWizard(true)}><Upload size={14} /> Import Excel / CSV</button>}</div>
      </div>
      <div role="tablist" style={{ display: 'flex', gap: 6 }}>{tabs.map(([k, l, I]) => <button role="tab" aria-selected={tab === k} key={k} style={btn(tab === k ? 'primary' : 'ghost')} onClick={() => setTab(k)}><I size={13} /> {l}</button>)}</div>
      {tab === 'leads' && <LeadsList meta={meta} canEdit={can('customers.edit')} canAssign={can('chats.assign')} onImport={() => setWizard(true)} onOpenCustomer={navigate ? (p) => navigate(`customer/${p}`) : null} />}
      {tab === 'imports' && <ImportHistory reload={bump} />}
      {tab === 'forms' && <Forms meta={meta} canManage={can('settings.edit')} />}
      {wizard && <ImportWizard onClose={() => { setWizard(false); setBump(b => b + 1); }} onDone={() => {}} />}
    </div>);
}
