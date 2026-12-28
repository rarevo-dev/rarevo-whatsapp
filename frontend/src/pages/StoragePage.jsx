// Storage — two views:
//   mode="platform"  Super Admin: platform totals, warnings, every business as a card
//                    (search, filters, sort, pages) with storage and a Manage action.
//   mode="business"  One business: allocation, usage, categories, largest files, recent uploads.
import { useState, useEffect, useCallback } from 'react';
import { HardDrive, Search, AlertTriangle, ExternalLink, RefreshCw, Users, MessageCircle, Phone, Building2 } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';
import { fmtBytes, StorageBar, ManageStorageModal, LEVEL } from '../components/StorageBits.jsx';

const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16, boxShadow: C.shadowSm, fontFamily: FONT };
const h2 = { fontSize: 13, fontWeight: 800, color: C.text, margin: '0 0 10px', textTransform: 'uppercase', letterSpacing: '.04em' };
const ghost = { height: 34, padding: '0 12px', border: `1.5px solid ${C.border}`, borderRadius: 6, background: C.cardBg, cursor: 'pointer', fontFamily: FONT, fontSize: 12.5, color: C.text, display: 'inline-flex', alignItems: 'center', gap: 6 };
const CAT_LABEL = { excel: 'Excel', csv: 'CSV / TSV', pdf: 'PDF', image: 'Images', video: 'Videos', audio: 'Audio', document: 'Other documents', other: 'Other' };
const SRC_LABEL = { whatsapp: 'WhatsApp media', media_library: 'Media library', import: 'Imports', export: 'Generated exports', attachment: 'Attachments', other: 'Other' };

function Tile({ label, value, sub, warn }) {
  return (
    <div style={{ ...card, padding: '12px 14px', flex: '1 1 160px', minWidth: 150 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: warn ? '#B91C1C' : C.text, marginTop: 3 }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function Loading({ text = 'Loading…' }) { return <div style={{ padding: 40, textAlign: 'center', color: C.textMuted, fontFamily: FONT }}>{text}</div>; }
function ErrorBox({ text, onRetry }) {
  return <div style={{ ...card, color: '#991B1B', background: '#FEF2F2' }}>{text} {onRetry && <button style={{ ...ghost, marginLeft: 8 }} onClick={onRetry}>Retry</button>}</div>;
}

// ── Message usage (daily / monthly limits) ─────────────────────────────────
function UsageBar({ label, p }) {
  if (!p.limit) return <div style={{ fontSize: 12.5, color: C.textSecondary }}><b>{label}:</b> {p.used.toLocaleString()} sent · no limit</div>;
  const pct = Math.min(100, p.pct || 0); const col = pct >= 100 ? '#DC2626' : pct >= 85 ? '#D97706' : C.primary;
  return (
    <div style={{ fontSize: 12.5 }} aria-label={`${label} usage`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: C.textSecondary, marginBottom: 4 }}><b style={{ color: C.text }}>{label}</b><span>{p.used.toLocaleString()} / {p.limit.toLocaleString()} ({p.pct}%)</span></div>
      <div style={{ height: 10, background: C.surfaceAlt, borderRadius: 6 }}><div style={{ width: `${pct}%`, height: 10, background: col, borderRadius: 6 }} /></div>
      {pct >= 100 && <div style={{ color: '#B91C1C', marginTop: 4, fontWeight: 700 }}>Limit reached: new messages are blocked until the {label === 'Today' ? 'next day' : 'next month'}.</div>}
    </div>);
}
function MessageUsage() {
  const [u, setU] = useState(null);
  useEffect(() => { api.usage.messages().then(setU).catch(() => setU(false)); }, []);
  if (!u) return null;
  const max = Math.max(1, ...u.series.map(x => x.sent), u.daily.limit || 0);
  const W = 720, H = 120, step = W / u.series.length;
  const y = (v) => H - 16 - (H - 26) * (v / max);
  return (
    <div style={card} aria-label="Message usage">
      <h2 style={h2}>Messages sent</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, marginBottom: 10 }}>
        <UsageBar label="Today" p={u.daily} /><UsageBar label="This month" p={u.monthly} />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Messages sent per day, last 30 days">
        {u.daily.limit && <g><line x1="0" x2={W} y1={y(u.daily.limit)} y2={y(u.daily.limit)} stroke="#DC2626" strokeDasharray="4 3" /><text x={W - 4} y={y(u.daily.limit) - 3} fontSize="10" textAnchor="end" fill="#DC2626">daily limit {u.daily.limit}</text></g>}
        {u.series.map((d, i) => <rect key={d.day} x={i * step + step * 0.15} y={y(d.sent)} width={step * 0.7} height={Math.max(0, H - 16 - y(d.sent))} fill={u.daily.limit && d.sent >= u.daily.limit ? '#DC2626' : C.primary} rx="1"><title>{`${d.day}: ${d.sent} sent`}</title></rect>)}
        {u.series.map((d, i) => (i % 5 === 0 || i === u.series.length - 1) && <text key={`t${d.day}`} x={i * step + step / 2} y={H - 3} fontSize="9.5" textAnchor="middle" fill={C.textMuted}>{d.day.slice(5)}</text>)}
      </svg>
      <div style={{ fontSize: 11.5, color: C.textMuted, marginTop: 4 }}>Failed sends are not counted. Admins get a warning at {u.warnPcts.join('% / ')}% of a limit. Limits are set by the platform admin.</div>
    </div>);
}

