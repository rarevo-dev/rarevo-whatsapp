import { useState } from 'react';
import {
  Activity, AlertTriangle, CheckCircle2, ArrowLeft, RefreshCw, Phone, MessageCircle, Zap,
  Megaphone, LayoutTemplate, Bot, Lightbulb, ExternalLink, RotateCcw, Loader2, Wrench,
  Webhook, UserCog, Search, ListChecks, ChevronDown, ChevronRight,
} from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, relativeTime, PAGE_WIDTH } from '../constants.js';
import { usePolling } from '../hooks/usePolling.js';

// Health & Errors — live status of every business, its problems by category, and how to fix them.
//   /health        → one card per business (green OK, red errors, amber needs setup)
//   /health/:id    → that business: a column per category, then the records with suggested fixes

const GREEN = { fg: '#047857', bg: '#ECFDF5', bd: '#A7F3D0', dot: '#16A34A' };
const RED = { fg: '#B91C1C', bg: '#FEF2F2', bd: '#FECACA', dot: '#DC2626' };
const AMBER = { fg: '#92400E', bg: '#FFFBEB', bd: '#FDE68A', dot: '#D97706' };
const STATE = { ok: { ...GREEN, label: 'All good' }, error: { ...RED, label: 'Has errors' }, setup: { ...AMBER, label: 'Needs setup' } };

const CAT_ICON = { number: Phone, message: MessageCircle, automation: Zap, broadcast: Megaphone, template: LayoutTemplate, agent: Bot, webhook: Webhook, audit: UserCog, follow_up: ListChecks, system: AlertTriangle };
// Where "Go to fix" opens inside the business.
const FIX_PAGE = { number: 'businesses', message: 'chats', automation: 'chatbot-builder', broadcast: 'bulk-message', template: 'template-builder', agent: 'ai-agent-builder', follow_up: 'follow-ups' };
const NUM_HEALTH = { healthy: GREEN, unknown: { ...GREEN, dot: '#9CA3AF' } };

const card = { background: 'var(--c-cardBg)', border: `1px solid ${C.border}`, borderRadius: 12 };
const btn = (primary) => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, height: 38, padding: '0 14px', borderRadius: 6, cursor: 'pointer',
  fontSize: 14, fontWeight: 600, fontFamily: FONT, border: primary ? 'none' : `1px solid ${C.border}`,
  background: primary ? C.primary : 'var(--c-cardBg)', color: primary ? '#fff' : C.text,
});

export default function HealthPage({ user, navigate, subParts = [], onOpenBusiness }) {
  const bizId = Number(subParts[0]) || null;
  const tab = subParts[1] === 'activity' ? 'activity' : 'problems';
  if (!bizId) return <Overview navigate={navigate} isAdmin={user?.role === 'admin'} />;
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '18px 30px 0', fontFamily: FONT, ...PAGE_WIDTH }}>
        <button style={btn(tab === 'problems')} onClick={() => navigate(`health/${bizId}`)}><AlertTriangle size={14} /> Problems</button>
        <button style={btn(tab === 'activity')} onClick={() => navigate(`health/${bizId}/activity`)}><ListChecks size={14} /> Activity log (everything)</button>
      </div>
      {tab === 'activity'
        ? <ActivityLog bizId={bizId} navigate={navigate} onOpenBusiness={onOpenBusiness} />
        : <BusinessHealth bizId={bizId} navigate={navigate} onOpenBusiness={onOpenBusiness} user={user} />}
    </div>
  );
}

/* ───────────────────────────── overview ───────────────────────────── */

