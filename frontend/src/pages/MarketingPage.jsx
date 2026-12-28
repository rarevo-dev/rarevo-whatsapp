// Marketing: find messages many customers send in the same words (an ad's
// pre-filled text, a QR / Instagram / website link message), turn them into
// editable categories, reply to each category with its own automation, name
// your Meta ads, and pull the list of customer numbers with message counts.
import { useState, useEffect, useCallback } from 'react';
import { Target, Sparkles, Tags, Megaphone, Phone, Plus, Trash2, X, RefreshCw, Download, Pencil, Check, Users, Search, ExternalLink } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, PAGE_WIDTH } from '../constants.js';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadowSm, fontFamily: FONT };
const btn = (k = 'ghost') => ({ height: 34, padding: '0 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', flexShrink: 0,
  border: k === 'primary' ? 'none' : `1.5px solid ${k === 'danger' ? '#FCA5A5' : C.border}`, background: k === 'primary' ? C.primary : C.cardBg, color: k === 'primary' ? '#fff' : k === 'danger' ? '#B91C1C' : C.text });
const sm = (k) => ({ ...btn(k), height: 28, padding: '0 9px', fontSize: 12 });
const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '7px 9px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text, boxSizing: 'border-box', height: 34 };
const lbl = { fontSize: 12, fontWeight: 700, color: C.textSecondary, display: 'block', margin: '12px 0 4px' };
const th = { textAlign: 'left', padding: '9px 12px', position: 'sticky', top: 0, background: C.surfaceAlt, color: C.textSecondary, fontSize: 11.5, fontWeight: 700, zIndex: 1, whiteSpace: 'nowrap', borderBottom: `1px solid ${C.border}` };
const td = { padding: '9px 12px', verticalAlign: 'top', fontSize: 12.5, color: C.text, borderBottom: `1px solid ${C.border}` };
const fmt = (t) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const phone = (n) => '+' + String(n || '').replace(/^\+/, '');
const KINDS = [['marketing', 'Marketing'], ['enquiry', 'Enquiry'], ['support', 'Support'], ['customer', 'Existing customer'], ['other', 'Other']];
const KIND_C = { marketing: ['#DBEAFE', '#1E40AF'], enquiry: ['#DCFCE7', '#166534'], support: ['#FEF3C7', '#92400E'], customer: ['#EDE9FE', '#5B21B6'], other: ['#F1F5F9', '#475569'] };
const COLORS = ['#2563eb', '#16a34a', '#dc2626', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#475569'];
const PERIODS = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']];

const Pill = ({ bg, fg, children }) => <span style={{ background: bg, color: fg, fontWeight: 700, fontSize: 11.5, padding: '2px 8px', borderRadius: 6, whiteSpace: 'nowrap' }}>{children}</span>;
const Dot = ({ c }) => <span style={{ width: 10, height: 10, borderRadius: 2, background: c, display: 'inline-block', flexShrink: 0 }} />;
const CatTag = ({ cat }) => cat ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12, color: C.text }}><Dot c={cat.color || '#2563eb'} />{cat.name}</span> : <span style={{ color: C.textMuted }}>—</span>;
const Empty = ({ children }) => <div style={{ padding: '36px 16px', textAlign: 'center', color: C.textMuted, fontSize: 13 }}>{children}</div>;
const Err = ({ e }) => e ? <div role="alert" style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', borderRadius: 6, padding: '8px 12px', fontSize: 12.5, margin: '10px 0' }}>{e}</div> : null;

function Modal({ title, onClose, children, width = 560 }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()} style={{ ...card, width, maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto', padding: '18px 22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <h3 style={{ margin: 0, fontSize: 17, color: C.text }}>{title}</h3>
          <button aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
        </div>{children}
      </div>
    </div>);
}

