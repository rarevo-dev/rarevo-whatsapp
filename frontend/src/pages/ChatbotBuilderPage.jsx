import { useState, useEffect, useMemo, useRef } from 'react';
import { Plus, Pencil, Trash2, Loader2, Search, Bot, X, Copy, Upload, BarChart3, Megaphone } from 'lucide-react';
import DeleteConfirmModal from '../components/DeleteConfirmModal.jsx';
import AutomationBuilderView from '../components/AutomationBuilderView.jsx';
import { QuietSetting } from '../components/TeamChats.jsx';
import { useTableSelection, SelectAllCheckbox, RowCheckbox, BulkDeleteButton, runBulkDelete } from '../components/TableSelection.jsx';
import { AutomationLibraryModal } from '../components/LibraryModals.jsx';
import { api } from '../api.js';
import { C, FONT } from '../constants.js';

// ─── Design Tokens ────────────────────────────────────────────────────────────
const B = {
  bg: '#F7F7F3',
  card: '#FFFFFF',
  cardBorder: '#E5E5E0',
  innerBg: '#FAFAF7',
  innerBorder: '#EEEEE8',
  rowSep: '#F5F5F0',
  t1: '#111111',
  t2: '#222222',
  t3: '#444444',
  t4: '#666666',
  t5: '#777777',
  t6: '#888888',
  t7: '#999999',
  accent: C.primary,
  accentBg: C.primaryLight,
  accentDark: C.primaryHover,
  green: '#0F6E56',
  greenBright: '#1D9E75',
  greenBg: '#E1F5EE',
  red: '#A32D2D',
  redBg: '#FCEBEB',
  orange: '#E65100',
  orangeBg: '#FFF3E0',
};

const STATUS_STYLES = {
  active:   { color: B.green, bg: B.greenBg, dot: B.greenBright, label: 'Active' },
  inactive: { color: B.t6, bg: '#EEEDE8', dot: '#aaa', label: 'Inactive' },
  draft:    { color: B.orange, bg: B.orangeBg, dot: B.orange, label: 'Draft' },
};

function StatusBadge({ status }) {
  const st = STATUS_STYLES[status] || STATUS_STYLES.draft;
  return (
    <span style={{ padding: '4px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color, display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: FONT, whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: 6, background: st.dot, display: 'inline-block' }} />
      {st.label}
    </span>
  );
}

// New automations start from the trigger the user picks: no pre-filled content.
const uid = () => 'n' + Math.random().toString(36).slice(2, 9);
const TRIGGER_TEXT = {
  newContact:       { title: 'Trigger: New Customer', sub: 'First-ever message from this number' },
  returningContact: { title: 'Trigger: Returning Customer', sub: 'Customer who has messaged before' },
  adClick:          { title: 'Trigger: Meta Ad', sub: 'Customer came from a Click-to-WhatsApp ad' },
  category:         { title: 'Trigger: Message Category', sub: 'Message in any marketing category' },
  anyMessage:       { title: 'Trigger: Any Message', sub: 'Every incoming message' },
};
function triggerNode(kind, keyword = '', matchType = 'exact', extra = {}) {
  const t = TRIGGER_TEXT[kind]
    || { title: keyword ? `Trigger: ${keyword} keyword` : 'Trigger: Keyword', sub: keyword ? `When contact sends "${keyword}"` : 'When a contact sends a specific keyword' };
  return { id: uid(), type: 'trigger', x: 80, y: 120, ...t, triggerKind: kind, keyword, matchType, caseSensitive: false, onlyFirstEver: true, skipIfInFlow: true,
    ...(kind === 'category' ? { categoryIds: [], categoryNames: [] } : {}),
    ...(kind === 'returningContact' ? { runLimit: 'cooldown', cooldownHours: 24 } : {}), ...extra };
}

const STARTERS = [
  { key: 'newContact', label: 'New customer', desc: 'Their very first message to this WhatsApp number.' },
  { key: 'returningContact', label: 'Returning customer', desc: 'Someone who has messaged you before writes again.' },
  { key: 'adClick', label: 'Came from a Meta ad', desc: 'Click-to-WhatsApp ad, or the ad’s pre-filled text.' },
  { key: 'category', label: 'Message category', desc: 'Message matches a category (e.g. the same ad text). Manage categories in Marketing.' },
  { key: 'keyword', label: 'Keyword', desc: 'Message contains a word you choose, e.g. price.' },
  { key: 'anyMessage', label: 'Any message', desc: 'Fallback for messages nothing else answered.' },
];

function NewAutomationModal({ open, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [starter, setStarter] = useState('newContact');
  const [keyword, setKeyword] = useState('');

  if (!open) return null;

  const handleSubmit = async () => {
    const nm = name.trim();
    if (!nm) { alert('Give the automation a name'); return; }
    if (starter === 'keyword' && !keyword.trim()) { alert('Enter the keyword'); return; }
    setCreating(true);
    try {
      const t = triggerNode(starter, starter === 'keyword' ? keyword.trim() : '', starter === 'keyword' ? 'contains' : 'exact');
      // Saved as a draft with only its trigger; the builder opens next to add the steps.
      const data = await api.chatbots.create({ name: nm, description: description || null, status: 'draft', trigger_type: starter, config: { nodes: [t], edges: [] } });
      onCreate(data);
    } catch (err) {
      alert(err.message || 'Create failed');
    } finally {
      setCreating(false);
    }
  };

  const overlayStyle = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' };
  const modalStyle = { background: 'var(--c-cardBg)', borderRadius: 6, padding: '24px 28px', width: 560, maxWidth: '90vw', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.18)' };
  const inpStyle = { border: '1.5px solid #D5D5D0', borderRadius: 6, padding: '9px 14px', fontSize: 13, fontFamily: FONT, width: '100%', background: 'var(--c-cardBg)', color: 'var(--c-text)', outline: 'none' };
  const btnPriStyle = { padding: '10px 22px', background: B.accent, color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT };
  const btnGhostStyle = { padding: '10px 22px', background: 'var(--c-cardBg)', border: '1.5px solid #D5D5D0', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: FONT, color: '#444' };
  const label = { fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={modalStyle} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: B.t1, margin: 0, fontFamily: FONT }}>New Automation</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: B.t5 }}><X size={18} /></button>
        </div>
        <div style={{ marginBottom: 12 }}>
          <label style={label}>Name</label>
          <input style={inpStyle} placeholder="e.g. Ad leads – bags" value={name} onChange={e => setName(e.target.value)} autoFocus />
        </div>
        <label style={label}>When should it start?</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 14 }}>
          {STARTERS.map(st => (
            <label key={st.key} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 6, cursor: 'pointer', fontFamily: FONT,
              border: `1.5px solid ${starter === st.key ? B.accent : '#E5E5E0'}`, background: starter === st.key ? '#FEF2F2' : 'transparent' }}>
              <input type="radio" checked={starter === st.key} onChange={() => setStarter(st.key)} style={{ marginTop: 3 }} />
              <span><b style={{ fontSize: 13, color: B.t1 }}>{st.label}</b><br /><span style={{ fontSize: 11.5, color: B.t5 }}>{st.desc}</span></span>
            </label>
          ))}
        </div>
        {starter === 'keyword' && (
          <div style={{ marginBottom: 12 }}>
            <label style={label}>Keyword(s) — message contains (separate with commas)</label>
            <input style={inpStyle} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="price, rate, cost" />
          </div>
        )}
        <div>
          <label style={label}>Description (optional)</label>
          <textarea style={{ ...inpStyle, resize: 'vertical', lineHeight: 1.5 }} rows={2} placeholder="What does this automation do?" value={description} onChange={e => setDescription(e.target.value)} />
        </div>
        <div style={{ fontSize: 11.5, color: B.t5, marginTop: 10, fontFamily: FONT }}>
          It is saved as a draft. Next, build the steps: messages, buttons, conditions, delays, tags and “Talk to support”. Turn it on when it is ready.
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button onClick={onClose} style={btnGhostStyle}>Cancel</button>
          <button onClick={handleSubmit} disabled={creating} style={btnPriStyle}>
            {creating ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : 'Build the flow →'}
          </button>
        </div>
      </div>
    </div>
  );
}

