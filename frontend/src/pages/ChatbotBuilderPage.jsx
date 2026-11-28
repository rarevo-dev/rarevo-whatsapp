import { useState, useEffect, useMemo, useRef } from 'react';
import { Plus, Pencil, Trash2, Loader2, Search, Bot, X, Copy, Upload, BarChart3, Megaphone } from 'lucide-react';
import DeleteConfirmModal from '../components/DeleteConfirmModal.jsx';
import AutomationBuilderView from '../components/AutomationBuilderView.jsx';
import { useTableSelection, SelectAllCheckbox, RowCheckbox, BulkDeleteButton, runBulkDelete } from '../components/TableSelection.jsx';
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
    <span style={{ padding: '4px 10px', borderRadius: 3, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color, display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: FONT, whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: 3, background: st.dot, display: 'inline-block' }} />
      {st.label}
    </span>
  );
}

// Ready-made starters so a new automation isn't an empty canvas.
const uid = () => 'n' + Math.random().toString(36).slice(2, 9);
function triggerNode(kind, keyword = '', matchType = 'exact', extra = {}) {
  const t = kind === 'adClick' ? { title: 'Trigger: Meta Ad', sub: keyword ? `From a Click-to-WhatsApp ad or text "${keyword}"` : 'Customer came from a Click-to-WhatsApp ad' }
    : kind === 'newContact' ? { title: 'Trigger: New Contact', sub: 'First-time message from a new contact' }
    : kind === 'anyMessage' ? { title: 'Trigger: Any Message', sub: 'Every incoming message' }
    : { title: keyword ? `Trigger: ${keyword} keyword` : 'Trigger: Keyword', sub: keyword ? `When contact sends "${keyword}"` : 'When a contact sends a specific keyword' };
  return { id: uid(), type: 'trigger', x: 80, y: 120, ...t, triggerKind: kind, keyword, matchType, caseSensitive: false, onlyFirstEver: true, skipIfInFlow: true, ...extra };
}
function textNode(body, y = 120) {
  return { id: uid(), type: 'message', x: 400, y, title: 'Message', sub: 'Text reply', templateId: '', bindings: {},
    messageMode: 'direct', directType: 'text', directData: { body } };
}
function buttonsNode(body, buttons) {
  return { id: uid(), type: 'message', x: 400, y: 120, title: 'Welcome menu', sub: 'Message with buttons', templateId: '', bindings: {},
    messageMode: 'direct', directType: 'quick_reply', directData: { body, buttons: buttons.map((t, i) => ({ id: `btn_${i}`, title: t })) } };
}
const flow = (a, b) => ({ nodes: [a, b].filter(Boolean), edges: b ? [{ from: a.id, to: b.id, fromHandle: 'default' }] : [] });

const STARTERS = [
  { key: 'ad', label: 'Meta ad leads (Click-to-WhatsApp)', desc: 'Customer taps your Facebook/Instagram ad and sends the prefilled text → instant reply with buttons. Also creates one reply per button.' },
  { key: 'welcome', label: 'Welcome new customers', desc: 'Sends a welcome with buttons to every new customer (any first message, incl. ads). Also creates one reply per button.' },
  { key: 'keyword', label: 'Keyword reply', desc: 'Customer message contains a word (e.g. price, rate) → one automatic reply. Messages that match nothing get no reply.' },
  { key: 'blank', label: 'Blank', desc: 'Start with only a keyword trigger and build it yourself.' },
];

