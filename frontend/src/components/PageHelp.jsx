import { useEffect, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { C, FONT } from '../constants.js';
import { HELP } from '../optionHelp.js';

/** "How to use" button for the bar above each page, and the panel it opens. */
export function HelpButton({ page, open, onToggle }) {
  if (!HELP[page]) return null;
  return <button type="button" aria-expanded={open} onClick={onToggle} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, color: C.primary, fontFamily: FONT, fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}><HelpCircle size={15} /> How to use</button>;
}
export function HelpPanel({ page, onClose }) {
  const h = HELP[page]; if (!h) return null;
  const head = { fontSize: 13.5, fontWeight: 700, color: C.text, margin: '0 0 4px' };
  return (
    <section aria-label="How to use this page" style={{ position: 'relative', flexShrink: 0, background: C.cardBg, borderBottom: `1px solid ${C.border}`, padding: '14px 48px 14px 18px', fontFamily: FONT, fontSize: 13.5, lineHeight: 1.55, color: C.textSecondary, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '12px 28px', maxHeight: '45vh', overflowY: 'auto' }}>
      <div><h2 style={head}>Why use it</h2>{h.why}</div>
      <div><h2 style={head}>How to use it</h2><ol style={{ margin: 0, paddingLeft: 18 }}>{h.how.map(x => <li key={x}>{x}</li>)}</ol></div>
      <div><h2 style={head}>Edit, update, delete</h2>{h.change}</div>
      <button type="button" aria-label="Close help" onClick={onClose} style={{ position: 'absolute', top: 10, right: 12, width: 32, height: 32, border: 'none', background: 'none', color: C.textMuted, cursor: 'pointer' }}><X size={17} /></button>
    </section>
  );
}
export function useHelp(page) { const [open, setOpen] = useState(false); useEffect(() => { setOpen(false); }, [page]); return [open, setOpen]; }