function Overview({ navigate, isAdmin }) {
  const { data, loading, error, refetch } = usePolling(() => api.health.overview(), 30000);
  const [filter, setFilter] = useState('all');
  const t = data?.totals || {};
  const list = (data?.businesses || []).filter(b => filter === 'all' || b.state === filter)
    .sort((a, b) => (b.open - a.open) || a.name.localeCompare(b.name));

  return (
    <div className="rv-health" style={{ padding: '26px 30px 40px', fontFamily: FONT, ...PAGE_WIDTH }}>
      <style>{HEALTH_CSS}</style>
      <Header
        title="Health and errors"
        subtitle={<>Updates every 30 seconds{data?.checkedAt ? `, last checked ${relativeTime(data.checkedAt)}` : ''}.</>}
        left={<button style={btn()} onClick={() => navigate('businesses')}><ArrowLeft size={14} /> Businesses</button>}
        right={<button style={btn()} onClick={refetch}><RefreshCw size={14} /> Refresh</button>}
      />
      {error && <Notice color={RED}>{error}</Notice>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, margin: '18px 0' }}>
        <Stat label="Businesses" value={t.businesses} onClick={() => setFilter('all')} active={filter === 'all'} />
        <Stat label="All good" value={t.ok} onClick={() => setFilter('ok')} active={filter === 'ok'} />
        <Stat label="With errors" value={t.withErrors} color={t.withErrors ? RED : undefined} onClick={() => setFilter('error')} active={filter === 'error'} />
        <Stat label="Need setup" value={t.needSetup} color={t.needSetup ? AMBER : undefined} onClick={() => setFilter('setup')} active={filter === 'setup'} />
        <Stat label="Open errors" value={t.open} color={t.open ? RED : undefined} />
        <Stat label="Solved" value={t.solved} />
      </div>

      {loading && !data ? <Loading /> : list.length === 0 ? (
        <div style={{ ...card, padding: 40, textAlign: 'center', color: C.textMuted }}>
          {filter === 'all' ? 'No businesses yet.' : 'No businesses in this group.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {list.map(b => <BusinessCard key={b.id} b={b} categories={data.categories} onOpen={() => navigate(`health/${b.id}`)} />)}
        </div>
      )}
      {isAdmin && <PlatformErrors />}
    </div>
  );
}

// Errors that happened outside any business (start-up, schedulers). Platform admins only.
function PlatformErrors() {
  const { data, refetch } = usePolling(() => api.health.platformErrors(), 60000, []);
  const items = data?.items || [];
  if (!items.length) return null;
  return (
    <div style={{ ...card, padding: '16px 20px', marginTop: 18 }} aria-label="System messages">
      <div style={{ fontWeight: 700, color: C.text, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}><AlertTriangle size={15} color={RED.fg} /> System messages</div>
      <p style={{ margin: '0 0 10px', fontSize: 13, color: C.textSecondary }}>From the server, not from one business. Clear the ones you have read.</p>
      {items.map(it => (
        <div key={it.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '7px 0', borderTop: `1px solid ${C.border}`, fontSize: 14, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, color: C.textSecondary, minWidth: 90 }}>{it.source}</span>
          <span style={{ flex: '1 1 240px', color: C.text, overflowWrap: 'anywhere' }}>{it.message}{it.count > 1 ? ` (×${it.count})` : ''}</span>
          <span style={{ color: C.textMuted, whiteSpace: 'nowrap' }}>{relativeTime(it.last_at)}</span>
          <button style={{ ...btn(), height: 34 }} onClick={async () => { await api.health.clearPlatformError(it.id).catch(() => {}); refetch(); }}>Clear</button>
        </div>))}
    </div>);
}

function BusinessCard({ b, categories, onOpen }) {
  const st = STATE[b.state] || STATE.ok;
  return (
    <button onClick={onOpen} className="rv-health-row" style={{ ...card, fontFamily: FONT, color: C.text }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.name}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 5, fontSize: 13, color: C.textSecondary }}>
          <Pill color={st}>{b.state === 'ok' ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />} {st.label}</Pill>
          {b.lastAt ? `Last error ${relativeTime(b.lastAt)}` : b.state === 'setup' ? 'No WhatsApp number connected' : ''}
        </div>
      </div>
      <div style={{ fontSize: 14 }}>
        {b.numbers.map((n, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: (NUM_HEALTH[n.health] || RED).dot }} />+{n.number || 'unknown'}
          </div>
        ))}
        <div style={{ fontSize: 13, color: C.textSecondary, marginTop: 4 }}><b style={{ color: b.open ? RED.fg : C.text }}>{b.open} open</b>, {b.solved} solved</div>
      </div>
      <div className="rv-health-cats">
        {(categories || []).map(c => {
          const open = b.categories?.[c.key]?.open || 0;
          const Icon = CAT_ICON[c.key] || AlertTriangle;
          return (
            <span key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: open ? RED.fg : C.textSecondary, fontWeight: open ? 700 : 400 }}>
              <Icon size={14} style={{ flexShrink: 0 }} /> {c.label}{open ? `: ${open}` : ''}{!open && <CheckCircle2 size={13} color={GREEN.dot} aria-label="no errors" style={{ flexShrink: 0 }} />}
            </span>
          );
        })}
      </div>
      <ChevronRight size={18} color={C.textSecondary} />
    </button>
  );
}

