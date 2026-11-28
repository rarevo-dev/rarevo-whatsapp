// Export history with live progress (refreshes every 2 s while a job is running).
import { useState, useEffect, useCallback } from 'react';
import { Download, Trash2, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

const KIND = { records: 'Customer records', report: 'Report' };
const kb = (b) => (b == null ? '' : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const when = (t) => (t ? new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export default function ExportsPanel({ bump = 0 }) {
  const [jobs, setJobs] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.exports.list().then(d => setJobs(d.jobs)).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load, bump]);
  const running = (jobs || []).some(j => j.status === 'queued' || j.status === 'running');
  useEffect(() => { if (!running) return undefined; const t = setInterval(load, 2000); return () => clearInterval(t); }, [running, load]);
  const remove = async (id) => { try { await api.exports.remove(id); load(); } catch (e) { setErr(e.message); } };
  return (
    <div aria-label="Export history" style={{ background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 3, padding: '12px 14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
        <b style={{ fontSize: 14, color: C.text, flex: 1 }}>Export history</b>
        <button aria-label="Refresh exports" onClick={load} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><RefreshCw size={14} /></button>
      </div>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 12 }}>{err}</div>}
      {!jobs ? <div style={{ fontSize: 12.5, color: C.textMuted }}>Loading…</div> : !jobs.length ? <div style={{ fontSize: 12.5, color: C.textMuted }}>No exports yet. Large exports run in the background and wait here for download (kept 7 days).</div> : (
        <div style={{ maxHeight: 300, overflowY: 'auto' }}>
          {jobs.map(j => (
            <div key={j.id} data-export={j.status} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderTop: `1px solid ${C.border}`, fontSize: 12.5 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: C.text, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.filename || `${KIND[j.kind] || j.kind} (${j.format.toUpperCase()})`}</div>
                <div style={{ color: C.textMuted, fontSize: 11.5 }}>{[when(j.createdAt), j.userName, j.rows != null && `${j.rows.toLocaleString()} rows`, kb(j.sizeBytes)].filter(Boolean).join(' · ')}</div>
                {(j.status === 'running' || j.status === 'queued') && (
                  <div style={{ height: 6, background: C.surfaceAlt, borderRadius: 3, marginTop: 4 }} aria-label={`Progress ${j.progress}%`}><div style={{ width: `${j.progress}%`, height: 6, background: C.primary, borderRadius: 3, transition: 'width .4s' }} /></div>)}
                {j.status === 'failed' && <div style={{ color: '#B91C1C', fontSize: 11.5 }}>{j.error}</div>}
              </div>
              {(j.status === 'running' || j.status === 'queued') && <span style={{ color: C.textSecondary, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Loader2 size={13} className="spin" /> {j.progress}%</span>}
              {j.status === 'done' && !j.expired && <a href={api.exports.downloadUrl(j.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.primary, fontWeight: 700, textDecoration: 'none' }}><Download size={13} /> Download</a>}
              {j.expired && <span style={{ color: C.textMuted }}>expired</span>}
              {j.status !== 'running' && j.status !== 'queued' && <button aria-label="Delete export" onClick={() => remove(j.id)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.textMuted }}><Trash2 size={13} /></button>}
            </div>))}
        </div>)}
    </div>);
}