const day = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const when = (d) => <b style={{ fontSize: 12.5, fontWeight: 600, color: B.t2 }}>{day(d)}, {new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</b>;
const alsoWords = (c) => (c.trigger_type === 'newContact' && (c.config?.nodes || []).find(n => n.type === 'trigger')?.alsoWords) || '';
const TRIGGER_LABEL = { adClick: 'Meta ad', newContact: 'New customer', returningContact: 'Returning customer', category: 'Message category', keyword: 'Keyword', anyMessage: 'Any message' };
const fmtN = (n) => Number(n || 0).toLocaleString('en-IN');
// Scroll boxes: fixed max height, own scrollbar, sticky header, sideways scroll on small screens.
const scrollBox = (maxH) => ({ maxHeight: maxH, overflow: 'auto', overscrollBehavior: 'contain', border: `1px solid ${B.innerBorder}`, borderRadius: 6, resize: 'vertical', minHeight: 80 });
const stickyTh = { position: 'sticky', top: 0, zIndex: 1, background: B.innerBg, boxShadow: `inset 0 -1px 0 ${B.innerBorder}` };
const fmtSec = (v) => (v == null ? '—' : v < 60 ? `${Number(v).toFixed(1)}s` : `${Math.floor(v / 60)}m ${Math.round(v % 60)}s`);
const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
const OUTCOME = {
  replied:  { label: 'Auto-replied', color: '#0F6E56', bg: '#E1F5EE' },
  no_match: { label: 'No match · not replied', color: '#666', bg: '#EEEDE8' },
  limit:    { label: 'Matched · limit (not sent)', color: '#E65100', bg: '#FFF3E0' },
  in_flow:  { label: 'Answer to a waiting flow', color: '#1565C0', bg: '#E3F2FD' },
  duplicate:{ label: 'Duplicate from Meta · ignored', color: '#888', bg: '#F5F5F0' },
  team_chat: { label: 'Your team\'s chat, automation silent', color: '#3F3F46', bg: '#F4F4F5' },
  paused_business: { label: 'Business paused', color: '#A32D2D', bg: '#FCEBEB' },
};

function ReplyTimeline({ r }) {
  if (r.outcome !== 'replied') return <span style={{ color: B.t7 }}>—</span>;
  if (r.run_status === 'error') return <span style={{ color: B.red }} title={r.run_error || ''}>Automation error</span>;
  const steps = [
    ['Processing', r.processed_at, true],
    ['Sent', r.sent_at, !!r.sent_at],
    ['Delivered', r.delivered_at, !!r.delivered_at || r.reply_status === 'read'],
    ['Read', r.read_at, !!r.read_at || r.reply_status === 'read'],
  ];
  if (r.reply_status === 'failed' || r.failed_at) {
    return <span style={{ color: B.red, fontWeight: 600 }} title={r.reply_error || ''}>✕ Failed{r.reply_error ? `: ${String(r.reply_error).slice(0, 60)}` : ''}</span>;
  }
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
      {steps.map(([lbl, at, done]) => (
        <span key={lbl} title={at ? new Date(at).toLocaleString() : ''} style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 6,
          background: done ? (lbl === 'Read' ? '#E1F5EE' : '#EAF2FF') : '#F5F5F0', color: done ? (lbl === 'Read' ? '#0F6E56' : '#1F4E99') : '#AAA' }}>
          {done ? '✓ ' : ''}{lbl}
        </span>
      ))}
    </span>
  );
}

const ago = (t) => {
  if (!t) return '';
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString();
};
const FEED_BADGE = {
  replied:  { label: 'Auto-replied', color: '#0F6E56', bg: '#E1F5EE' },
  no_match: { label: 'Not replied', color: '#B45309', bg: '#FEF3C7' },
};

