// Requests for a new account. The Rarevo team guides the customer and marks it ready; the super admin approves it,
// which opens "Add business" filled in with the request, so the category and the options are chosen there.
import { useCallback, useEffect, useState } from 'react';
import { Plus, Phone, MessageCircle, Mail, BookOpen, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, relativeTime } from '../constants.js';
import { AddBusinessWizard, Modal, Field, Notice, btn, inputStyle } from './BusinessesPage.jsx';
import { NEEDS, NUMBERS } from './public/ui.jsx';

const STATUS = { new: ['New', '#B91C1C', '#FEF2F2'], contacted: ['Support is guiding', '#1D4ED8', '#EFF4FF'], ready: ['Ready to approve', '#92400E', '#FFF7E0'], approved: ['Account opened', '#047857', '#ECFDF5'], rejected: ['Rejected', '#52525B', '#F4F4F5'] };
const KINDS = [['', 'Everything'], ['account', 'New businesses'], ['service', 'New services']];
const CONNECT = { yes: 'Yes, they want it', no: 'Not needed', unsure: 'Not sure yet' };
const TABS = [['open', 'Open'], ['new', 'New'], ['contacted', 'Guiding'], ['ready', 'Ready'], ['approved', 'Opened'], ['rejected', 'Rejected']];
const STATUS_SERVICE = { contacted: 'We are working on it', ready: 'Nearly done', approved: 'Done' };
export const REQUESTS_CHANGED = 'rarevo:requests-changed';
const small = { fontSize: 14, color: C.textSecondary };
const act = (kind, extra) => btn(kind, { height: 40, fontSize: 14, ...extra });
const linkBtn = { ...act('ghost'), textDecoration: 'none' };

