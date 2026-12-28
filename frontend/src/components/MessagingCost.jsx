import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, relativeTime } from '../constants.js';

const num = (n) => Number(n || 0).toLocaleString('en-IN');
export const rupees = (n, digits = 2) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const small = { fontSize: 13, color: C.textSecondary, lineHeight: 1.5 };
const BILLING = 'https://business.facebook.com/billing_hub';

/** Loads Meta's prices, limit and this month's use for the open business. */
export function useMessagingCost() {
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { let off = false; api.whatsappBilling().then(d => { if (!off) setData(d); }).catch(e => { if (!off) setErr(e.message); }); return () => { off = true; }; }, []);
  return { data, err };
}

/** What sending these messages will cost, before it is sent. */
export function CostEstimate({ data, people, category, number }) {
  if (!data || !people.length) return null;
  const r = data.rates; const key = String(category || '').toLowerCase(); const price = r[key];
  const digits = people.map(p => String(p.contact_number || p).replace(/\D/g, ''));
  const india = digits.filter(d => d.length === 12 && d.startsWith(r.dialCode)).length; const other = digits.length - india;
  const acc = data.numbers.find(n => String(n.number || '').replace(/\D/g, '') === String(number || '').replace(/\D/g, '')) || data.numbers[0];
  const blocked = ['partial', 'blocked'].includes(acc?.status?.level);
  const over = typeof acc?.limit === 'number' && acc.startedLast24h + digits.length > acc.limit;
  return (
    <div style={{ fontFamily: FONT, fontSize: 13.5, lineHeight: 1.5, color: C.text, padding: '10px 24px', borderTop: `1px solid ${C.border}` }}>
      {price != null && india > 0 && <>About <b>{rupees(india * price)}</b> for {num(india)} {india === 1 ? 'person' : 'people'} in India ({rupees(price, 4)} each, plus any tax). You pay only for delivered messages. </>}
      {other > 0 && <>{num(other)} {other === 1 ? 'number is' : 'numbers are'} outside India and cost a different price. </>}
      {over && <b style={{ color: '#B91C1C' }}>This is more than your limit of {num(acc.limit)} people in 24 hours. </b>}
      {blocked && <b style={{ color: '#B91C1C' }}>Meta is blocking broadcasts now, so it cannot be sent yet. You can save it as a draft.</b>}
    </div>
  );
}