function NewAutomationModal({ open, onClose, onCreate }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [starter, setStarter] = useState('ad');
  const [welcomeText, setWelcomeText] = useState('👋 Welcome to Rarevo! What are you looking for? Tap an option below.');
  const [buttons, setButtons] = useState(['Bags', 'Marketing', 'Website']);
  const [replies, setReplies] = useState({
    Bags: '👜 We make laptop, travel and custom printed bags. Share the type and quantity you need and we will send prices.',
    Marketing: '📈 We offer Google Ads, Meta Ads, SEO, social media and lead generation. Share your business type and budget and our team will call you.',
    Website: '🌐 We build business websites, e-commerce stores and booking platforms: https://rarevoindia.com',
  });
  const [keyword, setKeyword] = useState('PRICE');
  const [replyText, setReplyText] = useState('Thanks for your message! Our team will get back to you shortly.');
  const [activate, setActivate] = useState(true);
  const [adText, setAdText] = useState('Hi! I want to know more');

  if (!open) return null;

  const handleSubmit = async () => {
    const nm = name.trim() || (starter === 'ad' ? 'Meta ad leads' : starter === 'welcome' ? 'Welcome new customers' : starter === 'keyword' ? `Reply: ${keyword}` : '');
    if (!nm) { alert('Name is required'); return; }
    if (starter === 'keyword' && !keyword.trim()) { alert('Enter the keyword'); return; }
    const btns = buttons.map(b => b.trim()).filter(Boolean).slice(0, 3);
    const withButtons = starter === 'welcome' || starter === 'ad';
    if (withButtons && (!welcomeText.trim() || btns.length === 0)) { alert('Enter the welcome text and at least one button'); return; }
    const limits = { runLimit: 'always' }; // reply every time it matches (no limit)
    setCreating(true);
    const status = activate && starter !== 'blank' ? 'active' : 'draft';
    try {
      let config;
      if (starter === 'ad') config = flow(triggerNode('adClick', adText.trim(), 'contains', limits), buttonsNode(welcomeText.trim(), btns));
      else if (starter === 'welcome') config = flow(triggerNode('newContact', '', 'exact', limits), buttonsNode(welcomeText.trim(), btns));
      else if (starter === 'keyword') config = flow(triggerNode('keyword', keyword.trim(), 'contains'), textNode(replyText.trim()));
      else config = flow(triggerNode('keyword', ''), null);
      const data = await api.chatbots.create({ name: nm, description: description || null, status, trigger_type: starter === 'ad' ? 'adClick' : starter === 'welcome' ? 'newContact' : 'keyword', config });
      // Welcome menu: one small automation per button (button text = exact keyword).
      if (withButtons) {
        for (const b of btns) {
          const body = (replies[b] || `Thanks for choosing ${b}! Our team will share the details with you shortly.`).trim();
          await api.chatbots.create({ name: `Button: ${b}`, description: `Reply when a customer taps "${b}" in "${nm}"`, status, trigger_type: 'keyword',
            config: flow(triggerNode('keyword', b, 'exact'), textNode(body)) }).catch(() => {});
        }
      }
      onCreate(data);
    } catch (err) {
      alert(err.message || 'Create failed');
    } finally {
      setCreating(false);
    }
  };

  const overlayStyle = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center' };
  const modalStyle = { background: 'var(--c-cardBg)', borderRadius: 3, padding: '24px 28px', width: 560, maxWidth: '90vw', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.18)' };
  const inpStyle = { border: '1.5px solid #D5D5D0', borderRadius: 3, padding: '9px 14px', fontSize: 13, fontFamily: FONT, width: '100%', background: 'var(--c-cardBg)', color: 'var(--c-text)', outline: 'none' };
  const btnPriStyle = { padding: '10px 22px', background: B.accent, color: '#fff', border: 'none', borderRadius: 3, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT };
  const btnGhostStyle = { padding: '10px 22px', background: 'var(--c-cardBg)', border: '1.5px solid #D5D5D0', borderRadius: 3, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: FONT, color: '#444' };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={modalStyle} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: B.t1, margin: 0, fontFamily: FONT }}>New Automation</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: B.t5 }}><X size={18} /></button>
        </div>
        <div style={{ fontSize: 12, color: B.t5, marginBottom: 12, fontFamily: FONT }}>Pick a starter. You can change everything later in the builder.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
          {STARTERS.map(st => (
            <label key={st.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 11px', borderRadius: 3, cursor: 'pointer', fontFamily: FONT,
              border: `1.5px solid ${starter === st.key ? B.accent : '#E5E5E0'}`, background: starter === st.key ? '#FEF2F2' : 'transparent' }}>
              <input type="radio" checked={starter === st.key} onChange={() => setStarter(st.key)} style={{ marginTop: 3 }} />
              <span><b style={{ fontSize: 13, color: B.t1 }}>{st.label}</b><br /><span style={{ fontSize: 11.5, color: B.t5 }}>{st.desc}</span></span>
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '45vh', overflowY: 'auto', paddingRight: 4 }}>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>Name</label>
            <input style={inpStyle} placeholder={starter === 'welcome' ? 'Welcome new customers' : starter === 'keyword' ? `Reply: ${keyword || 'PRICE'}` : 'e.g. My automation'} value={name} onChange={e => setName(e.target.value)} autoFocus />
          </div>
          {starter === 'ad' && (
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>Ad prefilled text (Meta Ads Manager → Message template → Pre-filled message)</label>
              <input style={inpStyle} value={adText} onChange={e => setAdText(e.target.value)} placeholder="Hi! I want to know more" />
              <div style={{ fontSize: 11, color: B.t6, marginTop: 4, fontFamily: FONT }}>Fires when Meta marks the message as coming from an ad, or when it contains this text. Separate several with commas.</div>
            </div>
          )}
          {(starter === 'welcome' || starter === 'ad') && (<>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>{starter === 'ad' ? 'Reply message' : 'Welcome message'}</label>
              <textarea style={{ ...inpStyle, resize: 'vertical', lineHeight: 1.5 }} rows={3} value={welcomeText} onChange={e => setWelcomeText(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>Buttons (max 3, max 20 letters) and the reply for each</label>
              {[0, 1, 2].map(i => (
                <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  <input style={{ ...inpStyle, width: 130, flexShrink: 0 }} maxLength={20} placeholder={`Button ${i + 1}`} value={buttons[i] || ''}
                    onChange={e => { const v = e.target.value; const old = buttons[i] || ''; setButtons(bs => { const n = [...bs]; n[i] = v; return n; });
                      setReplies(r => { const n = { ...r }; if (old && old !== v) { n[v] = n[old]; delete n[old]; } return n; }); }} />
                  <input style={inpStyle} placeholder="Reply when tapped" value={replies[buttons[i]] || ''} disabled={!buttons[i]}
                    onChange={e => setReplies(r => ({ ...r, [buttons[i]]: e.target.value }))} />
                </div>
              ))}
            </div>
          </>)}
          {starter === 'keyword' && (<>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>Keyword(s) — message contains (separate with commas)</label>
              <input style={inpStyle} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="price, rate, cost" />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>Reply</label>
              <textarea style={{ ...inpStyle, resize: 'vertical', lineHeight: 1.5 }} rows={3} value={replyText} onChange={e => setReplyText(e.target.value)} />
            </div>
          </>)}
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: B.t3, display: 'block', marginBottom: 5, fontFamily: FONT }}>Description</label>
            <textarea style={{ ...inpStyle, resize: 'vertical', lineHeight: 1.5 }} rows={2} placeholder="What does this automation do?" value={description} onChange={e => setDescription(e.target.value)} />
          </div>
          {starter !== 'blank' && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: B.t3, fontFamily: FONT }}>
              <input type="checkbox" checked={activate} onChange={e => setActivate(e.target.checked)} /> Turn it on right away
            </label>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button onClick={onClose} style={btnGhostStyle}>Cancel</button>
          <button onClick={handleSubmit} disabled={creating} style={btnPriStyle}>
            {creating ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : 'Next →'}
          </button>
        </div>
      </div>
    </div>
  );
}

