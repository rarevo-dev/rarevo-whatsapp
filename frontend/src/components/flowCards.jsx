// The cards of an automation and where their connection points are. Used by the builder, the run history and the
// home page. Flows read from left to right: a card is joined on its left side, its exits are on its right side,
// and every answer of a question has its own exit. All sizes are fixed, so the lines always meet the points.
import { Rocket, MessageSquareText, CircleHelp, Split, Tags, Clock, Plug, Headset, Sparkles, Workflow, Table2, ClipboardCheck, Type, Image as ImageIcon, Play, Music, FileText, ChevronUp, ChevronDown, MoreVertical, TriangleAlert, CircleCheck, Timer } from 'lucide-react';
import { FONT, maskPhone } from '../constants.js';

export const LOOK = {
  trigger: { name: 'Start', color: '#15803D', Icon: Rocket },
  message: { name: 'Send a message', color: '#1D4ED8', Icon: MessageSquareText },
  choice: { name: 'Ask with buttons', color: '#C2410C', Icon: CircleHelp },
  ask: { name: 'Ask a question', color: '#C2410C', Icon: CircleHelp },
  condition: { name: 'Check', color: '#7E22CE', Icon: Split },
  action: { name: 'Do this', color: '#0F766E', Icon: Tags },
  delay: { name: 'Wait', color: '#A16207', Icon: Clock },
  api: { name: 'Connect to an app', color: '#334155', Icon: Plug },
  handoff: { name: 'Call the team', color: '#BE123C', Icon: Headset },
  ai: { name: 'AI reply', color: '#6D28D9', Icon: Sparkles },
  subflow: { name: 'Run another flow', color: '#334155', Icon: Workflow },
  sheet: { name: 'Save to Google Sheet', color: '#15803D', Icon: Table2 },
  save: { name: 'Save answers', color: '#15803D', Icon: ClipboardCheck },
};
const look = (n) => LOOK[n.type] || LOOK.subflow;
const INK = '#18181B'; const SOFT = '#62626B'; const LINE = '#E4E4E7';

/* ── What a card offers ── */
export const choiceOpts = (n) => (Array.isArray(n.options) ? n.options : []).filter(o => o && String(o.title || '').trim());
export const isAsking = (n) => n.type === 'choice' || n.type === 'ask';
export const choiceHandles = (n) => n.type === 'ask' ? ['default', 'other'] : [...choiceOpts(n).map(o => `opt_${o.id}`), 'other'];

export const outputHandlesOf = (n) => {
  if (isAsking(n)) return choiceHandles(n);
  if (n.type === 'condition') return ['yes', 'no'];
  if (n.type === 'api') return ['success', 'error'];
  if (n.type === 'message' && n.messageMode === 'direct') {
    const dd = n.directData || {};
    if (n.directType === 'quick_reply' && Array.isArray(dd.buttons) && dd.buttons.length > 0) return dd.buttons.map((_, i) => `btn:${i}`);
    if (n.directType === 'list' && Array.isArray(dd.sections) && dd.sections.length > 0) return dd.sections.map((_, i) => `row:${i}`);
  }
  if (n.type === 'message' && n.buttons && n.buttons.length > 0) return n.buttons.map((_, i) => `btn:${i}`);
  return ['default'];
};

/** The words beside an exit. */
export const handleLabel = (n, h) => {
  const fixed = { yes: 'Yes', no: 'No', success: 'Worked', error: 'Failed' }[h];
  if (fixed) return fixed;
  if (n.type === 'ask') return h === 'other' ? 'No clear answer' : 'Answered';
  if (n.type === 'choice') return h === 'other' ? 'Something else' : choiceOpts(n).find(o => `opt_${o.id}` === h)?.title || '';
  const i = parseInt(String(h).slice(4), 10); const dd = n.directData || {};
  if (String(h).startsWith('row:')) return dd.sections?.[i]?.title || `Section ${i + 1}`;
  const b = (n.messageMode === 'direct' ? dd.buttons : n.buttons)?.[i];
  return (b && (b.title || b.text)) || (typeof b === 'string' ? b : '') || `Button ${i + 1}`;
};