/** Broadcasts page: payment, prices, sending limit, free replies and when they renew. */
export default function MessagingCost({ data, err }) {
  const [open, setOpen] = useState(false);
  if (err) return <p role="alert" style={{ ...small, color: '#B91C1C' }}>Could not load prices and limits: {err}</p>;
  if (!data) return <p style={small}>Loading prices and limits…</p>;
  const r = data.rates; const renew = day(data.renewsOn);
  if (!data.numbers.length) return null;
  return (
    <section aria-label="Cost and limits" style={{ background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 12, padding: '16px 18px', marginBottom: 20, fontFamily: FONT }}>
      {data.numbers.map((n, i) => {
        const payment = (n.status?.reasons || []).find(x => x.code === 141006); const level = n.status?.level;
        const state = payment ? ['Payment needed', '#B91C1C'] : level === 'blocked' ? ['Blocked by Meta', '#B91C1C'] : level ? ['Ready to send', '#166534'] : ['Not checked yet', C.textSecondary];
        const tiles = [
          ['One broadcast message', rupees(r.marketing, 4), 'per person in India, when delivered'],
          ['Sending limit', n.limit == null ? 'Not known' : n.limit === 'unlimited' ? 'No limit' : `${num(n.limit)} people`, `in any 24 hours. ${num(n.startedLast24h)} used now`],
          ['Free replies left', n.freeLeft == null ? 'Not known' : `${num(n.freeLeft)} of ${num(r.freeReplies)}`, `${num(r.freeReplies)} new ones on ${renew}`],
          ['Meta charges this month', n.cost == null ? 'Not known' : n.currency && n.currency !== 'INR' ? `${num(n.cost)} ${n.currency}` : rupees(n.cost), 'before tax, as Meta reports it'],
        ];
        return (
          <div key={n.number || i} style={{ marginTop: i ? 20 : 0 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.text, margin: 0 }}>Cost and limits{data.numbers.length > 1 ? ` for +${n.number}` : ''}</h2>
              <span style={{ fontSize: 14, fontWeight: 700, color: state[1] }}>{state[0]}</span>
              <span style={{ ...small, marginLeft: 'auto' }}>{n.checkedAt ? `From Meta, ${relativeTime(n.checkedAt)}` : ''}</span>
            </div>
            {payment && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '12px 14px', marginBottom: 12, fontSize: 13.5, lineHeight: 1.55, color: '#1F2937' }}>
                <b>Add a payment method in Meta, with INR as the currency.</b> After Meta accepts it, broadcasts and login codes can be sent again{typeof n.limit === 'number' ? `, up to ${num(n.limit)} people in 24 hours` : ''}. Rarevo checks every 10 minutes.
                <div style={{ marginTop: 6 }}><a href={BILLING} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 600, color: C.primary }}>Open Meta billing <ExternalLink size={13} /></a></div>
              </div>
            )}
            {n.error && <p role="status" style={{ ...small, color: '#92400E', margin: '0 0 10px' }}>{n.error}</p>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12 }}>
              {tiles.map(([l, v, sub]) => (
                <div key={l} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '12px 14px' }}>
                  <div style={small}>{l}</div><div style={{ fontSize: 20, fontWeight: 700, color: C.text, margin: '2px 0' }}>{v}</div><div style={small}>{sub}</div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} style={{ marginTop: 12, padding: 0, border: 'none', background: 'none', color: C.primary, fontFamily: FONT, fontSize: 13.5, fontWeight: 600, cursor: 'pointer' }}>{open ? 'Hide all prices' : 'All prices and how it renews'}</button>
      {open && (
        <div style={{ marginTop: 10 }}>
          <table style={{ width: '100%', display: 'table', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 13.5, color: C.text }}>
            <thead><tr>{['Message', 'Price in India', 'Free'].map((h, i) => <th key={h} style={{ textAlign: 'left', padding: '8px 10px 8px 0', ...small, fontWeight: 600, width: i ? undefined : '34%', borderBottom: `1px solid ${C.border}` }}>{h}</th>)}</tr></thead>
            <tbody>
              {[['Broadcast (marketing)', r.marketing, 'None each month'], ['Update, such as an order (utility)', r.utility, 'None each month'], ['Login code (OTP)', r.authentication, 'None each month'], ['Reply within 24 hours', r.service, `First ${num(r.freeReplies)} each month`]].map(([a, p, f]) => (
                <tr key={a}><td style={{ padding: '8px 10px 8px 0', borderBottom: `1px solid ${C.border}` }}>{a}</td><td style={{ padding: '8px 10px 8px 0', borderBottom: `1px solid ${C.border}`, }}>{rupees(p, 4)}</td><td style={{ padding: '8px 0', borderBottom: `1px solid ${C.border}` }}>{f}</td></tr>
              ))}
            </tbody>
          </table>
          <ul style={{ ...small, margin: '12px 0 0', paddingLeft: 18, display: 'grid', gap: 4 }}>
            <li>Meta has no monthly plan to renew. You pay for each message it delivers.</li>
            <li>The {num(r.freeReplies)} free replies start again on {renew} at 12:00 AM. Unused ones are not carried over.</li>
            <li>When a customer writes from an ad that opens WhatsApp and you reply within 24 hours, messages to them can be free for up to 7 days.</li>
            <li>The sending limit counts people you message first. Meta raises it when you use at least half of it in 7 days with good quality.</li>
            <li>From 1 January 2027 Meta stops messages from accounts of Indian businesses that are not billed in INR.</li>
            <li>Prices are from Meta&apos;s INR rate card of {day(r.effective)}. Tax may be added. <a href={r.source} target="_blank" rel="noreferrer" style={{ color: C.primary }}>See Meta&apos;s prices</a></li>
          </ul>
        </div>
      )}
    </section>
  );
}