function LiveActivity() {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(() => localStorage.getItem('rv.liveActivity.open') !== '0');
  const [tall, setTall] = useState(false);
  useEffect(() => { localStorage.setItem('rv.liveActivity.open', open ? '1' : '0'); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const load = () => api.chatbots.activity(filter, 50).then(d => { if (alive) setData(d); }).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [filter, open]);
  const c = data?.counts_24h || {};
  const tiles = [
    { key: 'all', label: 'Messages', n: c.total, color: B.t1 },
    { key: 'replied', label: 'Auto-replied', n: c.replied, color: '#0F6E56' },
    { key: 'no_match', label: 'Not replied', n: c.no_match, color: '#B45309' },
    { key: 'other', label: 'Other', n: c.other, color: B.t4 },
  ];
  const rows = data?.rows || [];
  return (
    <section aria-label="Live activity" style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 12, padding: open ? '14px 14px 8px' : '12px 14px', fontFamily: FONT,
      display: 'flex', flexDirection: 'column', height: open ? (tall ? '80vh' : 560) : 'auto', minHeight: 0, boxSizing: 'border-box' }}>
      <style>{`@keyframes rvPulse{0%{box-shadow:0 0 0 0 rgba(29,158,117,.5)}70%{box-shadow:0 0 0 6px rgba(29,158,117,0)}100%{box-shadow:0 0 0 0 rgba(29,158,117,0)}}
        .rv-feed-row:hover{background:#FAFAF7}.rv-feed-row .rv-open{opacity:0}.rv-feed-row:hover .rv-open,.rv-feed-row .rv-open:focus{opacity:1}`}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: B.t1 }}>Live activity</h2>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, fontWeight: 800, color: '#0F6E56', background: '#E1F5EE', padding: '2px 8px', borderRadius: 10, letterSpacing: '.04em' }}>
              <span style={{ width: 6, height: 6, borderRadius: 3, background: B.greenBright, animation: 'rvPulse 2s infinite' }} />LIVE
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: B.t6, marginTop: 2 }}>Last 24 hours · what the bot did</div>
        </div>
        <button onClick={() => setOpen(o => !o)} aria-expanded={open} style={{ height: 30, padding: '0 12px', borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, border: `1.5px solid ${B.cardBorder}`, background: 'transparent', color: B.t3 }}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>

      {open && (
        <>
          <div role="tablist" aria-label="Filter activity" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, margin: '12px 0 8px', flexShrink: 0 }}>
            {tiles.map(t => {
              const on = filter === t.key;
              return (
                <button key={t.key} role="tab" aria-selected={on} onClick={() => setFilter(t.key)} style={{
                  textAlign: 'left', padding: '7px 9px', borderRadius: 8, cursor: 'pointer', fontFamily: FONT, minWidth: 0,
                  border: `1.5px solid ${on ? B.accent : B.innerBorder}`, background: on ? B.accentBg : B.innerBg,
                }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: t.color, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{data ? fmtN(t.n) : '–'}</div>
                  <div style={{ fontSize: 10.5, fontWeight: 600, color: on ? B.accent : B.t5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.label}</div>
                </button>
              );
            })}
          </div>

          {!data ? <div style={{ fontSize: 12.5, color: B.t6, padding: '10px 2px' }}>Loading…</div>
            : rows.length === 0 ? (
              <div style={{ fontSize: 12.5, color: B.t6, padding: '18px 4px', textAlign: 'center' }}>
                {filter === 'all' ? 'No customer messages yet. When a customer writes to your WhatsApp number, it shows here with what the bot did.' : 'Nothing here for this filter.'}
              </div>
            ) : (
              <div data-scroll="activity" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', margin: '0 -14px', borderTop: `1px solid ${B.innerBorder}` }}>
                {rows.map(r => {
                  const o = FEED_BADGE[r.outcome] || OUTCOME[r.outcome] || { label: r.outcome, color: B.t4, bg: '#F5F5F0' };
                  const name = r.contact_name || `+${r.contact_number}`;
                  const chatLink = r.wa_number ? `#/chats/${r.wa_number}/${r.contact_number}` : null;
                  return (
                    <div key={r.message_id} className="rv-feed-row" style={{ display: 'flex', gap: 10, padding: '10px 14px', borderBottom: `1px solid ${B.rowSep}`, alignItems: 'flex-start' }}>
                      <span aria-hidden style={{ width: 28, height: 28, borderRadius: 14, flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800,
                        background: '#EEF2FF', color: '#3730A3' }}>{(r.contact_name || '#').trim().charAt(0).toUpperCase()}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                          <b style={{ fontSize: 13, color: B.t1 }}>{name}</b>
                          
                          <span style={{ fontSize: 11.5, color: B.t7 }} title={new Date(r.received_at).toLocaleString()}>· {ago(r.received_at)}</span>
                        </div>
                        <div style={{ marginTop: 5, width: 'fit-content', maxWidth: '100%', background: '#F4F4F0', borderRadius: '4px 12px 12px 12px', padding: '7px 11px',
                          fontSize: 12.5, color: B.t2, lineHeight: 1.4, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', wordBreak: 'break-word' }}>
                          {r.message_body || <i style={{ color: B.t7 }}>({r.message_type || 'media'})</i>}
                        </div>
                        {r.outcome === 'replied' && (
                          <div style={{ marginTop: 7, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                            <span style={{ color: B.t5 }}>↳ <b style={{ color: B.t3 }}>{r.automation_name || 'Automation'}</b>{r.reply_body ? `: ${String(r.reply_body).slice(0, 80)}` : ''}</span>
                            <ReplyTimeline r={r} />
                            {r.reply_sec != null && <span style={{ fontSize: 11, color: B.t7 }} title="Time from customer message to reply sent">replied in {fmtSec(r.reply_sec)}</span>}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 10, background: o.bg, color: o.color, whiteSpace: 'nowrap' }}>{o.label}</span>
                        {chatLink && <a className="rv-open" href={chatLink} style={{ fontSize: 11.5, fontWeight: 700, color: B.accent, textDecoration: 'none', transition: 'opacity .15s' }}>Open chat →</a>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          {rows.length > 5 && (
            <div style={{ textAlign: 'center', paddingTop: 6, flexShrink: 0 }}>
              <button onClick={() => setTall(t => !t)} style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, color: B.t5, fontFamily: FONT }}>
                {tall ? 'Shorter ▲' : 'Taller ▼'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');

function StatBox({ label, value, sub, color }) {
  return (
    <div style={{ background: B.innerBg, border: `1px solid ${B.innerBorder}`, borderRadius: 6, padding: '10px 12px', minWidth: 96, flex: '1 1 96px' }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: B.t5, textTransform: 'uppercase', letterSpacing: '.05em', fontFamily: FONT }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: color || B.t1, fontFamily: FONT, marginTop: 2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: B.t6, fontFamily: FONT }}>{sub}</div>}
    </div>
  );
}

function StatsModal({ chatbot, onClose }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!chatbot) return;
    setData(null); setErr('');
    api.chatbots.stats(chatbot.id, days).then(setData).catch(e => setErr(e.message || 'Failed to load'));
  }, [chatbot, days]);
  if (!chatbot) return null;
  const t = data?.totals || {};
  const maxRuns = Math.max(1, ...((data?.daily || []).map(d => d.runs)));
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div style={{ background: 'var(--c-cardBg)', borderRadius: 6, padding: '22px 26px', width: 720, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.18)', fontFamily: FONT }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10 }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700, color: B.t1, margin: 0 }}>{chatbot.name}</h2>
            <div style={{ fontSize: 12, color: B.t5 }}>Tracking · {TRIGGER_LABEL[chatbot.trigger_type] || chatbot.trigger_type}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select value={days} onChange={e => setDays(Number(e.target.value))} style={{ border: '1.5px solid #D5D5D0', borderRadius: 6, padding: '6px 8px', fontSize: 12, fontFamily: FONT }}>
              <option value={1}>Today</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
            </select>
            <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: B.t5 }}><X size={18} /></button>
          </div>
        </div>
        {err && <div style={{ color: B.red, fontSize: 13 }}>{err}</div>}
        {!data && !err && <div style={{ padding: 30, textAlign: 'center' }}><Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} /></div>}
        {data && (<>
          <div style={{ fontSize: 11, fontWeight: 700, color: B.t4, textTransform: 'uppercase', margin: '4px 0 6px' }}>Incoming → automation</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <StatBox label="Triggered" value={fmtN(t.runs)} sub="messages that started it" />
            <StatBox label="Customers" value={fmtN(t.contacts)} sub="unique numbers" />
            <StatBox label="From Meta ads" value={fmtN(t.from_ads)} color="#1877F2" />
            <StatBox label="Completed" value={fmtN(t.success)} color={B.green} />
            <StatBox label="Waiting reply" value={fmtN(t.paused)} color={B.orange} />
            <StatBox label="Errors" value={fmtN(t.errors)} color={t.errors ? B.red : undefined} />
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, color: B.t4, textTransform: 'uppercase', margin: '4px 0 6px' }}>Replies sent → status</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <StatBox label="Sent" value={fmtN(t.sent)} />
            <StatBox label="Delivered" value={fmtN(t.delivered)} sub={pct(t.delivered, t.sent)} />
            <StatBox label="Read" value={fmtN(t.read)} sub={pct(t.read, t.delivered)} color={B.green} />
            <StatBox label="Failed" value={fmtN(t.failed)} color={t.failed ? B.red : undefined} />
            <StatBox label="Button taps" value={fmtN(t.button_taps)} sub={pct(t.button_taps, t.delivered)} color={B.accent} />
            <StatBox label="Avg reply time" value={fmtSec(t.avg_reply_sec)} sub={t.max_reply_sec != null ? `slowest ${fmtSec(t.max_reply_sec)}` : 'message → reply sent'} />
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, color: B.t4, textTransform: 'uppercase', margin: '4px 0 6px' }}>Per day</div>
          {data.daily.length === 0 ? <div style={{ fontSize: 12, color: B.t6, marginBottom: 12 }}>No runs in this period yet.</div> : (
            <div data-scroll="daily" style={{ ...scrollBox(240), padding: 10, marginBottom: 12 }}>
              {data.daily.map(d => (
                <div key={d.day} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '2px 0' }}>
                  <span style={{ width: 82, color: B.t4 }}>{d.day}</span>
                  <div style={{ flex: 1, background: B.rowSep, height: 10, borderRadius: 2 }}>
                    <div style={{ width: `${(d.runs / maxRuns) * 100}%`, background: B.accent, height: 10, borderRadius: 2 }} />
                  </div>
                  <span style={{ width: 150, textAlign: 'right', color: B.t3 }}>{d.runs} runs · {d.contacts} people{d.errors ? ` · ${d.errors} err` : ''}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11, fontWeight: 700, color: B.t4, textTransform: 'uppercase', margin: '4px 0 6px' }}>Messages that triggered it</div>
          {data.top_messages.length === 0 ? <div style={{ fontSize: 12, color: B.t6 }}>—</div> : <div data-scroll="top" style={{ ...scrollBox(200), padding: '0 8px' }}>{data.top_messages.map((m, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: `1px solid ${B.rowSep}` }}>
              <span style={{ color: B.t2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '80%' }}>{m.text}</span><b>{m.n}</b>
            </div>
          ))}</div>}
        </>)}
      </div>
    </div>
  );
}

