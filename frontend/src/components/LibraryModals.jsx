import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const field = { display: 'block', width: '100%', boxSizing: 'border-box', height: 36, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '0 9px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text };
const label = { display: 'block', fontSize: 12, fontWeight: 700, color: C.textSecondary, marginBottom: 10 };
const button = (primary, off) => ({ height: 36, padding: '0 16px', borderRadius: 6, fontSize: 13, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : 'transparent', color: primary ? '#fff' : C.text });
const card = (on) => ({ textAlign: 'left', border: `1.5px solid ${on ? C.primary : C.border}`, background: on ? C.primaryLight : 'transparent', borderRadius: 8, padding: '10px 12px', cursor: 'pointer', fontFamily: FONT, color: C.text });

function Shell({ title, onClose, children }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT }}>
      <div role="dialog" aria-label={title} onClick={e => e.stopPropagation()} style={{ background: C.cardBg, borderRadius: 12, width: 680, maxWidth: '94vw', maxHeight: '90vh', overflowY: 'auto', padding: '18px 22px', boxShadow: '0 20px 50px rgba(0,0,0,.2)', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 17, flex: 1, color: C.text }}>{title}</h2>
          <button aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
const Err = ({ children }) => (children ? <div role="alert" style={{ color: '#B91C1C', fontSize: 13, margin: '10px 0' }}>{children}</div> : null);

/** Google account, spreadsheet and tab. Calls onChange with a full choice or null. */
function SheetPicker({ onChange }) {
  const [accounts, setAccounts] = useState(null);
  const [files, setFiles] = useState([]);
  const [tabs, setTabs] = useState([]);
  const [v, setV] = useState({ googleAccountId: '', spreadsheetId: '', spreadsheetName: '', sheetName: '' });
  const [err, setErr] = useState('');
  const set = (n) => { setV(n); onChange(n.googleAccountId && n.spreadsheetId && n.sheetName ? n : null); };
  useEffect(() => { api.googleIntegrations.list().then(a => setAccounts(Array.isArray(a) ? a : [])).catch(e => { setAccounts([]); setErr(e.message); }); }, []);
  const pickAccount = (id) => { set({ googleAccountId: id, spreadsheetId: '', spreadsheetName: '', sheetName: '' }); setFiles([]); setTabs([]); setErr(''); if (id) api.googleIntegrations.listSpreadsheets(id).then(setFiles).catch(e => setErr(e.message)); };
  const pickFile = (id) => { set({ ...v, spreadsheetId: id, spreadsheetName: files.find(f => f.id === id)?.name || '', sheetName: '' }); setTabs([]); if (id) api.googleIntegrations.listTabs(v.googleAccountId, id).then(setTabs).catch(e => setErr(e.message)); };
  if (!accounts) return <p style={{ fontSize: 13, color: C.textMuted }}>Loading…</p>;
  if (!accounts.length) return <p style={{ fontSize: 13, color: C.textSecondary }}>{err || <>No Google account is connected. Connect one in <a href="#/admin-settings/integrations/google" style={{ color: C.primary }}>Settings, Integrations</a>.</>}</p>;
  return (
    <>
      <label style={label}>Google account<select value={v.googleAccountId} onChange={e => pickAccount(e.target.value)} style={field}><option value="">Choose</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.accountLabel || `Google account ${a.id}`}</option>)}</select></label>
      {v.googleAccountId && <label style={label}>Spreadsheet<select value={v.spreadsheetId} onChange={e => pickFile(e.target.value)} style={field}><option value="">Choose</option>{files.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
      {v.spreadsheetId && <label style={label}>Tab<select value={v.sheetName} onChange={e => set({ ...v, sheetName: e.target.value })} style={field}><option value="">Choose</option>{tabs.map(t => <option key={t.title} value={t.title}>{t.title}</option>)}</select></label>}
      <Err>{err}</Err>
    </>
  );
}