// ── Category editor ─────────────────────────────────────────────────────────
const blankCat = () => ({ name: '', kind: 'marketing', color: '#2563eb', match_mode: 'similar', threshold: 0.8, samples: [], keywords: [], priority: 0, active: true, automation_id: '', notes: '', apply_days: 30 });
function CategoryEditor({ initial, automations, onSaved, onClose }) {
  const [c, setC] = useState(() => ({ ...blankCat(), ...initial, automation_id: initial?.automation_id || '' }));
  const [samplesText, setSamplesText] = useState(() => (initial?.samples || []).join('\n'));
  const [kwText, setKwText] = useState(() => (initial?.keywords || []).join(', '));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k, v) => setC(x => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErr('');
    const body = { ...c, samples: samplesText.split('\n').map(x => x.trim()).filter(Boolean), keywords: kwText.split(',').map(x => x.trim()).filter(Boolean), automation_id: c.automation_id || null };
    try { const r = c.id ? await api.marketing.updateCategory(c.id, body) : await api.marketing.createCategory(body); onSaved(r); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={c.id ? 'Edit category' : 'New category'} onClose={onClose} width={680}>
      <p style={{ margin: '2px 0 0', fontSize: 12.5, color: C.textSecondary }}>Every incoming message is checked against your categories. A message joins this category when it is worded like one of the example messages, or contains one of the keywords.</p>
      <Err e={err} />
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
        <div><label style={lbl}>Name</label><input aria-label="Category name" style={{ ...inp, width: '100%' }} value={c.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Jute bags – Instagram ad" /></div>
        <div><label style={lbl}>Type</label><select aria-label="Category type" style={{ ...inp, width: '100%' }} value={c.kind} onChange={e => set('kind', e.target.value)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      </div>
      <label style={lbl}>Colour</label>
      <div style={{ display: 'flex', gap: 6 }}>{COLORS.map(col => <button key={col} aria-label={`Colour ${col}`} onClick={() => set('color', col)} style={{ width: 26, height: 26, borderRadius: 6, background: col, cursor: 'pointer', border: c.color === col ? `2px solid ${C.text}` : '2px solid transparent', boxShadow: c.color === col ? '0 0 0 2px #fff inset' : 'none' }} />)}</div>
      <label style={lbl}>How to match</label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[['similar', 'Similar wording', 'Same words, small changes allowed'], ['exact', 'Exact text', 'Only the same text (case / emoji ignored)'], ['keywords', 'Keywords only', 'Any keyword in the message']].map(([v, l, d]) => (
          <button key={v} onClick={() => set('match_mode', v)} style={{ ...card, boxShadow: 'none', padding: '8px 12px', cursor: 'pointer', textAlign: 'left', borderColor: c.match_mode === v ? C.primary : C.border, background: c.match_mode === v ? C.primaryLight : C.cardBg, flex: '1 1 180px' }}>
            <b style={{ fontSize: 12.5, color: C.text }}>{l}</b><div style={{ fontSize: 11.5, color: C.textSecondary }}>{d}</div></button>))}
      </div>
      {c.match_mode !== 'keywords' && <>
        <label style={lbl}>Example messages <span style={{ fontWeight: 400 }}>(one per line — e.g. your ad's pre-filled text)</span></label>
        <textarea aria-label="Example messages" rows={4} style={{ ...inp, width: '100%', height: 'auto', resize: 'vertical' }} value={samplesText} onChange={e => setSamplesText(e.target.value)} placeholder={'Hello! Can I get more info on this?\nHi, I want to know about jute bags'} />
        {c.match_mode === 'similar' && <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, fontSize: 12.5, color: C.textSecondary }}>
          How close: <input aria-label="Similarity" type="range" min="0.5" max="1" step="0.05" value={c.threshold} onChange={e => set('threshold', Number(e.target.value))} style={{ flex: 1 }} />
          <b style={{ color: C.text, minWidth: 40 }}>{Math.round(c.threshold * 100)}%</b><span style={{ fontSize: 11.5 }}>of words must be the same</span></div>}
      </>}
      <label style={lbl}>Keywords <span style={{ fontWeight: 400 }}>(comma separated, optional{c.match_mode === 'keywords' ? '' : ' — also match'})</span></label>
      <input aria-label="Keywords" style={{ ...inp, width: '100%' }} value={kwText} onChange={e => setKwText(e.target.value)} placeholder="price, bulk order, catalogue" />
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 12 }}>
        <div><label style={lbl}>Reply with automation</label>
          <select aria-label="Linked automation" style={{ ...inp, width: '100%' }} value={c.automation_id || ''} onChange={e => set('automation_id', e.target.value)}>
            <option value="">No automatic reply</option>
            {automations.map(a => <option key={a.id} value={a.id}>{a.name}{a.status !== 'active' ? ' (not active)' : ''}</option>)}
          </select></div>
        <div><label style={lbl}>Priority</label><input aria-label="Priority" type="number" style={{ ...inp, width: '100%' }} value={c.priority} onChange={e => set('priority', e.target.value)} title="When two categories match equally, the higher priority wins" /></div>
        <div><label style={lbl}>Apply to last</label><select aria-label="Apply to last days" style={{ ...inp, width: '100%' }} value={c.apply_days} onChange={e => set('apply_days', Number(e.target.value))}>{PERIODS.map(([d, l]) => <option key={d} value={d}>{l.replace('Last ', '')}</option>)}</select></div>
      </div>
      <label style={lbl}>Notes</label>
      <input aria-label="Notes" style={{ ...inp, width: '100%' }} value={c.notes || ''} onChange={e => set('notes', e.target.value)} placeholder="Where this message comes from (ad, QR code, website button…)" />
      <label style={{ ...lbl, display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={c.active} onChange={e => set('active', e.target.checked)} /> Active (tag new messages and run the linked automation)</label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
        <button style={btn()} onClick={onClose}>Cancel</button>
        <button style={btn('primary')} disabled={busy} onClick={save}><Check size={14} />{busy ? 'Saving…' : 'Save category'}</button>
      </div>
    </Modal>);
}