const TRIGGER_LABEL = { adClick: 'Meta ad', newContact: 'New contact', keyword: 'Keyword', anyMessage: 'Any message' };
const fmtN = (n) => Number(n || 0).toLocaleString('en-IN');
// Scroll boxes: fixed max height, own scrollbar, sticky header, sideways scroll on small screens.
const scrollBox = (maxH) => ({ maxHeight: maxH, overflow: 'auto', overscrollBehavior: 'contain', border: `1px solid ${B.innerBorder}`, borderRadius: 3, resize: 'vertical', minHeight: 80 });
const stickyTh = { position: 'sticky', top: 0, zIndex: 1, background: B.innerBg, boxShadow: `inset 0 -1px 0 ${B.innerBorder}` };
const fmtSec = (v) => (v == null ? '—' : v < 60 ? `${Number(v).toFixed(1)}s` : `${Math.floor(v / 60)}m ${Math.round(v % 60)}s`);
const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
const OUTCOME = {
  replied:  { label: 'Auto-replied', color: '#0F6E56', bg: '#E1F5EE' },
  no_match: { label: 'No match · not replied', color: '#666', bg: '#EEEDE8' },
  limit:    { label: 'Matched · limit (not sent)', color: '#E65100', bg: '#FFF3E0' },
  in_flow:  { label: 'Answer to a waiting flow', color: '#1565C0', bg: '#E3F2FD' },
  duplicate:{ label: 'Duplicate from Meta · ignored', color: '#888', bg: '#F5F5F0' },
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
        <span key={lbl} title={at ? new Date(at).toLocaleString() : ''} style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 3,
          background: done ? (lbl === 'Read' ? '#E1F5EE' : '#EAF2FF') : '#F5F5F0', color: done ? (lbl === 'Read' ? '#0F6E56' : '#1F4E99') : '#AAA' }}>
          {done ? '✓ ' : ''}{lbl}
        </span>
      ))}
    </span>
  );
}

