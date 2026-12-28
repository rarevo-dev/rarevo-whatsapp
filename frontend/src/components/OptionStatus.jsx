import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { C, FONT } from '../constants.js';

export const OPTION_LOOK = {
  ok: { dot: '#16A34A', fg: '#166534', bg: '#F0FDF4', bd: '#BBF7D0', label: 'Working' },
  limited: { dot: '#D97706', fg: '#92400E', bg: '#FFFBEB', bd: '#FDE68A', label: 'Partly working' },
  setup: { dot: '#D97706', fg: '#92400E', bg: '#FFFBEB', bd: '#FDE68A', label: 'Not set up' },
  off: { dot: '#DC2626', fg: '#B91C1C', bg: '#FEF2F2', bd: '#FECACA', label: 'Not working' },
};
const link = { display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', padding: 0, fontFamily: FONT, fontSize: 13, fontWeight: 600, color: C.primary, cursor: 'pointer', textDecoration: 'underline', whiteSpace: 'nowrap' };
const Fix = ({ o, onOpen, canOpenPage }) => (o.link
  ? <a href={o.link} target="_blank" rel="noreferrer" style={link}>Open in Meta <ExternalLink size={13} /></a>
  : o.page && canOpenPage(o.page) ? <button onClick={() => onOpen(o.page)} style={link}>Open it</button> : null);

/** At the top of an option's page: shown only when it does not fully work. */
export function OptionBanner({ option, onOpen, canOpenPage }) {
  if (!option || option.state === 'ok') return null;
  const l = OPTION_LOOK[option.state];
  return (
    <div role="status" style={{ flexShrink: 0, display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap', padding: '10px 18px', background: l.bg, borderBottom: `1px solid ${l.bd}`, fontFamily: FONT, fontSize: 13.5, lineHeight: 1.5, color: '#1F2937' }}>
      <b style={{ color: l.fg, whiteSpace: 'nowrap' }}>{l.label}</b>
      <span style={{ flex: '1 1 260px', minWidth: 0 }}>{option.why} <b>What to do:</b> {option.fix}</span>
      <Fix o={option} onOpen={onOpen} canOpenPage={canOpenPage} />
    </div>
  );
}

/** Home: every option of this business, with what does not work first. */
export default function OptionList({ options, onOpen, canOpenPage }) {
  const [all, setAll] = useState(false);
  const list = (options || []).filter(o => o.key !== 'home');
  if (!list.length) return null;
  const order = { off: 0, limited: 1, setup: 2, ok: 3 };
  const sorted = [...list].sort((a, b) => order[a.state] - order[b.state]);
  const bad = sorted.filter(o => o.state !== 'ok'); const good = sorted.length - bad.length;
  const shown = all ? sorted : bad;
  return (
    <section aria-label="What is working" style={{ background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, padding: '14px 16px', marginBottom: 20, fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 15, fontWeight: 700, color: C.text, margin: 0, flex: '1 1 auto' }}>{bad.length ? `${good} of ${sorted.length} options fully working` : 'All options are working'}</h2>
        <button onClick={() => setAll(a => !a)} style={{ ...link, color: C.text }}>{all ? 'Show only problems' : 'Show all options'}</button>
      </div>
      {shown.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
          {shown.map(o => { const l = OPTION_LOOK[o.state]; return (
            <li key={o.key} style={{ display: 'flex', gap: '4px 14px', flexWrap: 'wrap', alignItems: 'baseline', padding: '10px 0', borderTop: `1px solid ${C.border}`, fontSize: 13.5, lineHeight: 1.5 }}>
              <span style={{ flex: '0 0 170px', fontWeight: 700, color: C.text }}>{o.label}</span>
              <span style={{ flex: '0 0 120px', display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600, color: l.fg }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: l.dot }} />{l.label}</span>
              <span style={{ flex: '1 1 280px', minWidth: 0, color: C.textSecondary }}>{o.why}{o.fix && <> <b style={{ color: C.text }}>What to do:</b> {o.fix}</>}</span>
              <Fix o={o} onOpen={onOpen} canOpenPage={canOpenPage} />
            </li>); })}
        </ul>
      )}
    </section>
  );
}