export function AutomationLibraryModal({ onClose, onCreate }) {
  const [items, setItems] = useState(null);
  const [sel, setSel] = useState(null);
  const [name, setName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [useSheet, setUseSheet] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api.library.automations().then(d => setItems(d.items)).catch(e => { setItems([]); setErr(e.message); }); }, []);
  const choose = (i) => { setSel(i); setName(i.name); setKeyword(i.keyword || ''); };
  const off = busy || !sel || !name.trim() || (!sel.startsText && !keyword.trim()) || (useSheet && !sheet);
  const create = async () => {
    setBusy(true); setErr('');
    try { onCreate(await api.library.createAutomation({ key: sel.key, name, keyword, sheet: useSheet ? sheet : undefined })); } catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <Shell title="Ready-made flows" onClose={onClose}>
      {!items && <p style={{ fontSize: 13, color: C.textMuted }}>Loading…</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8, marginBottom: 14 }}>
        {(items || []).map(i => (
          <button key={i.key} aria-pressed={sel?.key === i.key} onClick={() => choose(i)} style={card(sel?.key === i.key)}>
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>{i.name}</div>
            <div style={{ fontSize: 12, color: C.textSecondary, marginTop: 3, lineHeight: 1.45 }}>{i.description}</div>
          </button>
        ))}
      </div>
      {sel && (
        <>
          <label style={label}>Name<input value={name} onChange={e => setName(e.target.value)} style={field} /></label>
          {sel.startsText
            ? <p style={{ fontSize: 13, color: C.textSecondary, margin: '0 0 12px', lineHeight: 1.5 }}>{sel.startsText}</p>
            : <label style={label}>Starts when the message contains any of these words<input value={keyword} onChange={e => setKeyword(e.target.value)} style={field} /></label>}
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: C.text, marginBottom: 10 }}><input type="checkbox" checked={useSheet} onChange={e => { setUseSheet(e.target.checked); setSheet(null); }} /> Also add each answer to a Google Sheet</label>
          {useSheet && (
            <>
              <SheetPicker onChange={setSheet} />
              <p style={{ fontSize: 12, color: C.textSecondary, margin: '0 0 12px' }}>Put these headings in row 1: {sel.columns.join(', ')}</p>
            </>
          )}
          <Err>{err}</Err>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'flex-end' }}>
            <span style={{ flex: 1, fontSize: 12, color: C.textSecondary }}>Created as a draft. Check the wording, then turn it on.</span>
            <button onClick={create} disabled={off} style={button(true, off)}>{busy ? 'Creating…' : 'Create flow'}</button>
          </div>
        </>
      )}
      {!sel && <Err>{err}</Err>}
    </Shell>
  );
}

export function TemplateLibraryModal({ accounts, onClose, onAdded }) {
  const [items, setItems] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [account, setAccount] = useState(String(accounts?.[0]?.id || ''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => { api.library.templates().then(d => setItems(d.items)).catch(e => { setItems([]); setErr(e.message); }); }, []);
  useEffect(() => { if (!account && accounts?.[0]) setAccount(String(accounts[0].id)); }, [accounts, account]);
  const toggle = (k) => setPicked(p => { const s = new Set(p); if (s.has(k)) s.delete(k); else s.add(k); return s; });
  const off = busy || !picked.size || !account;
  const add = async () => {
    setBusy(true); setErr(''); setDone('');
    try {
      const r = await api.library.addTemplates({ keys: [...picked], whatsappAccountId: account });
      setDone(`${r.added.length} added as drafts.${r.skipped.length ? ` Already there: ${r.skipped.join(', ')}.` : ''} Open each one, check it, then submit it to Meta.`);
      setPicked(new Set()); onAdded();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Shell title="Ready-made templates" onClose={onClose}>
      <label style={label}>WhatsApp number<select value={account} onChange={e => setAccount(e.target.value)} style={field}>{!accounts?.length && <option value="">No number connected</option>}{(accounts || []).map(a => <option key={a.id} value={a.id}>{a.displayName} {a.displayPhoneNumber}</option>)}</select></label>
      {!items && <p style={{ fontSize: 13, color: C.textMuted }}>Loading…</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
        {(items || []).map(t => (
          <label key={t.key} style={{ ...card(picked.has(t.key)), display: 'flex', gap: 10 }}>
            <input type="checkbox" checked={picked.has(t.key)} onChange={() => toggle(t.key)} />
            <span style={{ minWidth: 0 }}>
              <b style={{ fontSize: 13.5 }}>{t.title}</b> <span style={{ fontSize: 12, color: C.textSecondary }}>{t.category.toLowerCase()}</span>
              <span style={{ display: 'block', fontSize: 12.5, color: C.textSecondary, marginTop: 3, lineHeight: 1.45 }}>{t.preview}</span>
            </span>
          </label>
        ))}
      </div>
      <Err>{err}</Err>
      {done && <div role="status" style={{ fontSize: 13, color: C.green, fontWeight: 700, marginBottom: 10 }}>{done}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button onClick={add} disabled={off} style={button(true, off)}>{busy ? 'Adding…' : `Add ${picked.size || ''} as draft${picked.size === 1 ? '' : 's'}`}</button></div>
    </Shell>
  );
}