/* ── Sizes ── */
export const NODE_W = 272;
const HEAD = 52; const PORT = HEAD / 2; const TYPES_H = 40; const BOX_H = 92; const ROW = 36; const ROWS_TOP = 24; const ACTION_ROW = 28; const TRIGGER_H = 178; const END = 12;
const shownActions = (n) => Math.min(4, (n.actions || []).length);
const hasRows = (n) => outputHandlesOf(n)[0] !== 'default' || n.type === 'ask';
const bodyH = (n) => n.type === 'action' ? 8 + Math.max(1, shownActions(n) + ((n.actions || []).length > 4 ? 1 : 0)) * ACTION_ROW : (n.type === 'message' ? TYPES_H : 0) + BOX_H;
export const nodeH = (n) => {
  if (n.type === 'trigger') return TRIGGER_H;
  if (n.collapsed) return HEAD;
  return HEAD + bodyH(n) + (hasRows(n) ? ROWS_TOP + outputHandlesOf(n).length * ROW : 0) + END;
};

export const handlePos = (n, kind, which = 'default') => {
  if (kind === 'input') return { x: n.x, y: n.y + PORT };
  const x = n.x + NODE_W;
  if (n.type === 'trigger') return { x, y: n.y + TRIGGER_H / 2 };
  if (n.collapsed || !hasRows(n)) return { x, y: n.y + PORT };
  const i = Math.max(0, outputHandlesOf(n).indexOf(which));
  return { x, y: n.y + HEAD + bodyH(n) + ROWS_TOP + i * ROW + ROW / 2 };
};