// Container queries, because the app is drawn at its own scale (APP_ZOOM), so screen-size queries do not match.
const HEALTH_CSS = `
.rv-health { container-type: inline-size; }
.rv-health-row { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(190px, .8fr) minmax(0, 2.6fr) auto; gap: 14px 28px; align-items: center; width: 100%; text-align: left; padding: 18px 20px; cursor: pointer; }
.rv-health-row:hover { background: var(--c-hover) !important; }
.rv-health-cats { display: grid; grid-template-columns: repeat(auto-fill, minmax(165px, 1fr)); gap: 8px 16px; }
.rv-health-log { display: grid; grid-template-columns: 22px 170px 110px 150px minmax(0, 1fr); gap: 10px; }
@container (max-width: 1000px) {
  .rv-health-row { grid-template-columns: minmax(0, 1fr) auto; }
  .rv-health-row > :nth-child(2), .rv-health-row > :nth-child(3) { grid-column: 1; }
  .rv-health-row > :last-child { grid-column: 2; grid-row: 1; }
  .rv-health-log { grid-template-columns: 22px minmax(0, 1fr) auto; }
  .rv-health-log > :nth-child(4) { display: none; }
  .rv-health-log > :nth-child(5) { grid-column: 2 / -1; }
}
`;

/* ───────────────────────────── one business ───────────────────────────── */