function ContactsModal({ cat, days, onClose, navigate }) {
  const [rows, setRows] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { api.marketing.categoryContacts(cat.id, days).then(r => setRows(r.contacts)).catch(e => setErr(e.message)); }, [cat.id, days]);
  return (
    <Modal title={`Customers · ${cat.name}`} onClose={onClose} width={820}>
      <Err e={err} />
      {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No customers in this period.</Empty> :
        <div style={{ maxHeight: '60vh', overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 6, marginTop: 10 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr><th style={th}>Customer</th><th style={th}>Messages</th><th style={th}>Last message</th><th style={th}>When</th></tr></thead>
            <tbody>{rows.map(r => <tr key={r.contact_number}>
              <td style={td}><b>{r.name || '—'}</b><div style={{ color: C.textSecondary }}>{phone(r.contact_number)}</div></td>
              <td style={td}>{num(r.messages)}</td>
              <td style={{ ...td, maxWidth: 320 }}>{r.last_text}</td>
              <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(r.last_at)}{navigate && <div><button style={{ ...sm(), marginTop: 4 }} onClick={() => navigate(r.wa_number, r.contact_number)}>Open chat</button></div>}</td></tr>)}</tbody></table>
        </div>}
    </Modal>);
}

// ── Tabs ───────────────────────────────────────────────────────────────────
function FormatsTab({ days, onMakeCategory, reloadKey }) {
  const [min, setMin] = useState(3); const [th2, setTh] = useState(0.8);
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const load = useCallback(() => { setData(null); setErr(''); api.marketing.formats(days, min, th2).then(setData).catch(e => setErr(e.message)); }, [days, min, th2]);
  useEffect(() => { load(); }, [load, reloadKey]);
  return (<>
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '0 0 12px' }}>
      <span style={{ fontSize: 12.5, color: C.textSecondary }}>Messages sent by at least</span>
      <select aria-label="Minimum customers" style={inp} value={min} onChange={e => setMin(Number(e.target.value))}>{[2, 3, 5, 10, 20].map(n => <option key={n} value={n}>{n} customers</option>)}</select>
      <span style={{ fontSize: 12.5, color: C.textSecondary }}>with</span>
      <select aria-label="Similarity" style={inp} value={th2} onChange={e => setTh(Number(e.target.value))}>{[[1, 'the same words'], [0.9, '90% same words'], [0.8, '80% same words'], [0.7, '70% same words']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <span style={{ flex: 1 }} /><button style={btn()} onClick={load}><RefreshCw size={14} />Refresh</button>
    </div>
    <Err e={err} />
    {!data ? <Empty>Looking for repeated messages…</Empty> : !data.formats.length ? <div style={card}><Empty>No message was sent by {min}+ customers in the same words in this period ({num(data.scanned)} messages checked).<br />Pre-filled messages from ads, QR codes and links show up here once customers start using them.</Empty></div> :
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ fontSize: 12, color: C.textMuted }}>{num(data.scanned)} messages checked · {data.formats.length} repeated message{data.formats.length === 1 ? '' : 's'} found</div>
        {data.formats.map(f => (
          <div key={f.key} style={{ ...card, padding: '14px 16px', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 14, alignItems: 'start' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.text, wordBreak: 'break-word' }}>“{f.sample}”</div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12.5, color: C.textSecondary }}>
                <span><b style={{ color: C.text }}>{num(f.contacts)}</b> customers</span>
                <span><b style={{ color: C.text }}>{num(f.messages)}</b> messages</span>
                {f.fromAd > 0 && <span><Megaphone size={12} style={{ verticalAlign: -1 }} /> <b style={{ color: C.text }}>{num(f.fromAd)}</b> from Meta ads</span>}
                {f.variantCount > 1 && <span>{f.variantCount} ways of writing it</span>}
                <span>{fmt(f.first)} → {fmt(f.last)}</span>
              </div>
              {f.variants.length > 1 && <details style={{ marginTop: 8 }}><summary style={{ fontSize: 12, color: C.textSecondary, cursor: 'pointer' }}>See how customers wrote it</summary>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: C.text }}>{f.variants.map(v => <li key={v.text}>{v.text} <span style={{ color: C.textMuted }}>×{v.count}</span></li>)}</ul></details>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
              {f.category ? <><Pill bg="#DCFCE7" fg="#166534">In a category</Pill><CatTag cat={f.category} /></>
                : <button style={btn('primary')} onClick={() => onMakeCategory({ name: f.sample.split(/\s+/).slice(0, 5).join(' '), samples: f.variants.slice(0, 5).map(v => v.text), kind: f.fromAd ? 'marketing' : 'enquiry' })}><Plus size={14} />Make a category</button>}
            </div>
          </div>))}
      </div>}
  </>);
}

