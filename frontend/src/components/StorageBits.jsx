// Shared storage UI: byte formatting, usage bar, "Manage storage" window.
import { useState } from 'react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

export const fmtBytes = (b) => {
  const n = Number(b) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 1 : 2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
};

export const LEVEL = {
  ok:       { color: '#16A34A', bg: '#DCFCE7', fg: '#166534', label: 'OK' },
  warning:  { color: '#F59E0B', bg: '#FEF3C7', fg: '#92400E', label: 'Warning' },
  critical: { color: '#EA580C', bg: '#FFEDD5', fg: '#9A3412', label: 'Almost full' },
  full:     { color: '#DC2626', bg: '#FEE2E2', fg: '#991B1B', label: 'Full' },
};

export function StorageBar({ s, compact = false, onManage }) {
  if (!s) return null;
  const lv = LEVEL[s.level] || LEVEL.ok;
  const pct = Math.min(100, Number(s.pct) || 0);
  return (
    <div style={{ fontFamily: FONT }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: compact ? 11.5 : 12.5, color: C.textSecondary, marginBottom: 4, gap: 8 }}>
        <span><b style={{ color: C.text }}>{fmtBytes(s.usedBytes)}</b> of {fmtBytes(s.limitBytes)}</span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {s.level !== 'ok' && <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 6, background: lv.bg, color: lv.fg }}>{lv.label}</span>}
          <b style={{ color: s.level === 'ok' ? C.textSecondary : lv.fg }}>{Number(s.pct).toFixed(1)}%</b>
          {onManage && <button onClick={onManage} style={{ border: `1px solid ${C.border}`, background: 'transparent', borderRadius: 6, fontSize: 11, padding: '1px 7px', cursor: 'pointer', color: C.textSecondary, fontFamily: FONT }}>Manage</button>}
        </span>
      </div>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} title={`${fmtBytes(s.usedBytes)} used · ${fmtBytes(s.remainingBytes)} free`}
        style={{ height: compact ? 6 : 9, background: C.surfaceAlt || '#EEE', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: lv.color, transition: 'width .3s' }} />
      </div>
      {!compact && <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 4 }}>{fmtBytes(s.remainingBytes)} remaining</div>}
    </div>
  );
}

export function ManageStorageModal({ business, storage, onClose, onSaved }) {
  const limitGb = (Number(storage?.limitBytes) || 5 * 1024 ** 3) / 1024 ** 3;
  const [unit, setUnit] = useState(limitGb < 1 ? 'MB' : 'GB');
  const [value, setValue] = useState(limitGb < 1 ? String(Math.round(limitGb * 1024)) : String(Math.round(limitGb * 100) / 100));
  const warn = storage?.warnPcts || [80, 90];
  const [w1, setW1] = useState(String(warn[0] ?? 80));
  const [w2, setW2] = useState(String(warn[1] ?? 90));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const v = Number(value);
      const body = unit === 'MB' ? { limitMb: v } : { limitGb: v };
      body.warnPcts = [Number(w1), Number(w2)].filter(n => n > 0 && n < 100);
      const r = await api.storage.setLimit(business.id, body);
      onSaved && onSaved(r);
      onClose();
    } catch (e) { setMsg(e.message || 'Failed to save'); }
    finally { setBusy(false); }
  };
  const reconcile = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await api.storage.reconcile(business.id);
      setMsg(`Checked. ${r.added} added, ${r.removed} removed, ${r.resized} corrected, ${r.missingObjects.length} missing file(s). Used: ${fmtBytes(r.after)}.`);
      onSaved && onSaved();
    } catch (e) { setMsg(e.message || 'Failed'); }
    finally { setBusy(false); }
  };
  const inp = { border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '8px 10px', fontSize: 13, fontFamily: FONT, width: '100%', background: C.cardBg, color: C.text };
  const newBytes = (Number(value) || 0) * (unit === 'MB' ? 1024 ** 2 : 1024 ** 3);
  const below = storage && newBytes > 0 && newBytes < storage.usedBytes;
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.cardBg, borderRadius: 6, padding: '20px 22px', width: 440, maxWidth: '94vw', maxHeight: '92vh', overflowY: 'auto', fontFamily: FONT, boxShadow: '0 20px 60px rgba(0,0,0,.2)' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 17, color: C.text }}>Manage storage</h3>
        <div style={{ fontSize: 12.5, color: C.textSecondary, marginBottom: 14 }}>{business.name}</div>
        {storage && <div style={{ marginBottom: 14 }}><StorageBar s={storage} /></div>}
        <label style={{ fontSize: 12, fontWeight: 700, color: C.textSecondary }}>Storage allocation</label>
        <div style={{ display: 'flex', gap: 8, margin: '5px 0 12px' }}>
          <input type="number" min="1" step="any" value={value} onChange={e => setValue(e.target.value)} style={inp} aria-label="Allocation" />
          <select value={unit} onChange={e => setUnit(e.target.value)} style={{ ...inp, width: 90 }}><option>GB</option><option>MB</option></select>
        </div>
        {below && <div style={{ fontSize: 12, color: '#9A3412', background: '#FFEDD5', padding: '7px 9px', borderRadius: 6, marginBottom: 10 }}>Lower than what is already used ({fmtBytes(storage.usedBytes)}). Existing files stay; new uploads are blocked until files are deleted.</div>}
        <label style={{ fontSize: 12, fontWeight: 700, color: C.textSecondary }}>Warn at (% used)</label>
        <div style={{ display: 'flex', gap: 8, margin: '5px 0 12px' }}>
          <input type="number" min="1" max="99" value={w1} onChange={e => setW1(e.target.value)} style={inp} aria-label="First warning %" />
          <input type="number" min="1" max="99" value={w2} onChange={e => setW2(e.target.value)} style={inp} aria-label="Second warning %" />
        </div>
        {msg && <div style={{ fontSize: 12.5, color: C.textSecondary, background: C.surfaceAlt, padding: '7px 9px', borderRadius: 6, marginBottom: 10 }}>{msg}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', marginTop: 6 }}>
          <button onClick={reconcile} disabled={busy} title="Compare the recorded usage with the real stored files and fix any difference"
            style={{ height: 36, padding: '0 12px', border: `1.5px solid ${C.border}`, borderRadius: 6, background: 'transparent', cursor: 'pointer', fontFamily: FONT, fontSize: 13 }}>Recheck usage</button>
          <span style={{ display: 'flex', gap: 8 }}>
            <button onClick={onClose} style={{ height: 36, padding: '0 14px', border: `1.5px solid ${C.border}`, borderRadius: 6, background: 'transparent', cursor: 'pointer', fontFamily: FONT, fontSize: 13 }}>Cancel</button>
            <button onClick={save} disabled={busy || !(Number(value) > 0)} style={{ height: 36, padding: '0 16px', border: 'none', borderRadius: 6, background: C.primary, color: '#fff', fontWeight: 700, cursor: 'pointer', fontFamily: FONT, fontSize: 13 }}>{busy ? 'Saving…' : 'Save'}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