function BusinessHealth({ bizId, navigate, onOpenBusiness }) {
  const [source, setSource] = useState('');
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [err, setErr] = useState('');
  const { data, loading, error, refetch } = usePolling(() => api.health.issues(bizId, { source, status, q: search }), 30000, [bizId, source, status, search]);
  const overview = usePolling(() => api.health.overview(), 30000, [bizId]);
  const stats = overview.data?.businesses?.find(b => b.id === bizId);
  const cats = data?.categories || overview.data?.categories || [];

  const toggle = async (it) => {
    const key = `${it.source}:${it.sourceId}`;
    setBusyKey(key); setErr('');
    try {
      await api.health.resolve(bizId, { source: it.source, sourceId: it.sourceId, solved: !it.solved });
      refetch(); overview.refetch();
    } catch (e) { setErr(e?.message || String(e)); } finally { setBusyKey(''); }
  };

  return (
    <div className="rv-health" style={{ padding: '26px 30px 40px', fontFamily: FONT, ...PAGE_WIDTH }}>
      <style>{HEALTH_CSS}</style>
      <Header
        title={data?.business?.name || stats?.name || 'Business'}
        subtitle="Problems in this business by category. Click a column to filter; each record shows how to fix it."
        left={<button style={btn()} onClick={() => navigate('health')}><ArrowLeft size={14} /> All businesses</button>}
        right={<>
          <button style={btn()} onClick={() => { refetch(); overview.refetch(); }}><RefreshCw size={14} /> Refresh</button>
          {onOpenBusiness && <button style={btn(true)} onClick={() => onOpenBusiness(bizId, 'home')}><ExternalLink size={14} /> Open business</button>}
        </>}
      />
      {(error || err) && <Notice color={RED}>{error || err}</Notice>}

      {/* category columns */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, margin: '18px 0' }}>
        <CategoryColumn label="All categories" Icon={Activity} v={{ open: stats?.open || 0, solved: stats?.solved || 0 }}
          active={!source} onClick={() => setSource('')} />
        {cats.map(c => (
          <CategoryColumn key={c.key} label={c.label} Icon={CAT_ICON[c.key]} v={stats?.categories?.[c.key] || { open: 0, solved: 0 }}
            active={source === c.key} onClick={() => setSource(source === c.key ? '' : c.key)} />
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        {[['open', 'Open'], ['solved', 'Solved'], ['all', 'All']].map(([k, l]) => (
          <button key={k} onClick={() => setStatus(k)} style={{ ...btn(status === k), height: 34 }}>{l}</button>
        ))}
        <input aria-label="Search errors" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search errors…"
          style={{ marginLeft: 'auto', height: 30, border: `1px solid ${C.border}`, borderRadius: 4, padding: '0 10px', fontFamily: FONT, fontSize: 13, minWidth: 220, background: 'var(--c-cardBg)', color: C.text }} />
      </div>

      {loading && !data ? <Loading /> : (data?.items || []).length === 0 ? (
        <div style={{ ...card, padding: 36, textAlign: 'center', color: GREEN.fg }}>
          <CheckCircle2 size={22} style={{ marginBottom: 6 }} />
          <div style={{ fontWeight: 700 }}>{status === 'solved' ? 'Nothing marked solved yet.' : 'No open problems here.'}</div>
          <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>Message-type problems from the last 30 days are shown.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {data.items.map(it => {
            const Icon = CAT_ICON[it.source] || AlertTriangle;
            const col = it.solved ? GREEN : RED;
            const key = `${it.source}:${it.sourceId}`;
            const catLabel = cats.find(c => c.key === it.source)?.label || it.source;
            return (
              <div key={key} style={{ ...card, padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ width: 30, height: 30, borderRadius: 4, background: col.bg, color: col.fg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon size={15} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 13.5, color: C.text }}>{it.title}</span>
                      <Pill color={col}>{it.solved ? 'Solved' : 'Open'}</Pill>
                      <span style={{ fontSize: 13, color: C.textMuted }}>{catLabel} · {it.at ? relativeTime(it.at) : '—'}</span>
                    </div>
                    <div style={{ fontSize: 13, color: RED.fg, marginTop: 4, wordBreak: 'break-word' }}>{it.detail}</div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: AMBER.bg, border: `1px solid ${AMBER.bd}`, borderRadius: 4, padding: '8px 10px', marginTop: 8 }}>
                      <Lightbulb size={14} color={AMBER.fg} style={{ flexShrink: 0, marginTop: 1 }} />
                      <div style={{ fontSize: 13, color: AMBER.fg, lineHeight: 1.45 }}><b>How to fix:</b> {it.suggestion}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
                    <button style={btn(!it.solved)} disabled={busyKey === key} onClick={() => toggle(it)}>
                      {busyKey === key ? <Loader2 size={13} className="spin" /> : it.solved ? <RotateCcw size={13} /> : <CheckCircle2 size={13} />}
                      {it.solved ? 'Reopen' : 'Mark solved'}
                    </button>
                    {onOpenBusiness && (
                      <button style={btn()} onClick={() => it.source === 'number' ? navigate('businesses') : onOpenBusiness(bizId, FIX_PAGE[it.source] || 'home')}>
                        <Wrench size={13} /> Go to fix
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CategoryColumn({ label, Icon, v, active, onClick }) {
  const col = v.open ? RED : GREEN;
  return (
    <button onClick={onClick} style={{
      ...card, textAlign: 'left', padding: 14, cursor: 'pointer', fontFamily: FONT,
      outline: active ? `2px solid ${C.primary}` : 'none', background: active ? col.bg : 'var(--c-cardBg)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: C.textSecondary }}>
        {Icon && <Icon size={13} />} {label}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 8 }}>
        <span style={{ fontSize: 24, fontWeight: 800, color: col.fg }}>{v.open}</span>
        <span style={{ fontSize: 13, color: C.textMuted }}>open</span>
      </div>
      <div style={{ fontSize: 13, color: GREEN.fg, marginTop: 2 }}>{v.solved} solved</div>
    </button>
  );
}

/* ───────────────────────────── bits ───────────────────────────── */

function Header({ title, subtitle, left, right }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 260 }}>
        {left && <div style={{ marginBottom: 10 }}>{left}</div>}
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Activity size={22} color={C.primary} /> {title}
        </h1>
        <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>{subtitle}</div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignSelf: 'flex-end' }}>{right}</div>
    </div>
  );
}

function Stat({ label, value, color, onClick, active }) {
  return (
    <div onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} aria-pressed={onClick ? !!active : undefined} onKeyDown={onClick ? (e => { if (e.key === 'Enter') onClick(); }) : undefined} style={{ ...card, padding: '14px 16px', cursor: onClick ? 'pointer' : 'default', outline: active ? `2px solid ${C.primary}` : 'none' }}>
      <div style={{ fontSize: 13, color: C.textSecondary, fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color: color ? color.fg : C.text, marginTop: 4 }}>{value ?? '—'}</div>
    </div>
  );
}

function Pill({ color, children }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 6, fontSize: 13, fontWeight: 700, background: color.bg, color: color.fg, border: `1px solid ${color.bd}` }}>{children}</span>;
}

function Notice({ color, children }) {
  return <div style={{ background: color.bg, color: color.fg, border: `1px solid ${color.bd}`, borderRadius: 4, padding: '9px 12px', fontSize: 13, margin: '12px 0' }}>{children}</div>;
}

function Loading() {
  return <div style={{ padding: 40, textAlign: 'center', color: C.textMuted }}><Loader2 size={18} className="spin" /> Loading…</div>;
}

/* ───────────────────────────── activity log ───────────────────────────── */

const ST = { ok: { ...GREEN, label: 'OK' }, pending: { ...AMBER, label: 'Pending' }, error: { ...RED, label: 'Error' } };
const DAYS = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
const fmtTime = (ts) => { try { return new Date(ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return '—'; } };

function ActivityLog({ bizId, navigate, onOpenBusiness }) {
  const [source, setSource] = useState('');
  const [state, setState] = useState('all');
  const [days, setDays] = useState(7);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [live, setLive] = useState(true);
  const [open, setOpen] = useState(null);
  const { data, loading, error, refetch } = usePolling(
    () => api.health.activity(bizId, { source, state, days, q: query }),
    live ? 15000 : 24 * 3600 * 1000, [bizId, source, state, days, query]);
  const cats = data?.categories || [];
  const counts = data?.counts || {};
  const tot = Object.values(counts).reduce((a, c) => ({ ok: a.ok + c.ok, pending: a.pending + c.pending, error: a.error + c.error }), { ok: 0, pending: 0, error: 0 });

  return (
    <div className="rv-health" style={{ padding: '26px 30px 40px', fontFamily: FONT, ...PAGE_WIDTH }}>
      <style>{HEALTH_CSS}</style>
      <Header
        title={`${data?.business?.name || 'Business'} · Activity log`}
        subtitle={<>Everything that happened, with its status. {live ? 'Live: refreshes every 15 seconds.' : 'Live updates paused.'}</>}
        left={<button style={btn()} onClick={() => navigate('health')}><ArrowLeft size={14} /> All businesses</button>}
        right={<>
          <button style={btn(live)} onClick={() => setLive(v => !v)}>
            <span style={{ width: 8, height: 8, borderRadius: 8, background: live ? '#fff' : GREEN.dot }} /> {live ? 'Live' : 'Paused'}
          </button>
          <button style={btn()} onClick={refetch}><RefreshCw size={14} /> Refresh</button>
          {onOpenBusiness && <button style={btn()} onClick={() => onOpenBusiness(bizId, 'home')}><ExternalLink size={14} /> Open business</button>}
        </>}
      />
      {error && <Notice color={RED}>{error}</Notice>}

      {/* totals */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, margin: '18px 0 12px' }}>
        <Stat label={`All events · ${DAYS.find(d => d[0] === days)?.[1]}`} value={tot.ok + tot.pending + tot.error} onClick={() => setState('all')} active={state === 'all'} />
        <Stat label="OK" value={tot.ok} color={GREEN} onClick={() => setState('ok')} active={state === 'ok'} />
        <Stat label="Pending" value={tot.pending} color={AMBER} onClick={() => setState('pending')} active={state === 'pending'} />
        <Stat label="Errors" value={tot.error} color={tot.error ? RED : GREEN} onClick={() => setState('error')} active={state === 'error'} />
      </div>

      {/* category columns */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        {cats.map(c => {
          const v = counts[c.key] || { ok: 0, pending: 0, error: 0 };
          const Icon = CAT_ICON[c.key] || Activity;
          const col = v.error ? RED : v.pending && !v.ok ? AMBER : GREEN;
          const active = source === c.key;
          return (
            <button key={c.key} onClick={() => setSource(active ? '' : c.key)} style={{
              ...card, textAlign: 'left', padding: 12, cursor: 'pointer', fontFamily: FONT,
              outline: active ? `2px solid ${C.primary}` : 'none', background: active ? col.bg : 'var(--c-cardBg)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: C.textSecondary }}><Icon size={13} /> {c.label}</div>
              <div style={{ display: 'flex', gap: 10, marginTop: 8, fontSize: 13, fontWeight: 700 }}>
                <span style={{ color: GREEN.fg }}>{v.ok} ok</span>
                <span style={{ color: AMBER.fg }}>{v.pending} pending</span>
                <span style={{ color: RED.fg }}>{v.error} error</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* filters */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <form onSubmit={e => { e.preventDefault(); setQuery(q); }} style={{ display: 'flex', alignItems: 'center', gap: 6, ...card, padding: '0 10px', height: 34, minWidth: 260 }}>
          <Search size={14} color={C.textMuted} />
          <input value={q} onChange={e => setQ(e.target.value)} onBlur={() => setQuery(q)} placeholder="Search number, name, error text…"
            style={{ border: 'none', outline: 'none', flex: 1, fontSize: 13, fontFamily: FONT, background: 'transparent' }} />
        </form>
        {DAYS.map(([d, l]) => <button key={d} style={{ ...btn(days === d), height: 34 }} onClick={() => setDays(d)}>{l}</button>)}
        {source && <button style={{ ...btn(), height: 34 }} onClick={() => setSource('')}>Category: {cats.find(c => c.key === source)?.label} ✕</button>}
        <span style={{ marginLeft: 'auto', fontSize: 13, color: C.textMuted }}>{data ? `${data.items.length} shown` : ''}</span>
      </div>

      {/* table */}
      {loading && !data ? <Loading /> : (data?.items || []).length === 0 ? (
        <div style={{ ...card, padding: 36, textAlign: 'center', color: C.textMuted }}>Nothing recorded for these filters.</div>
      ) : (
        <div style={{ ...card, overflow: 'hidden' }}>
          <div className="rv-health-log" style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, color: C.textSecondary, borderBottom: `1px solid ${C.border}` }}>
            <span /><span>Status</span><span>Time</span><span>Category</span><span>What happened</span>
          </div>
          {data.items.map(it => {
            const st = ST[it.state] || ST.ok;
            const Icon = CAT_ICON[it.source] || Activity;
            const key = `${it.source}:${it.id}`;
            const isOpen = open === key;
            return (
              <div key={key} style={{ borderBottom: `1px solid ${C.border}` }}>
                <div onClick={() => setOpen(isOpen ? null : key)} className="rv-health-log" style={{ padding: '10px 14px', alignItems: 'center', cursor: 'pointer', fontSize: 13.5 }}>
                  {isOpen ? <ChevronDown size={14} color={C.textMuted} /> : <ChevronRight size={14} color={C.textMuted} />}
                  <Pill color={st}>{st.label} · {it.label}</Pill>
                  <span style={{ color: C.textSecondary }} title={fmtTime(it.at)}>{it.at ? relativeTime(it.at) : '—'}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: C.textSecondary }}><Icon size={13} /> {cats.find(c => c.key === it.source)?.label || it.source}</span>
                  <span style={{ minWidth: 0 }}>
                    <b style={{ color: C.text }}>{it.title}</b>
                    {it.detail && <span style={{ color: it.state === 'error' ? RED.fg : C.textMuted }}> — {it.detail.length > 140 && !isOpen ? it.detail.slice(0, 140) + '…' : it.detail}</span>}
                  </span>
                </div>
                {isOpen && (
                  <div style={{ padding: '0 14px 12px 46px', fontSize: 13, color: C.textSecondary, lineHeight: 1.6 }}>
                    <div><b>Time:</b> {fmtTime(it.at)}</div>
                    <div><b>Status:</b> {st.label} ({it.label})</div>
                    {it.ref && <div><b>Reference:</b> {it.source === 'message' ? `WhatsApp number +${it.ref}` : it.ref}</div>}
                    <div><b>Record ID:</b> {it.source} #{it.id}</div>
                    {it.detail && <div style={{ wordBreak: 'break-word' }}><b>Details:</b> {it.detail}</div>}
                    {it.suggestion && (
                      <div style={{ display: 'flex', gap: 8, background: AMBER.bg, border: `1px solid ${AMBER.bd}`, borderRadius: 4, padding: '8px 10px', marginTop: 8, color: AMBER.fg }}>
                        <Lightbulb size={14} style={{ flexShrink: 0, marginTop: 2 }} /> <span><b>How to fix:</b> {it.suggestion}</span>
                      </div>
                    )}
                    {onOpenBusiness && FIX_PAGE[it.source] && (
                      <button style={{ ...btn(), marginTop: 8 }} onClick={() => it.source === 'number' ? navigate('businesses') : onOpenBusiness(bizId, FIX_PAGE[it.source])}>
                        <ExternalLink size={13} /> Open {cats.find(c => c.key === it.source)?.label || 'page'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