export const edgePath = (x1, y1, x2, y2) => {
  const c = Math.max(50, Math.abs(x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`;
};

/* ── Placing the cards ── */
const COL = NODE_W + 130; const GAP = 44;
/** Puts the cards in columns from left to right, close to the answers that lead to them. Changes x and y only. */
export const layoutTree = (nodes, edges) => {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const links = edges.filter(e => byId.has(e.from) && byId.has(e.to) && e.from !== e.to);
  const into = new Map(nodes.map(n => [n.id, []])); links.forEach(e => into.get(e.to).push(e));
  const depth = new Map(); const busy = new Set();
  const deep = (id) => { // the longest way from a start; a loop back to an earlier card is not followed
    if (depth.has(id)) return depth.get(id);
    if (busy.has(id)) return -1;
    busy.add(id);
    const d = Math.max(-1, ...into.get(id).map(e => deep(e.from))) + 1;
    busy.delete(id); depth.set(id, d); return d;
  };
  nodes.forEach(n => deep(n.id));
  const cols = []; nodes.forEach(n => { (cols[depth.get(n.id)] ||= []).push(n); });
  const at = new Map();
  cols.forEach((col, c) => {
    const want = col.map((n, i) => {
      // Level with the card before it, in the order of its exits. Following the exits themselves would pull long flows downwards.
      const from = into.get(n.id).filter(e => at.has(e.from)).map(e => { const a = at.get(e.from); return hasRows(a) ? a.y + Math.max(0, outputHandlesOf(a).indexOf(e.fromHandle || 'default')) : handlePos(a, 'output').y - PORT; });
      return { n, i, y: from.length ? from.reduce((a, b) => a + b, 0) / from.length : 0 };
    }).sort((a, b) => a.y - b.y || a.i - b.i);
    let next = -Infinity;
    want.forEach(w => { w.top = Math.max(w.y, next); next = w.top + nodeH(w.n) + GAP; });
    const shift = want.reduce((s, w) => s + w.top - w.y, 0) / want.length;
    want.forEach(w => at.set(w.n.id, { ...w.n, x: 60 + c * COL, y: w.top - shift }));
  });
  const top = Math.min(0, ...[...at.values()].map(n => n.y));
  return nodes.map(n => { const p = at.get(n.id); return { ...p, x: Math.round(p.x), y: Math.round(p.y - top + 60) }; });
};
/** Flows made before this design run from top to bottom. Most of their lines would go backwards, so they are placed again. */
export const madeTopDown = (nodes, edges) => {
  const byId = new Map(nodes.map(n => [n.id, n])); const links = edges.filter(e => byId.has(e.from) && byId.has(e.to));
  return links.filter(e => byId.get(e.to).x < byId.get(e.from).x + NODE_W).length > links.length / 2;
};
export const placed = (nodes, edges) => (madeTopDown(nodes, edges) ? layoutTree(nodes, edges) : nodes);

/* ── Words on a card ── */
export const getTriggerDisplay = (n) => {
  const tk = n.triggerKind || 'keyword';
  const kw = (n.keyword || '').trim();
  if (tk === 'keyword') {
    const how = { contains: 'contains', starts: 'starts with' }[n.matchType] || 'exact';
    return { title: kw ? `Trigger: ${kw} keyword` : 'Trigger: Keyword', sub: kw ? `When contact sends "${kw}" · ${how} match` : 'When a contact sends a specific keyword', short: 'A message with these words' };
  }
  if (tk === 'link') return { title: 'Trigger: wa.me Link', sub: 'When contact opens a click-to-chat link', short: 'Someone opens your chat link' };
  if (tk === 'qr') return { title: 'Trigger: QR Scan', sub: 'When contact scans a printed QR code', short: 'Someone scans your QR code' };
  if (tk === 'newContact') return { title: 'Trigger: New Contact', sub: 'First-time message from a new contact', short: 'A new customer writes' };
  if (tk === 'returningContact') return { title: 'Trigger: Returning Customer', sub: 'Customer who has messaged before', short: 'A customer writes again' };
  if (tk === 'anyMessage') return { title: 'Trigger: Any Message', sub: 'Fires on every inbound message', short: 'Any message comes in' };
  if (tk === 'category') {
    const names = Array.isArray(n.categoryNames) ? n.categoryNames.filter(Boolean) : [];
    return { title: 'Trigger: Message Category', sub: names.length ? `Message in "${names.join('", "')}"` : 'Message in any marketing category', short: 'A message of this category', chips: names };
  }
  if (tk === 'adClick') return { title: 'Trigger: Meta Ad', sub: kw ? `From a Click-to-WhatsApp ad or text "${kw}"` : 'Customer came from a Click-to-WhatsApp ad', short: 'Someone comes from your ad' };
  if (tk === 'tagApplied') {
    const tag = n.tag || 'a tag'; const dir = n.tagDirection === 'removed' ? 'removed from' : 'added to';
    return { title: `Trigger: Tag ${dir} contact`, sub: `When "${tag}" is ${dir} a contact`, short: `A tag is ${dir} a contact`, chips: n.tag ? [n.tag] : [] };
  }
  if (tk === 'webhook') return { title: 'Trigger: Webhook', sub: 'Incoming HTTP POST webhook', short: 'Another app sends data' };
  if (tk === 'apiEvent') return { title: 'Trigger: API Event', sub: `Event from ${n.integration || 'integration'}`, short: 'Another app reports an event' };
  return { title: n.title, sub: n.sub, short: n.sub };
};
const triggerChips = (n) => [...(getTriggerDisplay(n).chips || []), ...`${['keyword', 'adClick', undefined].includes(n.triggerKind) ? n.keyword || '' : ''},${n.alsoWords || ''}`.split(',').map(s => s.trim())].filter(Boolean);

/** The one text that says what this card does. */
const cardText = (n) => {
  const dd = n.directData || {};
  if (isAsking(n)) return ['Question', n.question];
  switch (n.type) {
    case 'message': return n.messageMode === 'direct' ? ['Message', dd.body || dd.caption || dd.name || dd.filename || (dd.url ? 'A file is sent' : '')] : ['Template', n.templateName || n.title || n.sub];
    case 'condition': return [n.matchMode === 'any' ? 'If any of these is true' : 'If all of these are true', (n.rules || []).map(r => [r.field, r.operator, r.value].filter(Boolean).join(' ')).join('\n')];
    case 'delay': return ['How long', n.delayMode && n.delayMode !== 'duration' ? n.sub : `${n.waitValue || ''} ${n.waitUnit || ''}`.trim()];
    case 'api': return ['Sends to', n.apiUrl && `${n.method || 'POST'} ${n.apiUrl}`];
    case 'handoff': return ['Note for the team', n.internalNote || 'The team is told that a customer is waiting'];
    case 'ai': return ['What the AI does', n.aiGoal || n.sub];
    case 'sheet': return ['Sheet', [n.spreadsheetName, n.sheetName].filter(Boolean).join(', ')];
    case 'save': return ['Saved as', n.formName];
    default: return ['What happens', n.flowName || n.sub];
  }
};
const MEDIA = [['text', 'Text', Type], ['image', 'Image', ImageIcon], ['video', 'Video', Play], ['audio', 'Audio', Music], ['document', 'File', FileText]];
const OTHER_TYPES = { location: 'Location', contact: 'Contact card', product: 'Product', catalog: 'Catalog', quick_reply: 'Text with buttons', list: 'Text with a list', dynamic_api: 'From another app' };

const cut = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const lines = (k) => ({ display: '-webkit-box', WebkitLineClamp: k, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere', whiteSpace: 'pre-line' });
const caption = { fontSize: 11.5, fontWeight: 600, color: SOFT, lineHeight: '18px' };

function MessageTypes({ n }) {
  const direct = n.messageMode === 'direct'; const now = n.directType || 'text';
  const known = direct && MEDIA.some(([k]) => k === now);
  return <div style={{ height: TYPES_H, display: 'flex', alignItems: 'center', gap: 6 }}>
    {known ? MEDIA.map(([k, name, Icon]) => <span key={k} title={k === now ? `${name} message` : undefined} style={{ width: 28, height: 28, borderRadius: 7, display: 'grid', placeItems: 'center', border: `1px solid ${k === now ? INK : LINE}`, background: k === now ? INK : '#fff', color: k === now ? '#fff' : '#A1A1AA' }}><Icon size={14} /></span>)
      : <span style={{ fontSize: 12, fontWeight: 600, color: '#1D4ED8', background: '#EFF4FF', borderRadius: 6, padding: '4px 9px' }}>{direct ? OTHER_TYPES[now] || 'Message' : 'Approved template'}</span>}
  </div>;
}

/** The inside of a card. The parent draws the connection points and decides what a click does. */
export function CardBody({ n, accounts = [], tools = null }) {
  const t = look(n);
  if (n.type === 'trigger') {
    const d = getTriggerDisplay(n); const chips = triggerChips(n); const room = chips.slice(0, 5);
    return <div style={{ height: TRIGGER_H, boxSizing: 'border-box', padding: '14px 12px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', background: t.color, color: '#fff', borderRadius: 12 }}>
      <Rocket size={28} strokeWidth={1.8} aria-hidden />
      <div style={{ fontSize: 16, fontWeight: 700, lineHeight: '22px', marginTop: 4 }}>The flow starts</div>
      <div style={{ fontSize: 12.5, lineHeight: '18px', maxWidth: '100%', ...cut }}>{d.short || d.sub}</div>
      <div style={{ marginTop: 'auto', width: '100%', height: 62, boxSizing: 'border-box', padding: 8, borderRadius: 8, background: '#fff', color: INK, display: 'flex', flexWrap: 'wrap', gap: 5, alignContent: 'center', overflow: 'hidden' }}>
        {room.length ? <>{room.map(c => <span key={c} style={{ maxWidth: 110, fontSize: 12, lineHeight: '20px', padding: '0 8px', borderRadius: 6, background: '#F0F0F2', ...cut }}>{c}</span>)}{chips.length > room.length && <span style={{ fontSize: 12, lineHeight: '20px', color: SOFT }}>+{chips.length - room.length}</span>}</>
          : <span style={{ fontSize: 12.5, lineHeight: '18px', color: SOFT, ...lines(2) }}>{d.sub}</span>}
      </div>
    </div>;
  }
  const [name, text] = cardText(n); const rows = hasRows(n) ? outputHandlesOf(n) : []; const acts = n.actions || [];
  const via = n.type === 'message' && n.whatsappAccountId ? maskPhone(accounts.find(a => String(a.id) === String(n.whatsappAccountId))?.displayPhoneNumber) : '';
  const title = String(n.title || '').replace(/^Ask: /, ''); const small = via ? `From ${via}` : title && title !== t.name ? title : '';
  return <>
    <div style={{ height: HEAD, boxSizing: 'border-box', padding: '0 8px 0 12px', display: 'flex', alignItems: 'center', gap: 9 }}>
      <span style={{ width: 28, height: 28, borderRadius: 7, background: t.color, color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}><t.Icon size={16} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 14, fontWeight: 700, lineHeight: '18px', color: t.color, ...cut }}>{t.name}</span>
        {small && <span style={{ display: 'block', fontSize: 11.5, lineHeight: '15px', color: SOFT, ...cut }}>{small}</span>}
      </span>
      {(n.warn || n.error || (n.type === 'condition' && !(n.rules || []).length)) && <span title={n.type === 'condition' ? 'Add a rule to finish this card' : 'This card needs a look'} style={{ color: '#B91C1C', display: 'flex' }}><TriangleAlert size={15} /></span>}
      {n.approved && <span title="Template approved" style={{ color: '#15803D', display: 'flex' }}><CircleCheck size={15} /></span>}
      {n.type === 'message' && n.waitForReply && <span title={`Waits up to ${n.waitTimeoutHours || 24} hours for the reply`} style={{ color: SOFT, display: 'flex' }}><Timer size={15} /></span>}
      {tools}
    </div>
    {!n.collapsed && <div style={{ padding: '0 12px' }}>
      {n.type === 'message' && <MessageTypes n={n} />}
      {n.type === 'action' ? <div style={{ height: bodyH(n), boxSizing: 'border-box', paddingTop: 4 }}>
        {acts.length ? acts.slice(0, 4).map((a, i) => <div key={a.id || i} style={{ height: ACTION_ROW, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: INK }}><span style={{ width: 6, height: 6, borderRadius: 3, background: t.color, flexShrink: 0 }} /><span style={cut}>{String(a.kind || 'Action').replace(/ [A-Z][a-z]/g, m => m.toLowerCase())}{typeof a.value === 'string' && a.value ? `: ${a.value}` : ''}</span></div>) : <div style={{ fontSize: 13, color: SOFT, lineHeight: `${ACTION_ROW}px` }}>Click to choose what to do</div>}
        {acts.length > 4 && <div style={{ fontSize: 12.5, color: SOFT, lineHeight: `${ACTION_ROW}px` }}>and {acts.length - 4} more</div>}
      </div> : <div style={{ height: BOX_H }}>
        <div style={caption}>{name}</div>
        <div style={{ height: 66, boxSizing: 'border-box', padding: '7px 10px', background: '#F6F6F7', border: `1px solid ${LINE}`, borderRadius: 8 }}>
          <div style={{ fontSize: 13, lineHeight: '17px', color: text ? INK : SOFT, ...lines(3) }}>{text || 'Click to fill this in'}</div>
        </div>
      </div>}
      {rows.length > 0 && <div>
        <div style={{ ...caption, height: ROWS_TOP, lineHeight: `${ROWS_TOP}px` }}>{isAsking(n) || n.type === 'message' ? 'When the customer picks' : 'What comes next'}</div>
        {rows.map(h => <div key={h} style={{ height: ROW, display: 'flex', alignItems: 'center' }}><div style={{ flex: 1, minWidth: 0, height: 30, lineHeight: '30px', boxSizing: 'border-box', padding: '0 10px', borderRadius: 8, background: h === 'other' || h === 'no' || h === 'error' ? '#fff' : '#F6F6F7', boxShadow: `inset 0 0 0 1px ${LINE}`, fontSize: 13, color: h === 'other' ? SOFT : INK, ...cut }}>{handleLabel(n, h)}</div></div>)}
      </div>}
    </div>}
  </>;
}
export const cardFrame = (n, selected) => ({ position: 'absolute', left: n.x, top: n.y, width: NODE_W, height: nodeH(n), boxSizing: 'border-box', background: '#fff', borderRadius: 12, fontFamily: FONT,
  // drawn outside the card, so it does not move what is inside
  boxShadow: `0 0 0 ${selected ? 2.5 : 1.5}px ${selected ? look(n).color : `${look(n).color}59`}, ${selected ? '0 14px 34px rgba(24,24,27,.16)' : '0 3px 10px rgba(24,24,27,.06)'}` });
export const dotStyle = (n, on) => ({ width: 14, height: 14, boxSizing: 'border-box', borderRadius: '50%', background: on ? look(n).color : '#fff', border: `2px solid ${on ? look(n).color : '#8A8A94'}` });
/** The two small buttons at the top right of a card. */
export function CardTools({ n, onFold, onMenu, open }) {
  const b = { width: 26, height: 30, border: 'none', background: 'none', borderRadius: 6, color: SOFT, display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0 };
  const stop = (fn) => ({ onMouseDown: e => e.stopPropagation(), onClick: e => { e.stopPropagation(); fn(); } });
  return <span style={{ display: 'flex', marginLeft: -4 }}>
    <button type="button" aria-label={n.collapsed ? 'Open this card' : 'Close this card'} aria-expanded={!n.collapsed} style={b} {...stop(onFold)}>{n.collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}</button>
    <button type="button" aria-label="More for this card" aria-expanded={open} style={b} {...stop(onMenu)}><MoreVertical size={16} /></button>
  </span>;
}