function LiveActivity() {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(true);
  const [tall, setTall] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => api.chatbots.activity(filter, 50).then(d => { if (alive) setData(d); }).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [filter]);
  const c = data?.counts_24h || {};
  const pill = (key, label, n) => (
    <button key={key} onClick={() => setFilter(key)} style={{ padding: '5px 10px', borderRadius: 3, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: FONT,
      border: `1.5px solid ${filter === key ? B.accent : '#D5D5D0'}`, background: filter === key ? '#FEF2F2' : 'var(--c-cardBg)', color: filter === key ? B.accent : B.t3 }}>
      {label}{n != null ? ` (${n})` : ''}
    </button>
  );
  return (
    <div style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 3, padding: '12px 14px', marginBottom: 16, fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => setOpen(o => !o)}>
          <span style={{ width: 8, height: 8, borderRadius: 4, background: B.greenBright, display: 'inline-block' }} />
          <b style={{ fontSize: 13, color: B.t1 }}>Live activity</b>
          <span style={{ fontSize: 12, color: B.t5 }}>Last 24h: {fmtN(c.total)} customer messages · {fmtN(c.replied)} auto-replied · {fmtN(c.no_match)} no match (not replied) · refreshes every 10s</span>
        </div>
        {open && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{pill('all', 'All')}{pill('replied', 'Auto-replied')}{pill('no_match', 'No match')}{pill('other', 'Other')}
          <button onClick={() => setTall(t => !t)} title={tall ? 'Make the list shorter' : 'Show more rows'} style={{ padding: '5px 10px', borderRadius: 3, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: FONT, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', color: B.t3 }}>{tall ? 'Collapse ▲' : 'Expand ▼'}</button>
          <button onClick={() => setOpen(false)} style={{ padding: '5px 10px', borderRadius: 3, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: FONT, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', color: B.t3 }}>Hide</button></div>}
        {!open && <button onClick={() => setOpen(true)} style={{ padding: '5px 10px', borderRadius: 3, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: FONT, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', color: B.t3 }}>Show</button>}
      </div>
      {open && (!data ? null : data.rows.length === 0 ? (
        <div style={{ fontSize: 12, color: B.t6, padding: '12px 2px 2px' }}>No customer messages yet. When a customer writes to your WhatsApp number, it shows here with what the automation did.</div>
      ) : (
        <div data-scroll="activity" style={{ ...scrollBox(tall ? '75vh' : 340), marginTop: 10 }}>
          <table style={{ width: '100%', minWidth: 980, borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr style={{ color: B.t5, textAlign: 'left' }}>
              {['Time', 'Customer', 'Message', 'Result', 'Automation · reply', 'Reply status', 'Delay'].map(h => <th key={h} style={{ ...stickyTh, padding: '6px', fontWeight: 700, fontSize: 11, whiteSpace: 'nowrap' }}>{h}</th>)}
            </tr></thead>
            <tbody>{data.rows.map(r => {
              const o = OUTCOME[r.outcome] || { label: r.outcome, color: B.t4, bg: '#F5F5F0' };
              return (
                <tr key={r.message_id} style={{ borderTop: `1px solid ${B.rowSep}`, verticalAlign: 'top' }}>
                  <td style={{ padding: '6px', whiteSpace: 'nowrap', color: B.t5 }}>{fmtTime(r.received_at)}</td>
                  <td style={{ padding: '6px', whiteSpace: 'nowrap' }}><b style={{ color: B.t2 }}>{r.contact_name || ''}</b><br /><span style={{ color: B.t6 }}>+{r.contact_number}</span></td>
                  <td style={{ padding: '6px', maxWidth: 220, color: B.t2 }}>{r.message_body}</td>
                  <td style={{ padding: '6px' }}><span style={{ fontSize: 11, fontWeight: 700, padding: '3px 7px', borderRadius: 3, background: o.bg, color: o.color, whiteSpace: 'nowrap' }}>{o.label}</span></td>
                  <td style={{ padding: '6px', maxWidth: 240 }}>{r.automation_name ? <><b style={{ color: B.t2 }}>{r.automation_name}</b><br /><span style={{ color: B.t5 }}>{(r.reply_body || '').slice(0, 70)}</span></> : <span style={{ color: B.t7 }}>—</span>}</td>
                  <td style={{ padding: '6px' }}><ReplyTimeline r={r} /></td>
                  <td style={{ padding: '6px', whiteSpace: 'nowrap', color: B.t3 }} title="Processing = message received → automation decided. Reply = message received → reply sent to WhatsApp.">
                    {r.processing_sec != null && <>⚙ {fmtSec(r.processing_sec)}<br /></>}
                    {r.reply_sec != null && <>↩ {fmtSec(r.reply_sec)}</>}
                  </td>
                </tr>);
            })}</tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');

function StatBox({ label, value, sub, color }) {
  return (
    <div style={{ background: B.innerBg, border: `1px solid ${B.innerBorder}`, borderRadius: 3, padding: '10px 12px', minWidth: 96, flex: '1 1 96px' }}>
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
      <div style={{ background: 'var(--c-cardBg)', borderRadius: 3, padding: '22px 26px', width: 720, maxWidth: '94vw', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.18)', fontFamily: FONT }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10 }}>
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700, color: B.t1, margin: 0 }}>{chatbot.name}</h2>
            <div style={{ fontSize: 12, color: B.t5 }}>Tracking · {TRIGGER_LABEL[chatbot.trigger_type] || chatbot.trigger_type}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select value={days} onChange={e => setDays(Number(e.target.value))} style={{ border: '1.5px solid #D5D5D0', borderRadius: 3, padding: '6px 8px', fontSize: 12, fontFamily: FONT }}>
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

function AdStatsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  useEffect(() => { api.chatbots.adStats(days).then(setData).catch(() => setData({ totals: { messages: 0, contacts: 0 }, ads: [] })); }, [days]);
  if (!data) return null;
  return (
    <div style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 3, padding: '12px 14px', marginBottom: 16, fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Megaphone size={16} color="#1877F2" />
          <b style={{ fontSize: 13, color: B.t1 }}>Meta ad leads</b>
          <span style={{ fontSize: 12, color: B.t5 }}>{fmtN(data.totals.contacts)} customers · {fmtN(data.totals.messages)} messages from Click-to-WhatsApp ads</span>
        </div>
        <select value={days} onChange={e => setDays(Number(e.target.value))} style={{ border: '1.5px solid #D5D5D0', borderRadius: 3, padding: '4px 8px', fontSize: 12, fontFamily: FONT }}>
          <option value={1}>Today</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
        </select>
      </div>
      {data.ads.length > 0 && (
        <div data-scroll="ads" style={{ ...scrollBox(220), marginTop: 10 }}>
        <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', fontSize: 12 }}>
          <thead><tr style={{ color: B.t5, textAlign: 'left' }}>{['Ad', 'Ad ID', 'Customers', 'Messages', 'Last'].map(h => <th key={h} style={{ ...stickyTh, padding: '5px 6px', whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
          <tbody>{data.ads.map(a => (
            <tr key={a.ad_id} style={{ borderTop: `1px solid ${B.rowSep}` }}>
              <td style={{ padding: '5px 6px', color: B.t2 }}>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.headline || 'Ad'}</a> : (a.headline || 'Ad')}</td>
              <td style={{ padding: '5px 6px', fontFamily: 'monospace', color: B.t4 }}>{a.ad_id}</td>
              <td style={{ padding: '5px 6px', fontWeight: 700 }}>{fmtN(a.contacts)}</td>
              <td style={{ padding: '5px 6px' }}>{fmtN(a.messages)}</td>
              <td style={{ padding: '5px 6px', color: B.t6 }}>{new Date(a.last_at).toLocaleString()}</td>
            </tr>))}</tbody>
        </table>
        </div>
      )}
    </div>
  );
}

function ChatbotList({ chatbots, loading, onAdd, onEdit, onDelete, onDuplicate, onBulkDelete, onImport }) {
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
                style={{ padding: '10px 16px', background: 'var(--c-cardBg)', color: B.t2, border: '1.5px solid #D5D5D0', borderRadius: 3, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Upload size={16} /> Import
              </button>
            </>
          )}
          <button
            onClick={onAdd}
            style={{ padding: '10px 18px', background: C.primary, color: '#fff', border: 'none', borderRadius: 3, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: 6, transition: 'background .15s' }}
            onMouseEnter={e => e.currentTarget.style.background = C.primaryHover}
            onMouseLeave={e => e.currentTarget.style.background = C.primary}
          >
            <Plus size={16} /> New Automation
          </button>
        </div>
      </div>

      <LiveActivity />
      <AdStatsPanel />

      {/* Search + bulk-delete */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '0 1 360px', minWidth: 220 }}>
          <Search size={16} color={B.t6} />
          <input
            style={{ flex: 1, border: '1.5px solid #D5D5D0', borderRadius: 3, padding: '8px 12px', fontSize: 13, fontFamily: FONT, background: 'var(--c-cardBg)', color: 'var(--c-text)', outline: 'none' }}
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
        <div style={{ textAlign: 'center', padding: '60px 20px', background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 3 }}>
          <Bot size={40} color="#ccc" style={{ marginBottom: 12 }} />
          <div style={{ fontSize: 15, fontWeight: 600, color: B.t3, marginBottom: 4, fontFamily: FONT }}>No automations yet</div>
          <div style={{ fontSize: 12, color: B.t6, marginBottom: 16, fontFamily: FONT }}>Create your first automation.</div>
          <button
            onClick={onAdd}
            style={{ padding: '10px 18px', background: C.primary, color: '#fff', border: 'none', borderRadius: 3, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Plus size={16} /> New Automation
          </button>
        </div>
      ) : (
        <div data-scroll="automations" style={{ background: B.card, border: `1px solid ${B.cardBorder}`, borderRadius: 3, maxHeight: '65vh', minHeight: 120, overflow: 'auto', overscrollBehavior: 'contain', resize: 'vertical' }}>
          <table style={{ width: '100%', minWidth: 1000, borderCollapse: 'collapse', fontFamily: FONT }}>
            <thead>
              <tr style={{ background: B.innerBg, borderBottom: `1px solid ${B.cardBorder}` }}>
                <th style={{ ...stickyTh, padding: '10px 14px', width: 36 }}><SelectAllCheckbox sel={sel} /></th>
                {['Name', 'Description', 'Status', 'Trigger', 'Last 7 days', 'Created', 'Actions'].map(h => (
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
                  <td style={{ padding: '12px 14px', fontSize: 12, color: B.t4, fontFamily: FONT }}>{TRIGGER_LABEL[c.trigger_type] || c.trigger_type}</td>
                  <td style={{ padding: '12px 14px', fontSize: 11.5, color: B.t3, fontFamily: FONT, whiteSpace: 'nowrap' }}>
                    {(() => { const st = stats[c.id]; if (!st) return <span style={{ color: B.t7 }}>No runs</span>;
                      return (<span title={`${st.runs} runs · ${st.contacts} customers · sent ${st.sent} · delivered ${st.delivered} · read ${st.read} · failed ${st.failed} · button taps ${st.button_taps}`}>
                        <b>{fmtN(st.runs)}</b> runs · {fmtN(st.contacts)} ppl<br />
                        <span style={{ color: B.t6 }}>✓{fmtN(st.delivered)} 👁{fmtN(st.read)} 👆{fmtN(st.button_taps)}{st.failed ? <span style={{ color: B.red }}> ✕{fmtN(st.failed)}</span> : null}</span>
                      </span>); })()}
                  </td>
                  <td style={{ padding: '12px 14px', fontSize: 11, color: B.t6, fontFamily: FONT, whiteSpace: 'nowrap' }}>{new Date(c.created_at).toLocaleDateString()}</td>
                  <td style={{ padding: '12px 14px' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => setStatsFor(c)} title="Tracking & stats" style={{ width: 28, height: 28, borderRadius: 3, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.t4 }}>
                        <BarChart3 size={13} />
                      </button>
                      <button onClick={() => onEdit(c)} title="Edit" style={{ width: 28, height: 28, borderRadius: 3, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.t4 }}>
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => onDuplicate(c)} title="Duplicate (creates a disabled copy)" style={{ width: 28, height: 28, borderRadius: 3, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.t4 }}>
                        <Copy size={13} />
                      </button>
                      <button onClick={() => setDeleteModal({ open: true, chatbot: c })} title="Delete" style={{ width: 28, height: 28, borderRadius: 3, border: '1.5px solid #D5D5D0', background: 'var(--c-cardBg)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: B.red }}>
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

  // Hydrate editingChatbot from hash on direct reload
  useEffect(() => {
    if (!routeId) {
      setEditingChatbot(null);
      return;
    }
    if (editingChatbot?.id === routeId) return;
    const found = chatbots.find(c => String(c.id) === String(routeId));
    if (found) {
      setEditingChatbot(found);
    } else if (chatbots.length > 0) {
      // Fall back to direct fetch if not in list (e.g. deleted, or list still loading)
      api.chatbots.get(routeId)
        .then(data => setEditingChatbot(data))
        .catch(() => navigate && navigate('chatbot-builder'));
    }
  }, [routeId, chatbots]);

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
    if (!editingChatbot?.id) return;
    await api.chatbots.update(editingChatbot.id, { config });
  };

  const handleToggleStatus = async (nextStatus) => {
    if (!editingChatbot?.id) return;
    try {
      const updated = await api.chatbots.update(editingChatbot.id, { status: nextStatus });
      setEditingChatbot(prev => prev ? { ...prev, status: updated?.status || nextStatus } : prev);
      setChatbots(list => list.map(c => c.id === editingChatbot.id ? { ...c, status: updated?.status || nextStatus } : c));
    } catch (err) {
      alert(err.message || 'Failed to update status');
    }
  };

  if (view === 'builder') {
    if (!editingChatbot) {
      return (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.textMuted, fontSize: 13, fontFamily: FONT }}>
          Loading automation…
        </div>
      );
    }
    return (
      <AutomationBuilderView
        automation={editingChatbot}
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
        chatbots={chatbots}
        loading={loading}
        onAdd={handleAdd}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onDuplicate={handleDuplicate}
        onBulkDelete={handleBulkDelete}
        onImport={handleImport}
      />
      <NewAutomationModal
        open={showModal}
        onClose={() => setShowModal(false)}
        onCreate={handleModalCreate}
      />
    </>
  );
}