// ── Business view ─────────────────────────────────────────────────────────
function BusinessStorage() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { setErr(''); api.storage.mine().then(setD).catch(e => setErr(e.message || 'Failed to load storage')); }, []);
  useEffect(() => { load(); }, [load]);
  if (err) return <div style={{ padding: 24 }}><ErrorBox text={err} onRetry={load} /></div>;
  if (!d) return <Loading />;
  const lv = LEVEL[d.level] || LEVEL.ok;
  const maxCat = Math.max(1, ...d.byCategory.map(c => c.bytes));
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: C.text, display: 'flex', gap: 8, alignItems: 'center' }}><HardDrive size={20} /> Storage</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.textMuted }}>Files this business stores: WhatsApp media, media library, imports and exports. Sizes are exact.</p>
        </div>
        <button style={ghost} onClick={load}><RefreshCw size={14} /> Refresh</button>
      </div>
      {d.level !== 'ok' && (
        <div role="alert" style={{ ...card, background: lv.bg, color: lv.fg, borderColor: lv.color, display: 'flex', gap: 10, alignItems: 'center' }}>
          <AlertTriangle size={18} />
          <div style={{ fontSize: 13 }}>
            {d.level === 'full'
              ? <><b>Storage is full.</b> New uploads and incoming WhatsApp media files are not saved. Delete files you no longer need, or ask the platform admin to increase your allocation. Chats and existing files keep working.</>
              : <><b>{d.pct}% of your storage is used.</b> When it reaches 100%, new uploads are blocked. Delete large files below or ask the platform admin for more space.</>}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Tile label="Allocated" value={fmtBytes(d.limitBytes)} />
        <Tile label="Used" value={fmtBytes(d.usedBytes)} sub={`${d.files} file${d.files === 1 ? '' : 's'}`} warn={d.level === 'full'} />
        <Tile label="Remaining" value={fmtBytes(d.remainingBytes)} />
        <Tile label="Usage" value={`${d.pct}%`} sub={`Warnings at ${d.warnPcts.join('% / ')}%`} warn={d.level !== 'ok'} />
      </div>
      <div style={card}><StorageBar s={d} /></div>
      <MessageUsage />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16 }}>
        <div style={card}>
          <h2 style={h2}>By file type</h2>
          {d.byCategory.map(c => (
            <div key={c.category} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, padding: '4px 0' }}>
              <span style={{ width: 120, color: C.textSecondary }}>{CAT_LABEL[c.category]}</span>
              <div style={{ flex: 1, height: 8, background: C.surfaceAlt, borderRadius: 6 }}><div style={{ width: `${(c.bytes / maxCat) * 100}%`, height: 8, background: C.primary, borderRadius: 6 }} /></div>
              <span style={{ width: 120, textAlign: 'right', color: C.text }}>{fmtBytes(c.bytes)} · {c.files}</span>
            </div>
          ))}
        </div>
        <div style={card}>
          <h2 style={h2}>By source</h2>
          {d.bySource.map(s => (
            <div key={s.source} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '5px 0', borderBottom: `1px solid ${C.border}` }}>
              <span style={{ color: C.textSecondary }}>{SRC_LABEL[s.source]}</span><span><b>{fmtBytes(s.bytes)}</b> · {s.files} file{s.files === 1 ? '' : 's'}</span>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16 }}>
        {[['Largest files', d.largest], ['Recent uploads', d.recent]].map(([title, rows]) => (
          <div key={title} style={card}>
            <h2 style={h2}>{title}</h2>
            {rows.length === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted }}>No files stored yet.</div> : (
              <div style={{ maxHeight: 320, overflow: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead><tr style={{ textAlign: 'left', color: C.textMuted }}>{['File', 'Type', 'Size', 'Added'].map(x => <th key={x} style={{ padding: '4px 6px', position: 'sticky', top: 0, background: C.cardBg }}>{x}</th>)}</tr></thead>
                  <tbody>{rows.map(f => (
                    <tr key={f.id} style={{ borderTop: `1px solid ${C.border}` }}>
                      <td style={{ padding: '5px 6px', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.filename}>{f.filename || '—'}</td>
                      <td style={{ padding: '5px 6px', color: C.textSecondary }}>{CAT_LABEL[f.category]} · {SRC_LABEL[f.source]}</td>
                      <td style={{ padding: '5px 6px', fontWeight: 700 }}>{fmtBytes(f.size_bytes)}</td>
                      <td style={{ padding: '5px 6px', color: C.textMuted, whiteSpace: 'nowrap' }}>{new Date(f.created_at).toLocaleDateString()}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Super Admin view ──────────────────────────────────────────────────────
function PlatformStorage({ onOpenBusiness }) {
  const [ov, setOv] = useState(null);
  const [cards, setCards] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [status, setStatus] = useState('all');
  const [sfilter, setSfilter] = useState('all');
  const [sort, setSort] = useState('storage');
  const [page, setPage] = useState(1);
  const [manage, setManage] = useState(null);
  useEffect(() => { const t = setTimeout(() => { setDq(q.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);
  const load = useCallback(() => {
    setErr('');
    api.storage.overview().then(setOv).catch(e => setErr(e.message || 'Failed to load'));
    api.storage.cards({ search: dq, status, storage: sfilter, sort, page, pageSize: 12 }).then(setCards).catch(e => setErr(e.message || 'Failed to load'));
  }, [dq, status, sfilter, sort, page]);
  useEffect(() => { load(); }, [load]);
  if (err) return <div style={{ padding: 24 }}><ErrorBox text={err} onRetry={load} /></div>;
  if (!ov || !cards) return <Loading />;
  const t = ov.totals;
  const sel = { height: 34, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '0 8px', fontFamily: FONT, fontSize: 12.5, background: C.cardBg, color: C.text };
  return (
    <div style={{ padding: 24, fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: C.text, display: 'flex', gap: 8, alignItems: 'center' }}><HardDrive size={20} /> Storage — all businesses</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.textMuted }}>Exact stored bytes per business, allocations and warnings. Rechecked against the real files every day.</p>
        </div>
        <button style={ghost} onClick={load}><RefreshCw size={14} /> Refresh</button>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {t.platformCapacityBytes != null && <Tile label="Platform capacity" value={fmtBytes(t.platformCapacityBytes)} sub={t.overAllocatedBytes ? `Over-allocated by ${fmtBytes(t.overAllocatedBytes)}` : 'PLATFORM_STORAGE_CAPACITY_GB'} warn={t.overAllocatedBytes > 0} />}
        <Tile label="Allocated" value={fmtBytes(t.allocatedBytes)} sub={`${t.businesses} businesses`} />
        <Tile label="Used" value={fmtBytes(t.usedBytes)} sub={t.allocatedBytes ? `${((t.usedBytes / t.allocatedBytes) * 100).toFixed(1)}% of allocated` : ''} />
        <Tile label="Remaining" value={fmtBytes(t.remainingBytes)} />
        <Tile label="Warnings" value={ov.warnings.length} sub={`${ov.warnings.filter(w => w.level === 'full').length} full`} warn={ov.warnings.length > 0} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16 }}>
        <div style={card}>
          <h2 style={h2}>Highest usage</h2>
          {ov.top.map(b => (
            <div key={b.id} style={{ padding: '6px 0', borderBottom: `1px solid ${C.border}` }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>{b.name}</div><StorageBar s={b} compact />
            </div>))}
        </div>
        <div style={card}>
          <h2 style={h2}>Near or at the limit</h2>
          {ov.warnings.length === 0 ? <div style={{ fontSize: 12.5, color: C.textMuted }}>No business is near its limit.</div> : ov.warnings.map(b => (
            <div key={b.id} style={{ padding: '6px 0', borderBottom: `1px solid ${C.border}` }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>{b.name}</div>
              <StorageBar s={b} compact onManage={() => setManage({ business: b, storage: b })} />
            </div>))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, ...sel, padding: '0 10px', flex: '1 1 240px' }}>
          <Search size={14} color={C.textMuted} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, ID, category, admin email" style={{ border: 'none', outline: 'none', flex: 1, fontFamily: FONT, fontSize: 12.5, background: 'transparent', color: C.text }} />
        </div>
        <select aria-label="Status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} style={sel}>
          <option value="all">All statuses</option><option value="active">Active</option><option value="onboarding">Onboarding</option><option value="paused">Suspended (paused)</option>
        </select>
        <select aria-label="Storage" value={sfilter} onChange={e => { setSfilter(e.target.value); setPage(1); }} style={sel}>
          <option value="all">Any storage</option><option value="warning">Storage warning</option><option value="full">Storage full</option>
        </select>
        <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value)} style={sel}>
          <option value="storage">Most storage used</option><option value="storage_pct">Highest storage %</option><option value="name">Name</option>
          <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="customers">Most customers</option><option value="employees">Most employees</option>
        </select>
      </div>

      {cards.cards.length === 0 ? <div style={{ ...card, textAlign: 'center', color: C.textMuted }}>No businesses match.</div> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))', gap: 14 }}>
          {cards.cards.map(b => (
            <div key={b.id} data-card={b.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {b.logoUrl ? <img src={b.logoUrl} alt="" style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover' }} />
                  : <div style={{ width: 38, height: 38, borderRadius: 6, background: C.primaryLight || '#FEE2E2', color: C.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>{(b.name || '?').slice(0, 1).toUpperCase()}</div>}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</div>
                  <div style={{ fontSize: 11.5, color: C.textMuted }}>ID {b.id}{b.category ? ` · ${b.category}` : ''} · since {new Date(b.createdAt).toLocaleDateString()}</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6, textTransform: 'capitalize',
                  background: b.status === 'active' ? '#DCFCE7' : b.status === 'paused' ? '#FEF3C7' : '#E0E7FF', color: b.status === 'active' ? '#166534' : b.status === 'paused' ? '#92400E' : '#3730A3' }}>{b.status === 'paused' ? 'Suspended' : b.status}</span>
              </div>
              <div style={{ fontSize: 12, color: C.textSecondary }}>
                <Building2 size={11} /> Admin: {b.admin ? <><b style={{ color: C.text }}>{b.admin.name}</b> · {b.admin.email}</> : <i>not assigned</i>}
              </div>
              <div style={{ display: 'flex', gap: 6, fontSize: 12, color: C.textSecondary, flexWrap: 'wrap' }}>
                <span title="Team members"><Users size={11} /> {b.employees} team</span>·
                <span title="Customers / contacts">{b.customers} customers</span>·
                <span title="Conversations"><MessageCircle size={11} /> {b.conversations} chats</span>·
                <span title="WhatsApp" style={{ color: b.whatsapp.status === 'connected' ? '#166534' : b.whatsapp.status === 'error' ? '#B91C1C' : '#92400E' }}>
                  <Phone size={11} /> {b.whatsapp.status === 'connected' ? `${b.whatsapp.numbers} connected` : b.whatsapp.status === 'error' ? 'WhatsApp error' : 'Not connected'}</span>
              </div>
              <StorageBar s={b.storage} compact />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                <button style={ghost} onClick={() => onOpenBusiness && onOpenBusiness(b.id, 'business-storage')}><ExternalLink size={13} /> Open</button>
                <button style={ghost} onClick={() => setManage({ business: b, storage: b.storage })}><HardDrive size={13} /> Manage storage</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, fontSize: 12.5, color: C.textSecondary }}>
        <button style={ghost} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>‹ Prev</button>
        Page {cards.page} of {cards.pages} · {cards.total} businesses
        <button style={ghost} disabled={page >= cards.pages} onClick={() => setPage(p => p + 1)}>Next ›</button>
      </div>
      {manage && <ManageStorageModal business={manage.business} storage={manage.storage} onClose={() => setManage(null)} onSaved={load} />}
    </div>
  );
}

export default function StoragePage({ mode = 'business', onOpenBusiness }) {
  return mode === 'platform' ? <PlatformStorage onOpenBusiness={onOpenBusiness} /> : <BusinessStorage />;
}
