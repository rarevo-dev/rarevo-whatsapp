import { useState, useEffect, useCallback } from 'react';
import { Search, Download, FileText, MessageSquare } from 'lucide-react';
import { api } from '../api.js';
import { getBusinessId } from '../tenant.js';
import { C, FONT } from '../constants.js';
import { refreshNavCounts } from '../hooks/useNavCounts.js';

const STATUS = { new: 'New', in_progress: 'In progress', accepted: 'Accepted', rejected: 'Rejected', done: 'Done' };
const input = { height: 36, border: `1px solid ${C.borderDark}`, borderRadius: 6, padding: '0 10px', fontSize: 13, fontFamily: FONT, background: C.cardBg, color: C.text };

/** Answers collected by automations: applications, bookings, enquiries. */
export default function SubmissionsPage({ navigate, bizActions = [], isAdmin }) {
  const can = (a) => isAdmin || bizActions.includes(a);
  const [form, setForm] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => { const t = setTimeout(() => { setSearch(q.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const params = { form, status, q: search };
  const load = useCallback(() => {
    setErr('');
    return api.submissions.list({ form, status, q: search, page }).then(setData).catch(e => setErr(e.message));
  }, [form, status, search, page]);
  useEffect(() => { load(); }, [load]);

  const change = async (item, next) => {
    try { await api.submissions.setStatus(item.id, next); refreshNavCounts(); await load(); } catch (e) { setErr(e.message); }
  };
  const remove = async (item) => {
    if (!window.confirm(`Delete the answers of ${item.name || `+${item.contactNumber}`}? The chat stays.`)) return;
    try { await api.submissions.remove(item.id); refreshNavCounts(); await load(); } catch (e) { setErr(e.message); }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = form || status || search;

  return (
    <div style={{ padding: 24, fontFamily: FONT, overflowY: 'auto', height: '100%', boxSizing: 'border-box', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: C.text, margin: 0, flex: 1 }}>Applications</h1>
        {can('customers.export') && data?.total > 0 && (
          <a href={`/api/submissions/export?${new URLSearchParams({ ...params, businessId: getBusinessId() || '' })}`} style={{ ...input, display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', fontWeight: 700 }}><Download size={14} /> Excel</a>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <select aria-label="Form" value={form} onChange={e => { setForm(e.target.value); setPage(1); }} style={input}>
          <option value="">All forms</option>
          {(data?.forms || []).map(f => <option key={f.name} value={f.name}>{f.name} ({f.total})</option>)}
        </select>
        <select aria-label="Status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} style={input}>
          <option value="">Any status</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label style={{ ...input, display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', maxWidth: 360, boxSizing: 'border-box' }}>
          <Search size={14} color={C.textMuted} />
          <input aria-label="Search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, phone or answer" style={{ border: 'none', outline: 'none', background: 'transparent', flex: 1, minWidth: 0, fontSize: 13, fontFamily: FONT, color: C.text }} />
        </label>
      </div>
      {err && <div role="alert" style={{ color: '#B91C1C', fontSize: 13, marginBottom: 12 }}>{err}</div>}
      {!data ? (!err && <div style={{ color: C.textMuted, fontSize: 13 }}>Loading…</div>)
        : data.items.length === 0 ? (
          <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '48px 20px', textAlign: 'center', background: C.cardBg }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{filtered ? 'Nothing matches these filters' : 'No applications yet'}</div>
            {!filtered && <div style={{ fontSize: 13, color: C.textSecondary, marginTop: 6 }}>Answers appear here when a customer finishes a flow with a Save answers step.</div>}
            {!filtered && can('automations.view') && <button onClick={() => navigate('chatbot-builder')} style={{ ...input, marginTop: 14, fontWeight: 700, cursor: 'pointer' }}>Open Automations</button>}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.items.map(s => (
              <article key={s.id} style={{ border: `1px solid ${C.border}`, borderRadius: 8, background: C.cardBg, padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{s.name || `+${s.contactNumber}`}</div>
                    <div style={{ fontSize: 12, color: C.textSecondary }}>{s.form}, {new Date(s.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
                  </div>
                  {can('chats.view') && <button onClick={() => navigate('chats', s.waNumber, s.contactNumber)} style={{ ...input, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 700 }}><MessageSquare size={14} /> Chat</button>}
                  <select aria-label={`Status of ${s.name || s.contactNumber}`} disabled={!can('customers.edit')} value={s.status} onChange={e => change(s, e.target.value)} style={input}>
                    {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  {can('customers.archive') && <button onClick={() => remove(s)} style={{ ...input, cursor: 'pointer', color: '#B91C1C', fontWeight: 700 }}>Delete</button>}
                </div>
                <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '10px 18px', margin: '12px 0 0' }}>
                  {(s.answers || []).some(a => a.messageId) && Date.now() - new Date(s.createdAt).getTime() < 7 * 86400000 && <div style={{ gridColumn: '1 / -1', fontSize: 13, color: '#92400E' }}>Save the files before {new Date(new Date(s.createdAt).getTime() + 7 * 86400000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}. WhatsApp deletes them after 7 days.</div>}
                  {(s.answers || []).map((a, i) => (
                    <div key={i} style={{ minWidth: 0 }}>
                      <dt style={{ fontSize: 11.5, color: C.textSecondary }}>{a.label}</dt>
                      <dd style={{ margin: 0, fontSize: 13, color: C.text, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                        {a.messageId
                          ? <a href={`/api/media/${encodeURIComponent(a.messageId)}?businessId=${encodeURIComponent(getBusinessId() || '')}`} target="_blank" rel="noreferrer" style={{ color: C.primary, display: 'inline-flex', gap: 5, alignItems: 'center' }}><FileText size={13} />{a.value || 'Open file'}</a>
                          : a.value || '-'}
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        )}
      {pages > 1 && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16, fontSize: 13, color: C.textSecondary }}>
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} style={{ ...input, cursor: 'pointer' }}>Previous</button>
          Page {page} of {pages}
          <button disabled={page >= pages} onClick={() => setPage(page + 1)} style={{ ...input, cursor: 'pointer' }}>Next</button>
        </div>
      )}
    </div>
  );
}
