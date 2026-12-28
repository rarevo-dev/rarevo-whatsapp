import { useState, useEffect } from 'react';
import MyWorkPanel from '../components/MyWorkPanel.jsx';
import {
  Users, UserPlus, Inbox, Send, Activity, Zap, MessageCircle,
  Megaphone, AlertTriangle, Info, ArrowUpRight, ArrowDownRight,
  FileText, Trophy, RefreshCw, X, Tag, Plus, Headset, CheckCircle2,
} from 'lucide-react';
import { C, FONT } from '../constants.js';
import { api } from '../api.js';
import { usePolling } from '../hooks/usePolling.js';
import OptionList from '../components/OptionStatus.jsx';
import useBizActions from '../hooks/useBizActions.js';
import { getBusinessId } from '../tenant.js';

const RANGES = [
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
];

const KPI_ICONS = {
  contacts: Users, newLeads: UserPlus, open: Inbox, sent: Send,
  response: Activity, automations: Zap, convos: MessageCircle,
};

const fmt = (n) => (n ?? 0).toLocaleString('en-IN');
const shortDate = (s) => new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

// ── Small custom tooltip for KPI info icons ────────────────────────────
function InfoIcon({ text }) {
  const [show, setShow] = useState(false);
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', marginLeft: 5 }}
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      <Info size={13} strokeWidth={2.5} style={{ color: C.textMuted, cursor: 'help' }} />
      {show && (
        <span style={{
          position: 'absolute', bottom: '150%', left: '50%', transform: 'translateX(-50%)',
          background: '#111111', color: '#fff', fontSize: 11, lineHeight: 1.45,
          padding: '7px 9px', borderRadius: 6, width: 210, zIndex: 60,
          boxShadow: C.shadowMd, fontFamily: FONT, fontWeight: 500,
          pointerEvents: 'none', textAlign: 'left',
        }}>{text}</span>
      )}
    </span>
  );
}

function Card({ children, style }) {
  return (
    <div className="rv-card" style={{
      background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12,
      boxShadow: C.shadowSm, padding: 18, ...style,
    }}>{children}</div>
  );
}

// Friendly empty state: what's missing and one button to fix it.
function EmptyState({ icon: Icon, title, hint, action, onAction }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 6, padding: '18px 10px', fontFamily: FONT }}>
      {Icon && <span style={{ width: 40, height: 40, borderRadius: 20, background: C.pageBg, color: C.textMuted, display: 'grid', placeItems: 'center', marginBottom: 2 }}><Icon size={18} /></span>}
      <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{title}</div>
      {hint && <div style={{ fontSize: 12, color: C.textMuted, maxWidth: 300, lineHeight: 1.45 }}>{hint}</div>}
      {action && onAction && (
        <button onClick={onAction} style={{ marginTop: 6, height: 30, padding: '0 12px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.cardBg, color: C.text, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{action}</button>
      )}
    </div>
  );
}

function SectionTitle({ icon: Icon, children, right }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {Icon && <Icon size={16} strokeWidth={2.2} style={{ color: C.textSecondary }} />}
        <span style={{ fontSize: 14, fontWeight: 700, color: C.text, fontFamily: FONT }}>{children}</span>
      </div>
      {right}
    </div>
  );
}

// ── KPI card (number is a clickable drill-down) ─────────────────────────
function KpiCard({ tile, onSelect }) {
  const Icon = KPI_ICONS[tile.key] || Activity;
  const value = tile.unit === '%' ? `${tile.value}%` : fmt(tile.value);
  const hasDelta = tile.delta != null;
  const up = hasDelta && tile.delta >= 0;
  return (
    <Card style={{ padding: 16, transition: 'box-shadow .15s ease, transform .15s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 12, fontWeight: 600, color: C.textSecondary, fontFamily: FONT }}>
          {tile.label}
          {tile.tooltip && <InfoIcon text={tile.tooltip} />}
        </div>
        <span style={{
          width: 30, height: 30, borderRadius: 8, background: C.primaryLight,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon size={15} strokeWidth={2.2} style={{ color: C.primary }} />
        </span>
      </div>
      <button
        onClick={() => onSelect(tile)}
        title={`View ${tile.label.toLowerCase()} details`}
        style={{
          border: 'none', background: 'none', padding: 0, cursor: 'pointer',
          fontSize: 28, fontWeight: 700, color: C.text, fontFamily: FONT, fontVariantNumeric: 'tabular-nums',
          margin: '10px 0 6px', letterSpacing: '-.01em', display: 'inline-block',
          textDecorationColor: C.border, textUnderlineOffset: 4,
        }}
        onMouseEnter={e => { e.currentTarget.style.color = C.primary; e.currentTarget.style.textDecoration = 'underline'; }}
        onMouseLeave={e => { e.currentTarget.style.color = C.text; e.currentTarget.style.textDecoration = 'none'; }}
      >
        {value}
      </button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 18 }}>
        {hasDelta && (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 2,
            fontSize: 11.5, fontWeight: 700, fontFamily: FONT, fontVariantNumeric: 'tabular-nums',
            color: up ? C.green : C.primary,
          }}>
            {up ? <ArrowUpRight size={13} strokeWidth={2.5} /> : <ArrowDownRight size={13} strokeWidth={2.5} />}
            {Math.abs(tile.delta)}%
          </span>
        )}
        {tile.sub && <span style={{ fontSize: 11.5, color: C.textMuted, fontFamily: FONT }}>{tile.sub}</span>}
      </div>
    </Card>
  );
}

