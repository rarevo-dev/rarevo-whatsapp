import { CheckCircle2, AlertTriangle, Clock, ExternalLink } from 'lucide-react';
import { C, FONT } from '../constants.js';

const num = (n) => Number(n || 0).toLocaleString('en-IN');
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const PAY = { active: ['Active', CheckCircle2, '#166534'], problem: ['Not active', AlertTriangle, '#B91C1C'], unknown: ['Not checked yet', Clock, '#4B5563'] };
/** Does the payment method in Meta work? */
export function PaymentState({ payment, currency, size = 18 }) {
  const [label, Icon, color] = PAY[payment?.state] || PAY.unknown;
  return <>
    <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: size, fontWeight: 700, color }}><Icon size={size} />{label}</span>
    <span style={{ display: 'block', fontSize: 13, color: '#4B5563', lineHeight: 1.45, marginTop: 2 }}>{payment?.text || 'Not checked with Meta yet.'}{currency ? ` Currency: ${currency}.` : ''} {payment?.link && <a href={payment.link} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color, fontWeight: 700, whiteSpace: 'nowrap' }}>{payment.state === 'problem' ? 'Fix it in Meta' : 'Open billing'} <ExternalLink size={12} /></a>}</span>
  </>;
}

/** Businesses page: payment, messages this month, free replies, sending limit and charges of one business. */
export default function MessageUsage({ stats, accounts }) {
  const list = accounts;
  return (
    <div style={{ display: 'grid', gap: 10, fontFamily: FONT }}>
      {(list.length ? list : [null]).map((a, i) => {
        const u = a?.usage; const used = u ? Math.min(u.freeUsed, u.freeTotal) : 0; const pct = u ? (used / u.freeTotal) * 100 : 0;
        const cells = [
          a && ['Payment in Meta', <PaymentState key="pay" payment={a.payment} currency={u?.currency} />, null],
          i === 0 && ['Messages this month', num((stats.sentMonth || 0) + (stats.receivedMonth || 0)), `${num(stats.sentMonth)} sent, ${num(stats.receivedMonth)} received`],
          u && ['Free replies left', `${num(u.freeLeft)} of ${num(u.freeTotal)}`, `${num(u.freeUsed)} used. Renews ${day(u.renewsOn)}`, pct],
          u && ['Sending limit', u.limit == null ? 'Not known' : u.limit === 'unlimited' ? 'No limit' : `${num(u.limit)} people`, 'you message first, in 24 hours'],
          u && ['Meta charges this month', u.currency && u.currency !== 'INR' ? `${num(u.cost)} ${u.currency}` : `₹${Number(u.cost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'before tax'],
        ].filter(Boolean);
        return (
          <section key={a?.id || 'none'} aria-label={`Messages and free limit${a?.displayPhoneNumber ? ` of +${a.displayPhoneNumber}` : ''}`}>
            {list.length > 1 && <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 6 }}>+{a.displayPhoneNumber}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 10 }}>
              {cells.map(([l, v, sub, bar]) => (
                <div key={l} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 14px', minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: C.textSecondary }}>{l}</div>
                  {typeof v === 'string' ? <div style={{ fontSize: 18, fontWeight: 700, color: C.text, fontVariantNumeric: 'tabular-nums' }}>{v}</div> : v}
                  {bar != null && (
                    <div role="progressbar" aria-label="Free replies used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bar)} style={{ height: 6, borderRadius: 6, background: C.hover, overflow: 'hidden', margin: '5px 0' }}>
                      <div style={{ width: `${bar}%`, height: '100%', background: bar >= 100 ? '#DC2626' : bar >= 80 ? '#D97706' : '#16A34A' }} />
                    </div>
                  )}
                  {sub && <div style={{ fontSize: 13, color: C.textSecondary }}>{sub}</div>}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
