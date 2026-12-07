import { useState, useRef } from 'react';
import { Upload, ClipboardPaste, Loader2, CheckCircle, Download, FileSpreadsheet } from 'lucide-react';
import { api } from '../api.js';
import { getBusinessId } from '../tenant.js';
import { C, FONT } from '../constants.js';

// Add recipients by uploading a sheet (.xlsx/.csv with Name + Phone columns) or pasting numbers.
// Everything is saved as contacts AND put into a named list (a tag in the "Lists" category), which
// stays until the list/tag is deleted. onDone({ phones, list }) lets the caller select them.
export default function AddNumbersPanel({ waNumber, onDone }) {
  const [mode, setMode] = useState('upload'); // 'upload' | 'paste'
  const [listName, setListName] = useState('');
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [cc, setCc] = useState('91');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const lineCount = text.split(/[\r\n;]+/).map(l => l.trim()).filter(Boolean).length;
  const canSave = !!waNumber && !busy && (mode === 'upload' ? !!file : lineCount > 0);

  const save = async () => {
    setBusy(true); setError(''); setResult(null);
    try {
      // Always save into a list so every number (even without a name) can be found and selected later.
      const ln = listName.trim() || `Upload ${new Date().toLocaleDateString('en-IN')}`;
      const r = mode === 'upload'
        ? await api.importContacts(waNumber, file, ln)
        : await api.pasteContacts(waNumber, text, ln, cc);
      setResult(r);
      onDone?.({ phones: r.phones || [], list: r.list || null });
      if (mode === 'paste') setText('');
      if (mode === 'upload') { setFile(null); if (fileRef.current) fileRef.current.value = ''; }
    } catch (e) {
      setError(e?.message || String(e));
    } finally { setBusy(false); }
  };

  const tab = (active) => ({
    display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 6, cursor: 'pointer', fontFamily: FONT,
    fontSize: 12.5, fontWeight: 700, border: `1px solid ${active ? C.primary : C.border}`,
    background: active ? C.primaryLight : 'var(--c-cardBg)', color: active ? C.primary : C.text,
  });
  const input = { width: '100%', boxSizing: 'border-box', border: `1px solid ${C.border}`, borderRadius: 6, padding: '8px 10px', fontSize: 13, fontFamily: FONT, outline: 'none', background: 'var(--c-cardBg)', color: C.text };

  return (
    <div style={{ border: `1px dashed ${C.border}`, borderRadius: 4, padding: 14, marginBottom: 14, background: 'var(--c-chatPanel)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13, color: C.text, marginRight: 6 }}>Add numbers</b>
        <button type="button" style={tab(mode === 'upload')} onClick={() => setMode('upload')}><Upload size={14} /> Upload sheet</button>
        <button type="button" style={tab(mode === 'paste')} onClick={() => setMode('paste')}><ClipboardPaste size={14} /> Paste numbers</button>
        <a href={`${api.importContactsTemplateUrl()}?businessId=${encodeURIComponent(getBusinessId() || '')}`} style={{ marginLeft: 'auto', fontSize: 12, color: C.primary, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Download size={13} /> Sample sheet
        </a>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: C.textSecondary, marginBottom: 4 }}>Save into list (category)</div>
          <input style={input} value={listName} onChange={e => setListName(e.target.value)} placeholder="e.g. Diwali leads, Bags customers" />
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 3 }}>Saved until you delete the list. Leave empty to use today's date as the list name.</div>
        </div>
        {mode === 'paste' && (
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: C.textSecondary, marginBottom: 4 }}>Country code for 10-digit numbers</div>
            <input style={{ ...input, maxWidth: 120 }} value={cc} onChange={e => setCc(e.target.value.replace(/\D/g, ''))} placeholder="91" />
          </div>
        )}
      </div>

      {mode === 'upload' ? (
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ ...tab(false), fontWeight: 600 }}>
            <FileSpreadsheet size={14} /> {file ? file.name : 'Choose .xlsx or .csv'}
            <input ref={fileRef} type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={e => { setFile(e.target.files?.[0] || null); setResult(null); }} />
          </label>
          <span style={{ fontSize: 11.5, color: C.textMuted }}>Columns: <b>Name</b> and <b>Phone</b> (with country code, e.g. 919876543210). Max 5000 rows.</span>
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          <textarea style={{ ...input, height: 110, resize: 'vertical', fontFamily: "'DM Mono', monospace" }} value={text} onChange={e => { setText(e.target.value); setResult(null); }}
            placeholder={'One per line, or separated by commas:\n9876543210\nRavi Kumar, 919812345678\n919811111111, 919822222222'} />
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 3 }}>{lineCount} line(s). A name before the number is optional.</div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
        <button type="button" disabled={!canSave} onClick={save} style={{
          display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', border: 'none', borderRadius: 6, fontFamily: FONT,
          fontSize: 13, fontWeight: 700, background: C.primary, color: '#fff', cursor: canSave ? 'pointer' : 'not-allowed', opacity: canSave ? 1 : 0.5,
        }}>
          {busy ? <Loader2 size={14} className="spin" /> : <CheckCircle size={14} />} Save {listName.trim() ? `to "${listName.trim()}"` : 'to a new list'} & select
        </button>
        {result && (
          <span style={{ fontSize: 12.5, color: '#047857' }}>
            ✓ {result.total ?? (result.imported + result.updated)} number(s) saved ({result.imported} new, {result.updated} updated){result.list ? ` to "${result.list.name}"` : ''} and selected below.
            {result.skipped?.length ? <span style={{ color: '#B45309' }}> {result.skipped.length} skipped.</span> : null}
          </span>
        )}
        {error && <span style={{ fontSize: 12.5, color: '#B91C1C' }}>{error}</span>}
      </div>
      {result?.skipped?.length > 0 && (
        <details style={{ marginTop: 6, fontSize: 11.5, color: C.textSecondary }}>
          <summary>Show skipped rows</summary>
          {result.skipped.slice(0, 50).map((r, i) => <div key={i}>{r.row ? `Row ${r.row}` : r.line}: {r.reason}</div>)}
        </details>
      )}
    </div>
  );
}