const openAutomation = (id) => { window.location.hash = `#/chatbot-builder/${id}`; };

function AdStatsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [busyAd, setBusyAd] = useState(null);
  const [tagOpts, setTagOpts] = useState([]); // [{ id, name, group }]
  const [catMsg, setCatMsg] = useState('');
  const loadAds = () => api.chatbots.adStats(days).then(setData).catch(() => setData({ totals: { messages: 0, contacts: 0 }, ads: [] }));
  useEffect(() => { loadAds(); }, [days]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    Promise.all([api.tags.list().catch(() => []), api.categories.list().catch(() => [])]).then(([tgs, cats]) => {
      const catName = Object.fromEntries((cats || []).map(c => [c.id, c.name]));
      setTagOpts((tgs || []).map(t => ({ id: t.id, name: t.name, group: catName[t.category_id] || 'Other' })));
    });
  }, []);
  const setCategory = async (a, tagId) => {
    setBusyAd(a.ad_id); setCatMsg('');
    try {
      const r = await api.chatbots.setAdCategory(a.ad_id, tagId);
      setCatMsg(tagId ? `Saved. ${r.tagged} customer(s) from this ad got "${r.category?.name}". New ones get it automatically.` : 'Category removed from this ad.');
      loadAds();
    } catch (e) { setCatMsg(e.message || 'Could not save'); }
    finally { setBusyAd(null); }
  };
  const groups = [...new Set(tagOpts.map(t => t.group))];
  // One click: a draft automation that answers only customers from this ad.
  const createForAd = async (a) => {
    setBusyAd(a.ad_id);
    try {
      const t = triggerNode('adClick', '', 'exact', {
        title: `Trigger: Meta ad ${a.ad_id}`, sub: a.headline ? `From the ad "${a.headline}"` : `From ad ${a.ad_id}`,
        adIds: String(a.ad_id), requireAdReferral: true,
      });
      const name = `Ad: ${a.headline || 'Ad'} (${String(a.ad_id).slice(-6)})`;
      const created = await api.chatbots.create({ name, description: `Replies to customers who came from Meta ad ${a.ad_id}.`, status: 'draft', trigger_type: 'adClick', config: { nodes: [t], edges: [] } });
      openAutomation(created.id);
    } catch (e) {
      alert(e.message || 'Could not create the automation');
    } finally { setBusyAd(null); }
  };
  if (!data) return null;
  return (
    <section aria-label="Meta ad leads" style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 12, padding: '14px 16px', fontFamily: FONT, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 28, height: 28, borderRadius: 8, background: '#E7F0FF', display: 'grid', placeItems: 'center' }}><Megaphone size={15} color="#1877F2" /></span>
          <div><h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: B.t1 }}>Meta ad leads</h2>
            <div style={{ fontSize: 11.5, color: B.t6 }}>Customers from Click-to-WhatsApp ads</div></div>
        </div>
        <select value={days} onChange={e => setDays(Number(e.target.value))} style={{ border: '1.5px solid #D5D5D0', borderRadius: 6, padding: '4px 8px', fontSize: 12, fontFamily: FONT }}>
          <option value={1}>Today</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8, margin: '12px 0 10px' }}>
        {[['Customers', data.totals.contacts, '#1877F2'], ['Messages', data.totals.messages, B.t1], ['Ads', data.ads.length, B.t4]].map(([l, v, col]) => (
          <div key={l} style={{ flex: 1, background: B.innerBg, border: `1px solid ${B.innerBorder}`, borderRadius: 8, padding: '8px 10px' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: col, fontVariantNumeric: 'tabular-nums' }}>{fmtN(v)}</div>
            <div style={{ fontSize: 11, color: B.t5, fontWeight: 600 }}>{l}</div>
          </div>
        ))}
      </div>
      {catMsg && <div role="status" style={{ fontSize: 12, color: '#0F6E56', background: '#E1F5EE', borderRadius: 6, padding: '6px 10px', marginBottom: 8 }}>{catMsg}</div>}
      {data.ads.length === 0 ? <div style={{ fontSize: 12, color: B.t6, padding: '6px 2px' }}>No ad leads in this period.</div> : (
        <div data-scroll="ads" style={{ ...scrollBox('none'), resize: 'none', flex: 1, minHeight: 0 }}>
        <table style={{ width: '100%', minWidth: 900, borderCollapse: 'collapse', fontSize: 12 }}>
          <thead><tr style={{ color: B.t5, textAlign: 'left' }}>{['Ad', 'Ad ID', 'Customers', 'Messages', 'Last', 'Category', 'Automation'].map(h => <th key={h} style={{ ...stickyTh, padding: '5px 6px', whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
          <tbody>{data.ads.map(a => (
            <tr key={a.ad_id} style={{ borderTop: `1px solid ${B.rowSep}` }}>
              <td style={{ padding: '5px 6px', color: B.t2 }}>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.headline || 'Ad'}</a> : (a.headline || 'Ad')}</td>
              <td style={{ padding: '5px 6px', fontFamily: 'monospace', color: B.t4 }}>{a.ad_id}</td>
              <td style={{ padding: '5px 6px', fontWeight: 700 }}>{fmtN(a.contacts)}</td>
              <td style={{ padding: '5px 6px' }}>{fmtN(a.messages)}</td>
              <td style={{ padding: '5px 6px', color: B.t6 }}>{new Date(a.last_at).toLocaleString()}</td>
              <td style={{ padding: '5px 6px' }}>
                {a.ad_id === '—' ? <span style={{ color: B.t7 }}>—</span> : (
                  <select aria-label={`Category for ad ${a.ad_id}`} value={a.category?.id || ''} disabled={busyAd === a.ad_id}
                    onChange={e => setCategory(a, e.target.value)}
                    style={{ border: `1.5px solid ${a.category ? B.accent : '#D5D5D0'}`, borderRadius: 6, padding: '3px 6px', fontSize: 12, fontFamily: FONT, maxWidth: 170,
                      background: a.category ? B.accentBg : 'var(--c-cardBg)', color: B.t2, fontWeight: a.category ? 700 : 500 }}>
                    <option value="">No category</option>
                    {groups.map(g => (
                      <optgroup key={g} label={g}>
                        {tagOpts.filter(t => t.group === g).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                )}
              </td>
              <td style={{ padding: '5px 6px' }}>
                {a.ad_id === '—' ? <span style={{ color: B.t7 }}>—</span>
                  : (a.automations || []).length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {a.automations.map(b => {
                        const st = STATUS_STYLES[b.status] || STATUS_STYLES.draft;
                        return (
                          <button key={b.id} onClick={() => openAutomation(b.id)} title="Open this automation" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: FONT, fontSize: 12, fontWeight: 700, color: B.t2, textAlign: 'left' }}>
                            <span style={{ width: 7, height: 7, borderRadius: 4, background: st.dot, flexShrink: 0 }} />{b.name}
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: st.color }}>{st.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <button onClick={() => createForAd(a)} disabled={busyAd === a.ad_id} style={{ height: 26, padding: '0 9px', borderRadius: 6, border: `1.5px solid ${B.accent}`, background: B.accentBg, color: B.accent, cursor: 'pointer', fontSize: 11.5, fontWeight: 700, fontFamily: FONT, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Plus size={12} /> {busyAd === a.ad_id ? 'Creating…' : 'Create automation'}
                    </button>
                  )}
              </td>
            </tr>))}</tbody>
        </table>
        </div>
      )}
    </section>
  );
}

// Right-column summary: how many automations are on, drafts, and what starts them.
function AutomationOverview({ chatbots = [], onAdd }) {
  const by = (st) => chatbots.filter(c => (c.status || 'draft') === st).length;
  const triggers = {};
  chatbots.forEach(c => { const k = c.trigger_type || 'keyword'; triggers[k] = (triggers[k] || 0) + 1; });
  const top = Object.entries(triggers).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return (
    <section aria-label="Automations overview" style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 12, padding: '14px 16px', fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 28, height: 28, borderRadius: 8, background: B.accentBg, display: 'grid', placeItems: 'center' }}><Bot size={15} color={B.accent} /></span>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: B.t1, flex: 1 }}>Your automations</h2>
        <button onClick={onAdd} style={{ height: 28, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${B.cardBorder}`, background: 'transparent', cursor: 'pointer', fontSize: 12, fontWeight: 700, color: B.t3, fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 4 }}><Plus size={13} /> New</button>
      </div>
      <div style={{ display: 'flex', gap: 8, margin: '12px 0 8px' }}>
        {[['On', by('active'), B.green], ['Drafts', by('draft'), B.orange], ['Off', by('inactive'), B.t6]].map(([l, v, col]) => (
          <div key={l} style={{ flex: 1, background: B.innerBg, border: `1px solid ${B.innerBorder}`, borderRadius: 8, padding: '8px 10px' }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: col, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
            <div style={{ fontSize: 11, color: B.t5, fontWeight: 600 }}>{l}</div>
          </div>
        ))}
      </div>
      {top.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {top.map(([k, n]) => <span key={k} style={{ fontSize: 11.5, fontWeight: 600, color: B.t3, background: B.innerBg, border: `1px solid ${B.innerBorder}`, borderRadius: 12, padding: '3px 9px' }}>{TRIGGER_LABEL[k] || k} · {n}</span>)}
        </div>
      )}
    </section>
  );
}

function ChatbotList({ onLibrary, chatbots, loading, onAdd, onEdit, onDelete, onDuplicate, onBulkDelete, onImport }) {
  const [deleteModal, setDeleteModal] = useState({ open: false, chatbot: null });
  const [stats, setStats] = useState({});
  const [statsFor, setStatsFor] = useState(null);
  useEffect(() => {
    const load = () => api.chatbots.statsAll(7).then(d => setStats(d.stats || {})).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [chatbots.length]);
  const [search, setSearch] = useState('');
  const importRef = useRef(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return chatbots;
    const q = search.toLowerCase();
    return chatbots.filter(c =>
      c.name.toLowerCase().includes(q) ||
      (c.description || '').toLowerCase().includes(q) ||
      c.status.toLowerCase().includes(q)
    );
  }, [chatbots, search]);

  const sel = useTableSelection(filtered);

  return (
    <div style={{ padding: 24, fontFamily: FONT }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: B.t1, margin: 0, letterSpacing: '-.02em' }}>Automations</h1>
          <p style={{ fontSize: 12, color: B.t5, margin: '4px 0 0' }}>Build and manage automated conversation flows.</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {onImport && (
            <>
              <input ref={importRef} type="file" accept="application/json,.json"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImport(f); }}
                style={{ display: 'none' }} />
              <button
                onClick={() => importRef.current?.click()}
                title="Import an automation from a .json export file"
                style={{ padding: '10px 16px', background: 'var(--c-cardBg)', color: B.t2, border: '1.5px solid #D5D5D0', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Upload size={16} /> Import
              </button>
            </>
          )}
          <button onClick={onLibrary} style={{ padding: '10px 16px', background: 'var(--c-cardBg)', color: B.t2, border: '1.5px solid #D5D5D0', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>Ready-made flows</button>
          <button
            onClick={onAdd}
            style={{ padding: '10px 18px', background: C.primary, color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 6, transition: 'background .15s' }}
            onMouseEnter={e => e.currentTarget.style.background = C.primaryHover}
            onMouseLeave={e => e.currentTarget.style.background = C.primary}
          >
            <Plus size={16} /> New Automation
          </button>
        </div>
      </div>

      <QuietSetting />

      {/* Top: tall live feed on the left, ads + overview on the right; the automation list sits below. */}
      <style>{`.rv-auto-top{display:grid;grid-template-columns:minmax(340px,420px) 1fr;gap:16px;margin-bottom:16px;align-items:stretch}
        @media (max-width: 980px){.rv-auto-top{grid-template-columns:1fr}}`}</style>
      <div className="rv-auto-top">
        <LiveActivity />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, minHeight: 0 }}>
          <AutomationOverview chatbots={chatbots} onAdd={onAdd} />
          <AdStatsPanel />
        </div>
      </div>

      {/* Search + bulk-delete */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '0 1 360px', minWidth: 220 }}>
          <Search size={16} color={B.t6} />
          <input
            style={{ flex: 1, border: '1.5px solid #D5D5D0', borderRadius: 6, padding: '8px 12px', fontSize: 13, fontFamily: FONT, background: 'var(--c-cardBg)', color: 'var(--c-text)', outline: 'none' }}
            placeholder="Search automations..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <BulkDeleteButton sel={sel} label="automation" onConfirm={(ids) => onBulkDelete(ids)} />
      </div>

      {/* Content */}
      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 60, gap: 8 }}>
          <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} /> <span style={{ fontSize: 13, color: B.t5, fontFamily: FONT }}>Loading...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 6 }}>
          <Bot size={40} color="#ccc" style={{ marginBottom: 12 }} />
          <div style={{ fontSize: 15, fontWeight: 600, color: B.t3, marginBottom: 4, fontFamily: FONT }}>No automations yet</div>
          <div style={{ fontSize: 12, color: B.t6, marginBottom: 16, fontFamily: FONT }}>Create your first automation.</div>
          <button
            onClick={onAdd}
            style={{ padding: '10px 18px', background: C.primary, color: '#fff', border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Plus size={16} /> New Automation
          </button>
        </div>
      ) : (
        <div data-scroll="automations" style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 6, maxHeight: '65vh', minHeight: 120, overflow: 'auto', overscrollBehavior: 'contain', resize: 'vertical' }}>
          <table style={{ width: '100%', minWidth: 1000, borderCollapse: 'collapse', fontFamily: FONT }}>
            <thead>
              <tr style={{ background: B.innerBg, borderBottom: `1px solid ${B.cardBorder}` }}>
                <th style={{ ...stickyTh, padding: '10px 14px', width: 36 }}><SelectAllCheckbox sel={sel} /></th>
                {['Name', 'Description', 'Status', 'Trigger', 'Last 7 days', 'Updated', 'Actions'].map(h => (
                  <th key={h} style={{ ...stickyTh, padding: '10px 14px', fontSize: 11, fontWeight: 700, color: B.t4, textAlign: 'left', textTransform: 'uppercase', letterSpacing: '.06em', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(c => (
                <tr key={c.id} style={{ borderBottom: `1px solid ${B.rowSep}`, background: sel.isSelected(c.id) ? '#FDF6F6' : 'transparent' }}>
                  <td style={{ padding: '12px 14px', width: 36 }}><RowCheckbox sel={sel} id={c.id} label={c.name} /></td>
                  <td style={{ padding: '12px 14px', fontSize: 13, fontWeight: 600, color: B.t2, fontFamily: FONT }}>{c.name}</td>
                  <td style={{ padding: '12px 14px', fontSize: 12, color: B.t4, fontFamily: FONT, maxWidth: 300 }}>
                    <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.description || '—'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 14px' }}><StatusBadge status={c.status} /></td>
                  <td style={{ padding: '12px 14px', fontSize: 12, color: B.t4, fontFamily: FONT }}>{TRIGGER_LABEL[c.trigger_type] || c.trigger_type}{alsoWords(c) && <span title={`Also starts for anyone who sends: ${alsoWords(c)}`} style={{ display: 'block', whiteSpace: 'nowrap' }}>or "{alsoWords(c).split(',')[0].trim()}"</span>}</td>
                  <td style={{ padding: '12px 14px', fontSize: 11.5, color: B.t3, fontFamily: FONT, whiteSpace: 'nowrap' }}>
                    {(() => { const st = stats[c.id]; if (!st) return <span style={{ color: B.t7 }}>No runs</span>;
                      return (<span title={`${st.runs} runs · ${st.contacts} customers · sent ${st.sent} · delivered ${st.delivered} · read ${st.read} · failed ${st.failed} · button taps ${st.button_taps}`}>
                        <b>{fmtN(st.runs)}</b> runs · {fmtN(st.contacts)} ppl<br />
                        <span style={{ color: B.t6 }}>✓{fmtN(st.delivered)} 👁{fmtN(st.read)} 👆{fmtN(st.button_taps)}{st.failed ? <span style={{ color: B.red }}> ✕{fmtN(st.failed)}</span> : null}</span>
                      </span>); })()}
                  </td>
                  <td style={{ padding: '12px 14px', fontSize: 11, color: B.t6, fontFamily: FONT, whiteSpace: 'nowrap' }}>{when(c.updated_at)}<span style={{ display: 'block', marginTop: 2 }}>Created {day(c.created_at)}</span></td>
                  <td style={{ padding: '12px 14px' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => setStatsFor(c)} title="Tracking & stats" style={{ width: 28, height: 28, borderRadius: 6, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.t4 }}>
                        <BarChart3 size={13} />
                      </button>
                      <button onClick={() => onEdit(c)} title="Edit" style={{ width: 28, height: 28, borderRadius: 6, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.t4 }}>
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => onDuplicate(c)} title="Duplicate (creates a disabled copy)" style={{ width: 28, height: 28, borderRadius: 6, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.t4 }}>
                        <Copy size={13} />
                      </button>
                      <button onClick={() => setDeleteModal({ open: true, chatbot: c })} title="Delete" style={{ width: 28, height: 28, borderRadius: 6, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.red }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <StatsModal chatbot={statsFor} onClose={() => setStatsFor(null)} />

      <DeleteConfirmModal
        open={deleteModal.open}
        title="Delete Automation"
        message={`Are you sure you want to delete "${deleteModal.chatbot?.name}"? This cannot be undone.`}
        onConfirm={() => { onDelete(deleteModal.chatbot?.id); setDeleteModal({ open: false, chatbot: null }); }}
        onCancel={() => setDeleteModal({ open: false, chatbot: null })}
      />

    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function ChatbotBuilderPage({ subParts = [], navigate }) {
  const [chatbots, setChatbots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingChatbot, setEditingChatbot] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [builderTab, setBuilderTab] = useState('editor'); // 'editor' | 'executions'

  const routeId = subParts[0] || null;
  // Deep-link to a specific execution: #/chatbot-builder/<id>/executions/<execId>
  const routeTab = subParts[1] === 'executions' ? 'executions' : null;
  const routeExecutionId = routeTab === 'executions' ? (subParts[2] || null) : null;
  const view = routeId ? 'builder' : 'list';

  const loadChatbots = async () => {
    setLoading(true);
    try {
      const data = await api.chatbots.list();
      setChatbots(data);
    } catch (err) {
      console.error('Failed to load automations:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChatbots();
  }, []);

  // Honour deep-link to executions tab from elsewhere in the app
  // (e.g. AI Models activity log → click an entry).
  useEffect(() => {
    if (routeTab === 'executions') setBuilderTab('executions');
  }, [routeTab, routeId]);

  // The automation shown in the builder comes from the URL id. It is looked up in this
  // order: the one just opened/created, the loaded list, or a direct fetch. Nothing here
  // ever clears it while the URL still points at it, so the builder can't get stuck on
  // "Loading automation…" (the old effect briefly reset it while the URL was changing).
  const [fetchedChatbot, setFetchedChatbot] = useState(null);
  const sameId = (c) => c && routeId && String(c.id) === String(routeId);
  const current = !routeId ? null
    : (sameId(editingChatbot) ? editingChatbot
      : chatbots.find(sameId) || (sameId(fetchedChatbot) ? fetchedChatbot : null));
  const [loadFailed, setLoadFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!routeId || current) return undefined;
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, !!current]);
  useEffect(() => {
    setLoadFailed(false);
    if (!routeId || current) return undefined;
    let cancelled = false;
    api.chatbots.get(routeId)
      .then(data => { if (!cancelled && data) setFetchedChatbot(data); })
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, !!current]);

  const handleAdd = () => {
    setShowModal(true);
  };

  const handleModalCreate = (newAutomation) => {
    setShowModal(false);
    setChatbots(prev => [newAutomation, ...prev]);
    setEditingChatbot(newAutomation);
    navigate && navigate('chatbot-builder', newAutomation.id);
  };

  const handleEdit = (chatbot) => {
    setEditingChatbot(chatbot);
    setBuilderTab('editor');
    navigate && navigate('chatbot-builder', chatbot.id);
  };

  const handleDelete = async (id) => {
    try {
      await api.chatbots.delete(id);
      setChatbots(prev => prev.filter(c => c.id !== id));
    } catch (err) {
      alert(err.message || 'Delete failed');
    }
  };

  const handleDuplicate = async (chatbot) => {
    try {
      const copy = await api.chatbots.duplicate(chatbot.id);
      setChatbots(prev => [copy, ...prev]); // appears at top (newest), disabled by default
    } catch (err) {
      alert(err.message || 'Duplicate failed');
    }
  };

  // Import an automation from a .json export file. Lands disabled; opens it in
  // the builder so the user can review references and enable it.
  const handleImport = async (file) => {
    try {
      const payload = JSON.parse(await file.text());
      const created = await api.chatbots.import(payload);
      setChatbots(prev => [created, ...prev]);
      if (navigate) navigate('chatbot-builder', created.id);
    } catch (err) {
      alert(err instanceof SyntaxError ? 'That file is not valid JSON.' : (err.message || 'Import failed'));
    }
  };

  const handleBulkDelete = async (ids) => {
    await runBulkDelete(ids, (id) => api.chatbots.delete(id), {
      label: 'automation',
      onSuccess: (deletedIds) => {
        const set = new Set(deletedIds);
        setChatbots(prev => prev.filter(c => !set.has(c.id)));
      },
    });
  };

  const handleBack = () => {
    setEditingChatbot(null);
    setBuilderTab('editor');
    if (navigate) navigate('chatbot-builder');
    loadChatbots();
  };

  const handleSaveBuilder = async ({ config }) => {
    if (!current?.id) return;
    await api.chatbots.update(current.id, { config });
  };

  const handleToggleStatus = async (nextStatus) => {
    if (!current?.id) return;
    try {
      const updated = await api.chatbots.update(current.id, { status: nextStatus });
      setEditingChatbot({ ...current, status: updated?.status || nextStatus });
      setChatbots(list => list.map(c => c.id === current.id ? { ...c, status: updated?.status || nextStatus } : c));
    } catch (err) {
      alert(err.message || 'Failed to update status');
    }
  };

  if (view === 'builder') {
    if (!current) {
      return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center', justifyContent: 'center', color: C.textMuted, fontSize: 13, fontFamily: FONT }}>
          {loadFailed ? (<>
            <span>This automation could not be opened. It may have been deleted.</span>
            <button onClick={handleBack} style={{ padding: '8px 14px', borderRadius: 6, border: `1.5px solid ${B.cardBorder}`, background: 'var(--c-cardBg)', cursor: 'pointer', fontWeight: 700, fontFamily: FONT, color: B.t2 }}>Back to automations</button>
          </>) : slow ? (<>
            <span>Still loading… this is taking longer than usual.</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => window.location.reload()} style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: C.primary, color: '#fff', cursor: 'pointer', fontWeight: 700, fontFamily: FONT }}>Reload</button>
              <button onClick={handleBack} style={{ padding: '8px 14px', borderRadius: 6, border: `1.5px solid ${B.cardBorder}`, background: 'var(--c-cardBg)', cursor: 'pointer', fontWeight: 700, fontFamily: FONT, color: B.t2 }}>Back to automations</button>
            </div>
          </>) : 'Loading automation…'}
        </div>
      );
    }
    return (
      <AutomationBuilderView
        key={current.id}
        automation={current}
        onBack={handleBack}
        onSave={handleSaveBuilder}
        onToggleStatus={handleToggleStatus}
        activeTab={builderTab}
        onTabChange={setBuilderTab}
        initialExecutionId={routeExecutionId}
        onNavigate={navigate}
      />
    );
  }

  return (
    <>
      <ChatbotList
        onLibrary={() => setShowLibrary(true)}
        chatbots={chatbots}
        loading={loading}
        onAdd={handleAdd}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onDuplicate={handleDuplicate}
        onBulkDelete={handleBulkDelete}
        onImport={handleImport}
      />
      {showLibrary && <AutomationLibraryModal onClose={() => setShowLibrary(false)} onCreate={(a) => { setShowLibrary(false); handleModalCreate(a); }} />}
      <NewAutomationModal
        open={showModal}
        onClose={() => setShowModal(false)}
        onCreate={handleModalCreate}
      />
    </>
  );
}
