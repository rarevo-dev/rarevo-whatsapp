import { useState } from 'react';
import { api } from '../../api.js';
import { C, FONT } from '../../constants.js';

const btn = (primary, off) => ({ minHeight: 40, padding: '0 18px', borderRadius: 6, fontSize: 14, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : 'transparent', color: primary ? '#fff' : C.text });

/** Settings, Shop: the business switches it on here; then Shop opens in the menu. */
export default function ShopSwitch({ shop, onShop, isAdmin, navigate }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const change = async (on) => {
    if (!on && !window.confirm('Switch off Shop? It leaves the menu, and customers and websites cannot order. Your products and orders stay saved.')) return;
    setBusy(true); setErr('');
    try { onShop(await api.shop.setOn(on)); if (on) navigate('shop', 'setup'); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div style={{ flex: 1, padding: 'clamp(20px, 4vw, 32px) clamp(16px, 4vw, 40px)', overflowY: 'auto', fontFamily: FONT, color: C.text }}>
      <div style={{ maxWidth: 620 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 6px' }}>Shop</h1>
        <p style={{ fontSize: 14, lineHeight: 1.6, color: C.textSecondary, margin: '0 0 18px' }}>Sell in WhatsApp: add your products, take orders, send a payment QR and connect your website.</p>
        {err && <p role="alert" style={{ color: '#B91C1C', fontSize: 14 }}>{err}</p>}
        {!shop.approved ? (
          <p style={{ fontSize: 14, lineHeight: 1.6, padding: 14, background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A', borderRadius: 8, margin: 0 }}>
            {isAdmin ? 'Shop is not approved for this business. Open Businesses, choose this business, open its login and options, tick Shop and save. Then come back here.' : 'Ask your Rarevo admin to approve Shop for your business.'}
          </p>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
            <div style={{ flex: '1 1 240px' }}>
              <b style={{ fontSize: 15 }}>{shop.on ? 'Shop is on' : 'Shop is off'}</b>
              <div style={{ fontSize: 13.5, color: C.textSecondary, marginTop: 3 }}>{shop.on ? 'You can open it in the menu.' : 'Switch it on to open Shop in the menu.'}</div>
            </div>
            {shop.on && <button type="button" onClick={() => navigate('shop')} style={btn(true)}>Open Shop</button>}
            <button type="button" disabled={busy} onClick={() => change(!shop.on)} style={btn(!shop.on, busy)}>{busy ? 'Saving…' : shop.on ? 'Switch off' : 'Switch on'}</button>
          </div>
        )}
      </div>
    </div>
  );
}
