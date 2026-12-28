import { ExternalLink, CheckCircle2, AlertTriangle, XCircle, HelpCircle } from 'lucide-react';
import { C, FONT, relativeTime } from '../constants.js';

const LOOK = {
  ok: { Icon: CheckCircle2, fg: '#166534', bg: '#F0FDF4', bd: '#BBF7D0', short: 'Not blocked' },
  limited: { Icon: AlertTriangle, fg: '#92400E', bg: '#FFFBEB', bd: '#FDE68A', short: 'Working, with limits' },
  partial: { Icon: AlertTriangle, fg: '#B91C1C', bg: '#FEF2F2', bd: '#FECACA', short: 'Partly blocked' },
  blocked: { Icon: XCircle, fg: '#B91C1C', bg: '#FEF2F2', bd: '#FECACA', short: 'Blocked by Meta' },
  unknown: { Icon: HelpCircle, fg: '#4B5563', bg: '#F9FAFB', bd: '#E5E7EB', short: 'Not checked yet' },
};
export const metaLook = (account) => LOOK[account?.metaStatus?.level] || LOOK.unknown;

/** What Meta says about one number: blocked or not, every reason, and what to do about it. */
export default function MetaStatus({ account, showNumber, onCheck, checking, error }) {
  const s = account.metaStatus; const look = metaLook(account);
  const reasons = s?.reasons || [];
  return (
    <section aria-label={`Meta status of +${account.displayPhoneNumber}`} style={{ background: look.bg, border: `1px solid ${look.bd}`, borderRadius: 8, padding: '12px 14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <look.Icon size={18} color={look.fg} style={{ flexShrink: 0 }} />
        <div style={{ flex: '1 1 220px', minWidth: 0, fontSize: 14, fontWeight: 700, color: look.fg }}>
          {showNumber && account.displayPhoneNumber ? `+${account.displayPhoneNumber}: ` : ''}{s?.title || 'Not checked with Meta yet'}
        </div>
        <span style={{ fontSize: 13, color: '#4B5563' }}>{account.metaCheckedAt ? `Checked ${relativeTime(account.metaCheckedAt)}` : ''}</span>
        <button onClick={onCheck} disabled={checking} style={{ height: 30, padding: '0 12px', borderRadius: 6, border: `1.5px solid ${C.border}`, background: '#fff', color: '#111', fontFamily: FONT, fontSize: 13, fontWeight: 600, cursor: checking ? 'wait' : 'pointer' }}>{checking ? 'Checking…' : 'Check now'}</button>
      </div>
      {error && <div role="alert" style={{ fontSize: 13, color: '#B91C1C', marginTop: 8 }}>{error}</div>}
      {reasons.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 10 }}>
          {reasons.map((r, i) => (
            <li key={i} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start', paddingTop: 10, borderTop: `1px solid ${look.bd}` }}>
              <div style={{ flex: '1 1 260px', minWidth: 0, fontSize: 13.5, lineHeight: 1.5, color: '#1F2937', overflowWrap: 'anywhere' }}>
                <b style={{ display: 'block' }}>{r.title}</b>
                {r.fix}
                {r.said && <span style={{ display: 'block', fontSize: 12.5, color: '#4B5563' }}>Meta says: {r.said}</span>}
              </div>
              {r.link && <a href={r.link} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13, fontWeight: 600, color: C.primary, whiteSpace: 'nowrap' }}>Open in Meta <ExternalLink size={13} /></a>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