// ── KPI drill-down modal: lists the items behind a KPI number ───────────
function KpiDetailModal({ tile, range, onClose }) {
  const [state, setState] = useState({ loading: true, error: null, data: null });
  useEffect(() => {
    let alive = true;
    setState({ loading: true, error: null, data: null });
    api.dashboardDetails(tile.key, range)
      .then(d => { if (alive) setState({ loading: false, error: null, data: d }); })
      .catch(() => { if (alive) setState({ loading: false, error: 'Failed to load details', data: null }); });
    return () => { alive = false; };
  }, [tile.key, range]);

  const { loading, error, data } = state;
  const items = data?.items || [];
  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 200,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: C.cardBg, borderRadius: 6, boxShadow: C.shadowLg, width: 'min(540px, 100%)',
        maxHeight: '82vh', display: 'flex', flexDirection: 'column', fontFamily: FONT,
      }}>
        {/* header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 18px', borderBottom: `1px solid ${C.border}` }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>{data?.title || tile.label}</div>
            <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>
              {loading ? 'Loading…' : `${fmt(data?.count ?? 0)} ${data?.count === 1 ? 'item' : 'items'}`}
            </div>
          </div>
          <button onClick={onClose} title="Close" style={{ border: 'none', background: C.pageBg, borderRadius: 6, width: 30, height: 30, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: C.textSecondary }}>
            <X size={16} strokeWidth={2.4} />
          </button>
        </div>
        {/* body */}
        <div style={{ overflowY: 'auto', padding: '6px 0' }}>
          {loading && (
            <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} style={{ height: 38, background: C.pageBg, borderRadius: 6, opacity: 0.7 }} />
              ))}
            </div>
          )}
          {!loading && error && (
            <div style={{ margin: 18, background: C.primaryLight, color: '#A32D2D', border: '1px solid #F3C9C9', borderRadius: 6, padding: '12px 14px', fontSize: 13 }}>{error}</div>
          )}
          {!loading && !error && items.length === 0 && (
            <div style={{ padding: '32px 18px', textAlign: 'center', fontSize: 13, color: C.textMuted }}>No items to show.</div>
          )}
          {!loading && !error && items.map((it, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px', borderTop: i === 0 ? 'none' : `1px solid ${C.border}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.primary || '—'}</div>
                {it.secondary && <div style={{ fontSize: 11.5, color: C.textMuted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.secondary}</div>}
              </div>
              {it.meta && (
                <div style={{
                  fontSize: 11.5, fontFamily: FONT, fontVariantNumeric: 'tabular-nums', flexShrink: 0,
                  color: it.meta === 'No reply' ? C.primary : it.meta === 'Replied' || it.meta === 'active' ? C.green : C.textSecondary,
                  fontWeight: it.meta === 'No reply' || it.meta === 'active' ? 700 : 500,
                }}>{it.meta}</div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Lead funnel (horizontal bars) ──────────────────────────────────────
function FunnelBars({ funnel, onAction }) {
  const stages = funnel.stages || [];
  const max = Math.max(1, ...stages.map(s => s.count));
  if (stages.length === 0) {
    return <EmptyState icon={Users} title="No lead stages yet" hint="Add leads and set their status on the Leads page." action="Go to Leads" onAction={onAction} />;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {stages.map((s, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 120, fontSize: 12, color: C.textSecondary, fontFamily: FONT, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={s.name}>{s.name}</div>
          <div style={{ flex: 1, height: 22, background: C.pageBg, borderRadius: 6, overflow: 'hidden' }}>
            <div title={`${s.name}: ${fmt(s.count)} leads`} style={{
              width: `${(s.count / max) * 100}%`, height: '100%', background: s.color || C.primary,
              borderRadius: 6, minWidth: s.count > 0 ? 4 : 0, transition: 'width .3s ease',
            }} />
          </div>
          <div style={{ width: 44, textAlign: 'right', fontSize: 13, fontWeight: 600, fontFamily: FONT, fontVariantNumeric: 'tabular-nums', color: C.text }}>{fmt(s.count)}</div>
        </div>
      ))}
    </div>
  );
}

// ── Tag distribution donut ─────────────────────────────────────────────
function polar(cx, cy, r, a) { return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; }
function arcPath(cx, cy, R, r, a0, a1) {
  const large = (a1 - a0) > Math.PI ? 1 : 0;
  const [x0, y0] = polar(cx, cy, R, a0), [x1, y1] = polar(cx, cy, R, a1);
  const [x2, y2] = polar(cx, cy, r, a1), [x3, y3] = polar(cx, cy, r, a0);
  return `M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${r},${r} 0 ${large} 0 ${x3},${y3} Z`;
}
function TagDonut({ data, people, onAction }) {
  const [hover, setHover] = useState(-1);
  const total = data.reduce((s, d) => s + d.count, 0);
  if (total === 0) {
    return <EmptyState icon={Tag} title="No tags applied yet" hint="Tags group your customers so you can see who is who at a glance." action="Tag contacts" onAction={onAction} />;
  }
  const cx = 80, cy = 80, R = 74, r = 48;
  let acc = 0;
  const segs = data.map((d, i) => {
    const a0 = (acc / total) * 2 * Math.PI; acc += d.count;
    const a1 = (acc / total) * 2 * Math.PI;
    return { ...d, a0, a1, i };
  });
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
      <svg viewBox="0 0 160 160" width="150" height="150" style={{ flexShrink: 0 }}>
        {data.length === 1 ? (
          <circle cx={cx} cy={cy} r={(R + r) / 2} fill="none" stroke={data[0].color || C.primary} strokeWidth={R - r}>
            <title>{`${data[0].name}: ${fmt(data[0].count)} (100%)`}</title>
          </circle>
        ) : segs.map((s) => (
          <path key={s.i} d={arcPath(cx, cy, R, r, s.a0, s.a1)} fill={s.color || C.primary}
            opacity={hover === -1 || hover === s.i ? 1 : 0.38}
            onMouseEnter={() => setHover(s.i)} onMouseLeave={() => setHover(-1)}
            style={{ transition: 'opacity .15s', cursor: 'default' }}>
            <title>{`${s.name}: ${fmt(s.count)} (${Math.round((s.count / total) * 100)}%)`}</title>
          </path>
        ))}
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="22" fontWeight="600" fill={C.text} fontFamily="DM Mono">{fmt(people ?? total)}</text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize="10" fill={C.textMuted} fontFamily="DM Sans">people</text>
      </svg>
      <div style={{ flex: 1, minWidth: 140, display: 'flex', flexDirection: 'column', gap: 7 }}>
        {data.map((d, i) => (
          <div key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(-1)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontFamily: FONT, opacity: hover === -1 || hover === i ? 1 : 0.5, transition: 'opacity .15s' }}>
            <span style={{ width: 10, height: 10, borderRadius: 6, background: d.color || C.primary, flexShrink: 0 }} />
            <span style={{ color: C.textSecondary, fontWeight: 600, flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={d.name}>{d.name}</span>
            <span style={{ color: C.text, fontFamily: FONT, fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{fmt(d.count)}</span>
          </div>
        ))}
        {people != null && people < total && <div style={{ fontSize: 12, color: C.textSecondary, fontFamily: FONT }}>Some people have more than one tag.</div>}
      </div>
    </div>
  );
}

// ── Automation performance ─────────────────────────────────────────────
function AutomationStat({ label, value, color }) {
  return (
    <div style={{ flex: 1, textAlign: 'center', padding: '4px 0' }}>
      <div style={{ fontSize: 20, fontWeight: 600, fontFamily: FONT, fontVariantNumeric: 'tabular-nums', color: color || C.text }}>{value}</div>
      <div style={{ fontSize: 10.5, color: C.textMuted, fontFamily: FONT, fontWeight: 600, marginTop: 2 }}>{label}</div>
    </div>
  );
}

// ── Page ───────────────────────────────────────────────────────────────
export default function HomePage({ user, onPageChange, options = [], canOpenPage = () => true }) {
  const [range, setRange] = useState('7d');
  const [detailTile, setDetailTile] = useState(null);
  const { data, loading, error } = usePolling(() => api.dashboard(range), 60000, [range]);

  const go = (p) => onPageChange && onPageChange(p);
  const perms = useBizActions(user);
  // Org-wide view for admins / managers / supervisors; quick actions only for what this role can do.
  const isAdmin = perms.can('chats.assign', 'analytics.view');
  const greeting = user?.displayName || user?.username || 'there';

  const has = (page, ...needed) => perms.sees(page) && perms.can(...needed);
  const quickActions = [
    has('chatbot-builder', 'automations.edit') && { label: 'Automation', hint: 'Reply to customers automatically', icon: Zap, page: 'chatbot-builder', create: true },
    has('bulk-message', 'campaigns.create') && { label: 'Broadcast', hint: 'Message many customers at once', icon: Megaphone, page: 'bulk-message', create: true },
    has('template-builder', 'campaigns.create', 'settings.edit') && { label: 'Template', hint: 'A message Meta approves for sending', icon: FileText, page: 'template-builder', create: true },
    has('chats', 'chats.view') && !has('bulk-message', 'campaigns.create') && { label: 'Open Chats', icon: MessageCircle, page: 'chats', primary: true },
    has('contacts', 'customers.view') && !has('bulk-message', 'campaigns.create') && { label: 'Contacts', icon: Users, page: 'contacts' },
  ].filter(Boolean);


  return (
    <div style={{ padding: '24px 28px', fontFamily: FONT, width: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 18, flexWrap: 'wrap', gap: 14 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: C.text, margin: 0, letterSpacing: '-.02em', fontFamily: FONT }}>
            {timeGreeting()}, {greeting}
          </h1>
          <p style={{ fontSize: 13, color: C.textSecondary, margin: '4px 0 0', fontFamily: FONT }}>
            {isAdmin ? 'Business overview' : 'Your activity'} · last {RANGES.find(r => r.key === range)?.label}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* Range selector */}
          <div style={{ display: 'flex', background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 8, padding: 3, gap: 2 }}>
            {RANGES.map(r => {
              const active = r.key === range;
              return (
                <button key={r.key} onClick={() => setRange(r.key)} style={{
                  border: 'none', cursor: 'pointer', fontFamily: FONT, fontSize: 12, fontWeight: 600,
                  padding: '6px 12px', borderRadius: 6,
                  background: active ? C.text : 'transparent', color: active ? '#fff' : C.textSecondary,
                }}>{r.label}</button>
              );
            })}
          </div>
          {/* Shortcuts that are not "create" actions stay as buttons */}
          {quickActions.filter(a => !a.create).map(a => (
            <button key={a.label} onClick={() => go(a.page)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontFamily: FONT,
              fontSize: 12.5, fontWeight: 600, height: 34, padding: '0 12px', borderRadius: 8,
              border: a.primary ? 'none' : `1px solid ${C.border}`,
              background: a.primary ? C.primary : C.cardBg,
              color: a.primary ? '#fff' : C.text,
            }}>
              <a.icon size={14} strokeWidth={2.3} />{a.label}
            </button>
          ))}
          <NewMenu items={quickActions.filter(a => a.create)} onPick={go} />
        </div>
      </div>

      {/* One place for everything that needs action */}
      <AttentionBox perms={perms} />
      <OptionList options={options} onOpen={go} canOpenPage={canOpenPage} />
      {/* Team members who handle chats get their own queue first. */}
      {user?.role !== 'admin' && perms.can('chats.reply') && perms.sees('support-desk') && <div style={{ marginBottom: 22 }}><MyWorkPanel /></div>}

      {/* Error */}
      {error && (
        <div style={{ background: C.primaryLight, color: '#A32D2D', border: '1px solid #F3C9C9', borderRadius: 6, padding: '12px 14px', fontSize: 13, fontFamily: FONT, marginBottom: 16 }}>
          Couldn’t load the dashboard. Please try again in a moment.
        </div>
      )}

      {/* Loading skeleton */}
      {loading && !data && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 16 }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} style={{ height: 112, background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 6, opacity: 0.6 }} />
            ))}
          </div>
          <div style={{ height: 280, background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 6, opacity: 0.6 }} />
        </div>
      )}

      {data && (
        <>
          {/* Alert strip */}
          {data.alerts && data.alerts.length > 0 && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
              {data.alerts.map((al, i) => {
                const warn = al.level === 'warn';
                return (
                  <button key={i} onClick={() => go(al.page)} style={{
                    display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontFamily: FONT,
                    fontSize: 12.5, fontWeight: 600, padding: '7px 12px', borderRadius: 6,
                    border: `1px solid ${warn ? '#F3C9C9' : C.border}`,
                    background: warn ? C.primaryLight : C.cardBg,
                    color: warn ? '#A32D2D' : C.textSecondary,
                  }}>
                    <AlertTriangle size={13} strokeWidth={2.4} style={{ color: warn ? C.primary : C.textMuted }} />
                    {al.label}
                    <span style={{ fontFamily: FONT, fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{fmt(al.count)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* KPI scorecard */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 16 }}>
            {data.kpis.map(t => <KpiCard key={t.key} tile={t} onSelect={setDetailTile} />)}
          </div>

          {/* Funnel + Tag distribution */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16, marginBottom: 16 }}>
            <Card>
              <SectionTitle icon={Users}>
                Lead stages
              </SectionTitle>
              <FunnelBars funnel={data.funnel || { stages: [] }} onAction={has('leads', 'customers.view') ? () => go('leads') : null} />
            </Card>
            <Card>
              <SectionTitle icon={Trophy}>Contacts by tag</SectionTitle>
              <TagDonut people={data.taggedPeople} data={data.tagDistribution || []} onAction={has('contacts', 'customers.view') ? () => go('contacts') : null} />
            </Card>
          </div>

          {/* Automation + Broadcasts (admin) */}
          {(data.automations || data.broadcasts) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16, marginBottom: 16 }}>
              {data.automations && has('chatbot-builder', 'automations.view') && (
                <Card>
                  <SectionTitle icon={Zap} right={
                    <button onClick={() => go('chatbot-builder')} style={{ border: 'none', background: 'none', color: C.primary, cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: FONT }}>View all →</button>
                  }>Automation performance</SectionTitle>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 14 }}>
                    <span style={{ fontSize: 28, fontWeight: 600, fontFamily: FONT, fontVariantNumeric: 'tabular-nums', color: C.text }}>{data.automations.active}</span>
                    <span style={{ fontSize: 13, color: C.textMuted, fontFamily: FONT }}>of {data.automations.total} active</span>
                  </div>
                  <div style={{ display: 'flex', borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
                    <AutomationStat label={`runs · ${range}`} value={fmt(data.automations.runs.total)} />
                    <AutomationStat label="success" value={data.automations.successRate == null ? '—' : `${data.automations.successRate}%`} color={C.green} />
                    <AutomationStat label="waiting" value={fmt(data.automations.runs.paused)} color={C.amber} />
                    <AutomationStat label="errors" value={fmt(data.automations.runs.error)} color={data.automations.runs.error > 0 ? C.primary : C.text} />
                  </div>
                </Card>
              )}
              {data.broadcasts && has('bulk-message', 'campaigns.view') && (
                <Card>
                  <SectionTitle icon={Megaphone} right={
                    <button onClick={() => go('bulk-message')} style={{ border: 'none', background: 'none', color: C.primary, cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: FONT }}>View all →</button>
                  }>Recent broadcasts</SectionTitle>
                  {data.broadcasts.recent.length === 0 ? (
                    <EmptyState icon={Megaphone} title="No broadcasts yet" hint="Send one message to many customers at once with an approved template." action={perms.can('campaigns.create') ? 'New broadcast' : null} onAction={() => go('bulk-message')} />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                      {data.broadcasts.recent.map(b => (
                        <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, fontFamily: FONT }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.name || `Broadcast #${b.id}`}</div>
                            <div style={{ fontSize: 11, color: C.textMuted }}>{shortDate(b.createdAt)} · {b.messageType}</div>
                          </div>
                          <div style={{ textAlign: 'right', fontFamily: FONT, fontVariantNumeric: 'tabular-nums', fontSize: 12 }}>
                            {b.status === 'DRAFT' ? <span style={{ color: C.textMuted }}>Draft, {fmt(b.recipients)} people</span> : <><span style={{ color: C.green, fontWeight: 600 }}>{fmt(b.sent)}</span>
                            <span style={{ color: C.textMuted }}> of {fmt(b.recipients)} sent</span></>}
                            {b.failed > 0 && <span style={{ color: C.primary, fontWeight: 600 }}> · {fmt(b.failed)}✕</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}

          {/* footer note */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: C.textMuted, fontFamily: FONT, marginTop: 4 }}>
            <RefreshCw size={11} strokeWidth={2.2} /> Auto-refreshes every 60s · updated {new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
          </div>
        </>
      )}

      {detailTile && (
        <KpiDetailModal tile={detailTile} range={range} onClose={() => setDetailTile(null)} />
      )}
    </div>
  );
}

// Live status of this business (refreshes every 60s). Click → Health & Errors for this business.
function timeGreeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

// "+ New" button with a small menu (replaces three separate create buttons).
function NewMenu({ items, onPick }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [open]);
  if (!items.length) return null;
  return (
    <div style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
      <button onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 14px', borderRadius: 8, border: 'none',
        background: C.primary, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT,
      }}><Plus size={15} strokeWidth={2.6} /> New</button>
      {open && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: 40, width: 270, background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,.12)', padding: 6, zIndex: 50 }}>
          {items.map(a => (
            <button key={a.label} role="menuitem" onClick={() => { setOpen(false); onPick(a.page); }} style={{
              display: 'flex', width: '100%', gap: 10, alignItems: 'center', textAlign: 'left', border: 'none', background: 'transparent',
              padding: '9px 10px', borderRadius: 8, cursor: 'pointer', fontFamily: FONT,
            }} className="rv-menuitem">
              <span style={{ width: 30, height: 30, borderRadius: 8, background: C.primaryLight, color: C.primary, display: 'grid', placeItems: 'center', flexShrink: 0 }}><a.icon size={15} /></span>
              <span><span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: C.text }}>{a.label}</span><span style={{ fontSize: 11.5, color: C.textMuted }}>{a.hint}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// "Needs your attention": customers waiting for a person, errors, setup gaps.
// Each line has one button that takes you to the fix.
function AttentionBox({ perms }) {
  const bid = Number(getBusinessId());
  const canErrors = perms.can('errors.view');
  const canChats = perms.can('chats.reply') && perms.sees('support-desk');
  const { data: health } = usePolling(() => (canErrors ? api.health.overview() : Promise.resolve(null)), 60000, [bid, canErrors]);
  const { data: reqs } = usePolling(() => (canChats ? api.chatRequests.list() : Promise.resolve(null)), 30000, [bid, canChats]);
  const b = health?.businesses?.find(x => x.id === bid);
  const waiting = reqs?.requests?.length || 0;
  const items = [
    waiting > 0 && { icon: Headset, tone: ['#DCFCE7', '#15803D'], text: `${waiting} customer${waiting === 1 ? ' is' : 's are'} waiting for a team member`, action: 'Open', go: () => { const el = document.querySelector('[aria-label="My work"]'); if (el) el.scrollIntoView({ behavior: 'smooth' }); else window.location.hash = '#/chats'; } },
    b && b.open > 0 && { icon: AlertTriangle, tone: ['#FEE2E2', '#B91C1C'], text: `${b.open} problem${b.open === 1 ? '' : 's'} to look at (failed messages, errors)`, action: 'See fixes', go: () => { window.location.hash = `#/health/${bid}`; } },
    b && b.state === 'setup' && { icon: AlertTriangle, tone: ['#FEF3C7', '#B45309'], text: 'No WhatsApp number connected yet', action: 'Connect', go: () => { window.location.hash = '#/businesses'; } },
  ].filter(Boolean);
  if (!canErrors && !canChats) return null;
  if (!items.length) {
    if (!b) return null;
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18, fontSize: 12.5, color: '#047857', fontFamily: FONT }}>
        <CheckCircle2 size={15} /> All good: nothing needs your attention right now.
      </div>
    );
  }
  return (
    <div className="rv-card" style={{ background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, padding: '12px 16px', marginBottom: 20, fontFamily: FONT }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: C.text, marginBottom: 4 }}>Needs your attention</div>
      {items.map((it, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: i ? `1px solid ${C.border}` : 'none' }}>
          <span style={{ width: 30, height: 30, borderRadius: 8, background: it.tone[0], color: it.tone[1], display: 'grid', placeItems: 'center', flexShrink: 0 }}><it.icon size={15} /></span>
          <span style={{ flex: 1, fontSize: 13, color: C.text }}>{it.text}</span>
          <button onClick={it.go} style={{ height: 30, padding: '0 12px', borderRadius: 8, border: `1px solid ${C.border}`, background: C.cardBg, color: C.text, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>{it.action}</button>
        </div>
      ))}
    </div>
  );
}