function CategoriesTab({ days, automations, onEdit, onNew, reloadKey, navigate }) {
  const [rows, setRows] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(''); const [show, setShow] = useState(null);
  const [test, setTest] = useState(''); const [testRes, setTestRes] = useState(undefined);
  const load = useCallback(() => { setErr(''); api.marketing.categories(days).then(r => setRows(r.categories)).catch(e => setErr(e.message)); }, [days]);
  useEffect(() => { load(); }, [load, reloadKey]);
  const toggle = async (c) => { setBusy(c.id); try { await api.marketing.updateCategory(c.id, { active: !c.active }); load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const del = async (c) => { if (!window.confirm(`Delete the category “${c.name}”? Messages keep their text; they just lose this category.`)) return; try { await api.marketing.deleteCategory(c.id); load(); } catch (e) { setErr(e.message); } };
  const rescan = async () => { setBusy('scan'); try { const r = await api.marketing.rescan(days); setErr(''); window.alert(`Checked ${num(r.checked)} messages · ${num(r.tagged)} are in a category · ${num(r.changed)} changed`); load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const runTest = async () => { if (!test.trim()) return; try { setTestRes((await api.marketing.testMessage(test)).match); } catch (e) { setErr(e.message); } };
  return (<>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <button style={btn('primary')} onClick={onNew}><Plus size={14} />New category</button>
      <button style={btn()} disabled={busy === 'scan'} onClick={rescan}><RefreshCw size={14} />{busy === 'scan' ? 'Checking…' : 'Re-check old messages'}</button>
      <span style={{ flex: 1 }} />
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flex: '1 1 320px', maxWidth: 520 }}>
        <input aria-label="Try a message" style={{ ...inp, flex: 1, minWidth: 0 }} value={test} onChange={e => { setTest(e.target.value); setTestRes(undefined); }} onKeyDown={e => e.key === 'Enter' && runTest()} placeholder="Try a message — which category would it go to?" />
        <button style={btn()} onClick={runTest}><Search size={14} />Test</button>
      </div>
    </div>
    {testRes !== undefined && <div style={{ ...card, padding: '8px 12px', marginBottom: 12, fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center' }}>{testRes ? <>Goes to <CatTag cat={testRes} /> <span style={{ color: C.textMuted }}>({testRes.by === 'keyword' ? 'keyword' : Math.round(testRes.score * 100) + '% same words'})</span></> : <span style={{ color: C.textSecondary }}>No category matches this message.</span>}</div>}
    <Err e={err} />
    {!rows ? <Empty>Loading…</Empty> : !rows.length ? <div style={card}><Empty>No categories yet. Open <b>Repeated messages</b> and press <b>Make a category</b>, or create one yourself.</Empty></div> :
      <div style={{ ...card, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
          <thead><tr><th style={th}>Category</th><th style={th}>Matches on</th><th style={th}>Customers</th><th style={th}>Messages</th><th style={th}>Last</th><th style={th}>Automatic reply</th><th style={th}>Status</th><th style={{ ...th, textAlign: 'right' }}> </th></tr></thead>
          <tbody>{rows.map(c => { const [bg, fg] = KIND_C[c.kind] || KIND_C.other; return (
            <tr key={c.id} style={{ opacity: c.active ? 1 : 0.6 }}>
              <td style={td}><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Dot c={c.color} /><b>{c.name}</b></div><div style={{ marginTop: 4 }}><Pill bg={bg} fg={fg}>{(KINDS.find(k => k[0] === c.kind) || [, c.kind])[1]}</Pill></div>{c.notes && <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 4 }}>{c.notes}</div>}</td>
              <td style={{ ...td, maxWidth: 300 }}>
                {c.match_mode !== 'keywords' && c.samples.length > 0 && <div title={c.samples.join('\n')} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>“{c.samples[0]}”{c.samples.length > 1 && <span style={{ color: C.textMuted }}> +{c.samples.length - 1}</span>}</div>}
                {c.keywords.length > 0 && <div style={{ color: C.textSecondary, marginTop: 2 }}>Keywords: {c.keywords.slice(0, 4).join(', ')}{c.keywords.length > 4 ? '…' : ''}</div>}
                <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 2 }}>{c.match_mode === 'similar' ? `${Math.round(c.threshold * 100)}% same words` : c.match_mode === 'exact' ? 'Exact text' : 'Keywords only'}</div></td>
              <td style={td}><button style={{ ...sm(), border: 'none', padding: 0, color: C.primary }} onClick={() => setShow(c)}><Users size={13} />{num(c.contacts)}</button></td>
              <td style={td}>{num(c.messages)}</td>
              <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(c.last_at)}</td>
              <td style={td}>{c.automation_id ? <span>{c.automation_name}{c.automation_status !== 'active' && <div><Pill bg="#FEF3C7" fg="#92400E">automation not active</Pill></div>}</span> : <span style={{ color: C.textMuted }}>None</span>}</td>
              <td style={td}><button style={sm()} disabled={busy === c.id} onClick={() => toggle(c)}>{c.active ? <><Check size={12} />Active</> : 'Paused'}</button></td>
              <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}><button style={sm()} onClick={() => onEdit(c)}><Pencil size={12} />Edit</button> <button style={sm('danger')} onClick={() => del(c)} aria-label={`Delete ${c.name}`}><Trash2 size={12} /></button></td>
            </tr>); })}</tbody></table>
      </div>}
    {show && <ContactsModal cat={show} days={days} onClose={() => setShow(null)} navigate={navigate} />}
    {automations.length === 0 && rows && rows.length > 0 && <p style={{ fontSize: 12, color: C.textMuted }}>Tip: create an automation with the trigger <b>Message category</b> (Automations page) to reply to these customers automatically.</p>}
  </>);
}

function AdsTab({ days, onMakeCategory }) {
  const [data, setData] = useState(null); const [err, setErr] = useState(''); const [edit, setEdit] = useState(null);
  const [tags, setTags] = useState([]); const [busy, setBusy] = useState(''); const [note, setNote] = useState('');
  useEffect(() => { api.tags.list().then(r => setTags(Array.isArray(r) ? r : r.tags || [])).catch(() => {}); }, []);
  const setCategory = async (a, tagId) => { setBusy(a.ad_id); setErr(''); try { const r = await api.chatbots.setAdCategory(a.ad_id, tagId || null); setNote(tagId ? `Saved. ${num(r.tagged)} customers were moved into this category.` : 'Saved. This ad gives no category.'); load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const sortNow = async () => { setBusy('sort'); setErr(''); try { const r = await api.marketing.sortAds(); setNote(r.sorted ? `${num(r.sorted)} ads sorted, ${num(r.people)} customers put in a category.` : 'No ad could be sorted by its words. Choose the category yourself.'); load(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const load = useCallback(() => { setErr(''); api.marketing.ads(days).then(setData).catch(e => setErr(e.message)); }, [days]);
  useEffect(() => { load(); }, [load]);
  const save = async () => { try { await api.marketing.renameAd(edit.ad_id, { name: edit.name, campaign: edit.campaign }); setEdit(null); load(); } catch (e) { setErr(e.message); } };
  return (<>
    <Err e={err} />
    {!data ? <Empty>Loading…</Empty> : <>
      <div style={{ fontSize: 12.5, color: C.textSecondary, marginBottom: 10 }}><b style={{ color: C.text }}>{num(data.totals.contacts)}</b> customers · <b style={{ color: C.text }}>{num(data.totals.messages)}</b> messages from ads. Every new customer gets the category of the ad, and your CRM receives the category and the ad name.</div>
      {data.ads.some(a => a.unsorted) && <div style={{ ...card, padding: '10px 14px', marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}><span style={{ flex: '1 1 240px' }}>{(n => `${n} ${n === 1 ? 'ad has' : 'ads have'} no category yet.`)(data.ads.filter(a => a.unsorted).length)}</span><button style={btn('primary')} disabled={busy === 'sort'} onClick={sortNow}>{busy === 'sort' ? 'Sorting…' : 'Sort by the ad text'}</button></div>}
      {note && <div role="status" style={{ fontSize: 13, color: '#065F46', marginBottom: 10 }}>{note}</div>}
      {!data.ads.length ? <div style={card}><Empty>No customers came from a Meta ad in this period.</Empty></div> :
        <div style={{ ...card, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
            <thead><tr><th style={th}>Ad</th><th style={th}>Category for customers</th><th style={th}>Customers</th><th style={th}>Messages</th><th style={th}>First → last</th><th style={th}>What customers sent</th><th style={{ ...th, textAlign: 'right' }}> </th></tr></thead>
            <tbody>{data.ads.map(a => (
              <tr key={a.ad_id}>
                <td style={{ ...td, minWidth: 220 }}>{edit && edit.ad_id === a.ad_id ? <div style={{ display: 'grid', gap: 6 }}>
                  <input aria-label="Ad name" autoFocus style={{ ...inp, width: '100%' }} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} placeholder="Your name for this ad" onKeyDown={e => e.key === 'Enter' && save()} />
                  <input aria-label="Campaign" style={{ ...inp, width: '100%' }} value={edit.campaign || ''} onChange={e => setEdit({ ...edit, campaign: e.target.value })} placeholder="Campaign (optional)" />
                  <div style={{ display: 'flex', gap: 6 }}><button style={sm('primary')} onClick={save}><Check size={12} />Save</button><button style={sm()} onClick={() => setEdit(null)}>Cancel</button></div></div>
                  : <><div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><b>{a.name || a.headline || (a.source_type === 'ad' ? 'Meta ad' : 'Ad')}</b><button aria-label="Rename ad" style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted, padding: 2 }} onClick={() => setEdit({ ad_id: a.ad_id, name: a.name || a.headline || '', campaign: a.campaign || '' })}><Pencil size={13} /></button></div>
                    {a.campaign && <div style={{ fontSize: 11.5, color: C.textSecondary }}>{a.campaign}</div>}
                    {a.name && a.headline && <div style={{ fontSize: 11.5, color: C.textMuted }}>Meta: {a.headline}</div>}
                    {a.body && <div style={{ fontSize: 12, color: C.textSecondary, maxWidth: 320 }}>{a.body.slice(0, 110)}{a.body.length > 110 ? '…' : ''}</div>}
                    {a.ad_id && <div style={{ fontSize: 12, color: C.textMuted }}>ID {a.ad_id}</div>}
                    {a.url && <a href={a.url} target="_blank" rel="noreferrer" style={{ fontSize: 11.5, color: C.primary, display: 'inline-flex', gap: 3, alignItems: 'center' }}>Open ad <ExternalLink size={11} /></a>}</>}</td>
                <td style={{ ...td, minWidth: 170 }}>{a.ad_id && <select aria-label={`Category for ${a.name || a.headline || a.ad_id}`} style={{ ...inp, width: '100%' }} disabled={busy === a.ad_id} value={a.tag_id || ''} onChange={e => setCategory(a, e.target.value)}>
                  <option value="">No category</option>{tags.map(t => <option key={t.id} value={t.id}>{t.category_name && t.category_name.toLowerCase() !== String(t.name).toLowerCase() ? `${t.category_name}: ${t.name}` : t.name}</option>)}</select>}
                  {a.tag_id && <div style={{ fontSize: 12, color: C.textSecondary, marginTop: 4 }}>{a.tag_auto ? 'Chosen from the ad text' : 'Chosen by you'}</div>}</td>
                <td style={td}><b>{num(a.contacts)}</b></td>
                <td style={td}>{num(a.messages)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(a.first_at)}<br />{fmt(a.last_at)}</td>
                <td style={{ ...td, maxWidth: 260 }}>{a.sample_text || <span style={{ color: C.textMuted }}>—</span>}</td>
                <td style={{ ...td, textAlign: 'right' }}>{a.sample_text && <button style={sm()} onClick={() => onMakeCategory({ name: a.name || 'Ad ' + a.ad_id, kind: 'marketing', samples: [a.sample_text], notes: `Meta ad ${a.ad_id}` })}><Tags size={12} />Auto-reply for this</button>}</td>
              </tr>))}</tbody></table>
        </div>}
    </>}
  </>);
}

function NumbersTab({ categories, ads, navigate }) {
  const [f, setF] = useState({ days: 90, source: 'all', q: '', min: 0, sort: 'last', page: 1, limit: 100 });
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v, page: k === 'page' ? v : 1 }));
  useEffect(() => { const t = setTimeout(() => { setErr(''); api.marketing.numbers(f).then(setData).catch(e => setErr(e.message)); }, f.q ? 300 : 0); return () => clearTimeout(t); }, [f]);
  const params = { days: f.days, source: f.source, q: f.q, min: f.min, sort: f.sort };
  const pages = data ? Math.max(1, Math.ceil(data.total / f.limit)) : 1;
  return (<>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 300 }}><Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: C.textMuted }} /><input aria-label="Search numbers" style={{ ...inp, width: '100%', paddingLeft: 28, borderColor: f.q ? '#059669' : undefined }} value={f.q} onChange={e => set('q', e.target.value)} placeholder="Search number or name" /></div>
      <select aria-label="Period" style={inp} value={f.days} onChange={e => set('days', e.target.value)}>{PERIODS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}<option value="all">All time</option></select>
      <select aria-label="Source" style={{ ...inp, borderColor: f.source !== 'all' ? '#059669' : undefined, background: f.source !== 'all' ? '#ECFDF5' : C.cardBg }} value={f.source} onChange={e => set('source', e.target.value)}>
        <option value="all">Everyone</option><option value="ad">Came from a Meta ad</option><option value="organic">Not from an ad</option>
        <option value="categorised">In any category</option><option value="uncategorised">In no category</option>
        {categories.length > 0 && <optgroup label="Category">{categories.map(c => <option key={c.id} value={`cat:${c.id}`}>{c.name}</option>)}</optgroup>}
        {ads.length > 0 && <optgroup label="Meta ad">{ads.map(a => <option key={a.ad_id} value={`ad:${a.ad_id}`}>{a.name || a.headline || a.ad_id}</option>)}</optgroup>}
      </select>
      <select aria-label="Minimum messages" style={inp} value={f.min} onChange={e => set('min', Number(e.target.value))}>{[[0, 'Any messages'], [1, '1+ from customer'], [2, '2+ from customer'], [5, '5+ from customer'], [10, '10+ from customer']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <select aria-label="Sort" style={inp} value={f.sort} onChange={e => set('sort', e.target.value)}><option value="last">Latest chat first</option><option value="first">Oldest first</option><option value="most">Most messages</option><option value="in">Most from customer</option></select>
      <span style={{ flex: 1 }} />
      <a style={{ ...btn(), textDecoration: 'none' }} href={api.marketing.numbersCsvUrl({ ...params, cols: 'basic' })}><Phone size={14} />Numbers only</a>
      <a style={{ ...btn('primary'), textDecoration: 'none' }} href={api.marketing.numbersCsvUrl(params)}><Download size={14} />Download CSV</a>
    </div>
    <Err e={err} />
    {!data ? <Empty>Loading…</Empty> : <>
      <div style={{ fontSize: 12.5, color: C.textSecondary, marginBottom: 8 }}><b style={{ color: C.text }}>{num(data.total)}</b> numbers · only numbers and message counts are shown here, no chat text.</div>
      {!data.numbers.length ? <div style={card}><Empty>No numbers match these filters.</Empty></div> :
        <div style={{ ...card, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
            <thead><tr><th style={th}>Number</th><th style={th}>Name</th><th style={th}>From customer</th><th style={th}>Sent by you</th><th style={th}>Total</th><th style={th}>First chat</th><th style={th}>Last chat</th><th style={th}>Meta ad</th><th style={th}>Category</th></tr></thead>
            <tbody>{data.numbers.map(n => (
              <tr key={n.contact_number}>
                <td style={{ ...td, fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{navigate ? <button style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: C.primary, fontFamily: 'monospace', fontSize: 12.5 }} onClick={() => navigate(n.wa_number, n.contact_number)}>{phone(n.contact_number)}</button> : phone(n.contact_number)}</td>
                <td style={td}>{n.name || <span style={{ color: C.textMuted }}>—</span>}</td>
                <td style={td}>{num(n.msgs_in)}</td><td style={td}>{num(n.msgs_out)}</td><td style={td}><b>{num(n.total)}</b></td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(n.first_at)}</td><td style={{ ...td, whiteSpace: 'nowrap' }}>{fmt(n.last_at)}</td>
                <td style={td}>{n.ad_id ? <Pill bg="#DBEAFE" fg="#1E40AF">{n.ad_name || n.ad_id}</Pill> : <span style={{ color: C.textMuted }}>—</span>}</td>
                <td style={td}><CatTag cat={n.category_id ? { name: n.category_name, color: n.category_color } : null} /></td>
              </tr>))}</tbody></table>
        </div>}
      {pages > 1 && <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', marginTop: 10, fontSize: 12.5 }}>
        <button style={sm()} disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>‹ Previous</button><span>Page {f.page} of {pages}</span><button style={sm()} disabled={f.page >= pages} onClick={() => set('page', f.page + 1)}>Next ›</button></div>}
    </>}
  </>);
}

const TABS = [['ads', 'Meta ads', Megaphone], ['formats', 'Repeated messages', Sparkles], ['categories', 'Message categories', Tags], ['numbers', 'Phone numbers', Phone]];
const ABOUT = {
  ads: 'Which ad brought each customer. Give the ad a name you know with the pencil, and choose the category its customers get.',
  formats: 'Messages that many customers send in the same words, such as the ready text of an ad or a QR code. Press Make a category to answer them all in one way.',
  categories: 'Groups of similar messages. Choose an automation that answers each group. Edit, pause or delete a group here; the chats stay.',
  numbers: 'Phone numbers with message counts. Filter by ad or category, then download the list.',
};

export default function MarketingPage({ navigate }) {
  const [tab, setTab] = useState('ads');
  const [days, setDays] = useState(30);
  const [sum, setSum] = useState(null);
  const [automations, setAutomations] = useState([]);
  const [cats, setCats] = useState([]); const [ads, setAds] = useState([]);
  const [editing, setEditing] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [msg, setMsg] = useState('');
  const go = (wa, contact) => { if (navigate && wa && contact) navigate(`chats/${wa}/${contact}`); };
  useEffect(() => { api.marketing.summary(days).then(setSum).catch(() => setSum(null)); }, [days, reloadKey]);
  useEffect(() => { api.chatbots.list().then(r => setAutomations(Array.isArray(r) ? r : (r.chatbots || r.items || []))).catch(() => {}); }, []);
  useEffect(() => { api.marketing.categories(days).then(r => setCats(r.categories)).catch(() => {}); api.marketing.ads(365).then(r => setAds(r.ads)).catch(() => {}); }, [days, reloadKey]);
  const saved = (r) => { setEditing(null); setReloadKey(k => k + 1); setMsg(r && r.scan ? `Saved · ${num(r.scan.tagged)} of ${num(r.scan.checked)} recent messages are now in a category` : 'Saved'); setTimeout(() => setMsg(''), 5000); };
  const pct = sum && sum.messages ? Math.round(sum.categorised / sum.messages * 100) : 0;
  const kpi = (l, v, s) => <div style={{ ...card, padding: '12px 14px', minWidth: 0 }}><div style={{ fontSize: 12, color: C.textSecondary, fontWeight: 700 }}>{l}</div><div style={{ fontSize: 22, fontWeight: 800, color: C.text, marginTop: 2 }}>{v}</div><div style={{ fontSize: 11.5, color: C.textMuted }}>{s}</div></div>;
  return (
    <div style={{ padding: '24px 28px', fontFamily: FONT, ...PAGE_WIDTH }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <h1 style={{ margin: 0, fontSize: 24, color: C.text, display: 'flex', alignItems: 'center', gap: 10 }}><Target size={22} />Marketing</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: C.textSecondary }}>See which ad or message brought each customer, and answer each kind of customer in its own way.</p>
        </div>
        <select aria-label="Period" style={inp} value={days} onChange={e => setDays(Number(e.target.value))}>{PERIODS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10, marginBottom: 16 }}>
        {kpi('Customer messages', sum ? num(sum.messages) : '…', sum ? `${num(sum.contacts)} customers` : '')}
        {kpi('From Meta ads', sum ? num(sum.ad_contacts) : '…', sum ? `of ${num(sum.contacts)} customers, from ${num(sum.ads)} ads` : '')}
        {kpi('Messages sorted', sum ? (sum.categories ? `${pct}%` : 'Not used') : '…', sum ? (sum.categories ? `${num(sum.categorised)} messages from ${num(sum.categorised_contacts)} customers` : 'make a message category to start') : '')}
        {kpi('Message categories', sum ? num(sum.categories) : '…', 'switched on')}
      </div>
      <div role="tablist" style={{ display: 'flex', gap: 0, borderBottom: `1px solid ${C.border}`, marginBottom: 16, overflowX: 'auto' }}>
        {TABS.map(([id, label, Icon]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{ border: 'none', borderBottom: `2px solid ${tab === id ? C.primary : 'transparent'}`, background: tab === id ? C.primaryLight : 'transparent', color: tab === id ? C.text : C.textSecondary, fontWeight: 700, fontSize: 13, padding: '10px 16px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: FONT, whiteSpace: 'nowrap', flexShrink: 0 }}><Icon size={15} />{label}</button>)}
      </div>
      <p style={{ margin: '0 0 14px', fontSize: 13.5, lineHeight: 1.5, color: C.textSecondary, maxWidth: 820 }}>{ABOUT[tab]}</p>
      {msg && <div role="status" style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', color: '#065F46', borderRadius: 6, padding: '8px 12px', fontSize: 12.5, marginBottom: 12 }}>{msg}</div>}
      {tab === 'formats' && <FormatsTab days={days} reloadKey={reloadKey} onMakeCategory={(init) => setEditing(init)} />}
      {tab === 'categories' && <CategoriesTab days={days} automations={automations} reloadKey={reloadKey} onEdit={setEditing} onNew={() => setEditing({})} navigate={navigate ? go : null} />}
      {tab === 'ads' && <AdsTab days={days} onMakeCategory={(init) => { setEditing(init); }} />}
      {tab === 'numbers' && <NumbersTab categories={cats} ads={ads} navigate={navigate ? go : null} />}
      {editing && <CategoryEditor initial={editing} automations={automations} onSaved={saved} onClose={() => setEditing(null)} />}
    </div>);
}