function AddRequest({ onClose, onSaved }) {
  const [v, setV] = useState({ businessName: '', contactName: '', phone: '', email: '', category: '', industry: '', website: '', numberStatus: 'unsure', message: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const put = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => { setBusy(true); setErr(''); try { await api.accountRequests.add(v); onSaved(); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const input = (k, label, extra) => <Field label={label}><input style={inputStyle} value={v[k]} onChange={put(k)} {...extra} /></Field>;
  return <Modal title="Add a request" subtitle="For a customer you spoke to. The super admin is told about it." onClose={onClose} footer={<><button style={btn()} onClick={onClose}>Cancel</button><button style={btn('primary')} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Add request'}</button></>}>
    {err && <Notice>{err}</Notice>}
    {input('businessName', 'Business name', { autoFocus: true })}{input('contactName', 'Contact person')}{input('phone', 'Phone number', { type: 'tel' })}{input('email', 'Email (becomes the login ID)', { type: 'email' })}
    <Field label="What they need"><select style={inputStyle} value={v.category} onChange={put('category')}><option value="">Not sure yet</option>{NEEDS.map(n => <option key={n.key} value={n.key}>{n.label}</option>)}</select></Field>
    <Field label="WhatsApp number"><select style={inputStyle} value={v.numberStatus} onChange={put('numberStatus')}>{NUMBERS.map(n => <option key={n.key} value={n.key}>{n.label}</option>)}</select></Field>
    <Field label="What they told you"><textarea style={{ ...inputStyle, height: 80, padding: 10 }} value={v.message} onChange={put('message')} /></Field>
  </Modal>;
}

function Request({ r, admin, onChange, onApprove, onOpenBusiness }) {
  const [note, setNote] = useState(r.note || ''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [sure, setSure] = useState('');
  const service = r.kind === 'service'; const [text, color, bg] = service && STATUS_SERVICE[r.status] ? [STATUS_SERVICE[r.status], ...STATUS[r.status].slice(1)] : STATUS[r.status]; const open = ['new', 'contacted', 'ready'].includes(r.status);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); onChange(); } catch (e) { setErr(e.message); } finally { setBusy(false); setSure(''); } };
  const save = (patch) => run(() => api.accountRequests.update(r.id, patch));
  const hello = `Hi ${r.contactName}, this is Rarevo. Thank you for your request for ${r.businessName}. When is a good time to ${service ? 'talk about it' : 'help you with the setup'}?`;
  return <article style={{ border: `1px solid ${C.border}`, borderRadius: 10, background: C.cardBg, padding: '18px 20px' }}>
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{r.businessName}</h2><span style={{ padding: '3px 10px', borderRadius: 6, background: bg, color, fontSize: 13.5, fontWeight: 600 }}>{text}</span><span style={{ padding: '3px 10px', borderRadius: 6, background: '#F4F4F5', color: '#3F3F46', fontSize: 13.5, fontWeight: 600 }}>{service ? 'New service' : 'New business'}</span><span style={{ flex: 1 }} /><span style={small}>{relativeTime(r.createdAt)}{service ? ', from their account' : r.source === 'team' ? `, added by ${r.createdBy || 'the team'}` : ', from the home page'}</span></div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px 24px', margin: '14px 0', fontSize: 15 }}>
      {[['Contact', r.contactName], ['Phone', `+${r.phone}`], ['Email', r.email], ...(service ? [] : [['Needs', r.categoryLabel], ['Number', NUMBERS.find(n => n.key === r.numberStatus)?.label]]), ['Connect website or backend', CONNECT[r.connect]], ['Business', [r.industry, r.website].filter(Boolean).join(', ')]].filter(x => x[1]).map(([k, v]) => <div key={k} style={{ minWidth: 0 }}><div style={{ fontSize: 13.5, color: C.textSecondary }}>{k}</div><div style={{ overflowWrap: 'anywhere', fontWeight: 500 }}>{v}</div></div>)}</div>
    {r.services.length > 0 && <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', margin: '0 0 14px' }} aria-label="Services they want">{r.services.map(s => <span key={s} style={{ padding: '5px 11px', borderRadius: 7, background: '#ECFDF5', color: '#065F46', fontSize: 14, fontWeight: 500 }}>{s}</span>)}</div>}
    {r.message && <p style={{ margin: '0 0 14px', padding: '10px 13px', background: C.surfaceAlt, borderRadius: 8, fontSize: 15, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{r.message}</p>}
    {err && <Notice>{err}</Notice>}
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <a style={linkBtn} href={`https://wa.me/${r.phone}?text=${encodeURIComponent(hello)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp</a><a style={linkBtn} href={`tel:+${r.phone}`}><Phone size={16} /> Call</a><a style={linkBtn} href={`mailto:${r.email}`}><Mail size={16} /> Email</a><span style={{ flex: 1 }} />
      {r.status === 'new' && <button style={act()} disabled={busy} onClick={() => save({ status: 'contacted' })}>I am guiding them</button>}
      {service && open && <button style={act('primary')} disabled={busy} onClick={() => save({ status: 'approved' })}>It is ready, tell the business</button>}
      {!service && ['new', 'contacted'].includes(r.status) && !admin && <button style={act('primary')} disabled={busy} onClick={() => save({ status: 'ready' })}>Ready, tell the super admin</button>}
      {!service && r.status === 'ready' && !admin && <span style={small}>The super admin was told.</span>}
      {open && admin && <><button style={act()} disabled={busy} onClick={() => (sure === 'reject' ? save({ status: 'rejected' }) : setSure('reject'))}>{sure === 'reject' ? 'Yes, reject' : 'Reject'}</button>{!service && <button style={act('primary')} disabled={busy} onClick={() => onApprove(r)}>Approve and open account</button>}</>}
      {r.status === 'rejected' && admin && <button style={act()} disabled={busy} onClick={() => save({ status: 'new' })}>Open again</button>}
      {(r.businessId || r.forBusinessId) && admin && <button style={act()} onClick={() => onOpenBusiness(r.businessId || r.forBusinessId)}>Open {r.createdBusiness || r.businessName}</button>}
      {!open && admin && <button style={act()} disabled={busy} onClick={() => (sure === 'delete' ? run(() => api.accountRequests.remove(r.id)) : setSure('delete'))}><Trash2 size={15} /> {sure === 'delete' ? 'Yes, erase these details' : 'Erase'}</button>}
    </div>
    {open && <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}><input aria-label={`Note about ${r.businessName}`} placeholder="Note for our team" value={note} onChange={e => setNote(e.target.value)} style={{ ...inputStyle, height: 40, fontSize: 14, flex: '1 1 220px', width: 'auto' }} />{note !== (r.note || '') && <button style={act()} disabled={busy} onClick={() => save({ note })}>Save note</button>}</div>}
    {!open && r.note && <div style={{ ...small, marginTop: 10 }}>Note: {r.note}</div>}
  </article>;
}

export default function AccountRequestsPage({ user, onOpenBusiness, onNavigate }) {
  const admin = user?.role === 'admin';
  const [tab, setTab] = useState('open'); const [kind, setKind] = useState(''); const [d, setD] = useState(null); const [err, setErr] = useState(''); const [modal, setModal] = useState(null);
  const load = useCallback(() => api.accountRequests.list(tab, kind).then(r => { setD({ ...r, tab: tab + kind }); setErr(''); }).catch(e => setErr(e.message)), [tab, kind]);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); window.dispatchEvent(new Event(REQUESTS_CHANGED)); };
  const n = d?.counts || {}; const count = (k) => (k === 'open' ? (n.new || 0) + (n.contacted || 0) + (n.ready || 0) : n[k] || 0);
  return <div style={{ padding: 'clamp(16px, 3vw, 30px)', fontFamily: FONT, color: C.text, width: '100%', maxWidth: 1180, margin: '0 auto' }}>
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 18 }}><div style={{ flex: '1 1 260px' }}><h1 style={{ margin: 0, fontSize: 26, fontWeight: 700 }}>Requests</h1><div style={{ ...small, marginTop: 3 }}>{admin ? 'New businesses to approve, and new services that your businesses ask for.' : 'Contact the customer and guide them. The super admin approves new businesses.'}</div></div>
      <button style={act()} onClick={() => onNavigate('connect-guide')}><BookOpen size={16} /> Connection guide</button><button style={act('primary')} onClick={() => setModal({ type: 'add' })}><Plus size={16} /> Add request</button></div>
    <div role="group" aria-label="Show" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}><select aria-label="Kind of request" value={kind} onChange={e => setKind(e.target.value)} style={{ ...inputStyle, width: 'auto', height: 40, fontSize: 14 }}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>{TABS.map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)} style={act('ghost', tab === k ? { background: C.primaryLight, borderColor: C.primary, color: C.primary } : {})}>{t} {count(k)}</button>)}</div>
    {err && <Notice>{err}</Notice>}
    {!d || d.tab !== tab + kind ? !err && <div style={{ ...small, padding: 40, textAlign: 'center' }}>Loading requests…</div> : d.items.length ? <div style={{ display: 'grid', gap: 12 }}>{d.items.map(r => <Request key={`${r.id}-${r.updatedAt}`} r={r} admin={admin} onChange={changed} onApprove={(x) => setModal({ type: 'approve', r: x })} onOpenBusiness={onOpenBusiness} />)}</div>
      : <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, background: C.cardBg, padding: '44px 20px', textAlign: 'center', ...small }}><div style={{ fontSize: 17, fontWeight: 700, color: C.text, marginBottom: 5 }}>No requests here</div>Requests from Create account on the home page, and from New services inside a business, appear here. You also get a notification.</div>}
    {modal?.type === 'add' && <AddRequest onClose={() => setModal(null)} onSaved={changed} />}
    {modal?.type === 'approve' && <AddBusinessWizard request={modal.r} canPickTeam onClose={() => setModal(null)} onCreated={changed} />}
  </div>;
}
