import { useState, useEffect, useCallback, Fragment } from 'react';
import { Plus, Search, MessageSquare, Package, Copy, Check } from 'lucide-react';
import { api } from '../api.js';
import { C, FONT, MONO } from '../constants.js';
import { getBusinessId } from '../tenant.js';
import { refreshNavCounts } from '../hooks/useNavCounts.js';

const field = { display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 40, marginTop: 4, border: `1.5px solid ${C.border}`, borderRadius: 6, padding: '8px 10px', fontSize: 14, fontFamily: FONT, background: C.cardBg, color: C.text };
const label = { display: 'block', fontSize: 13, fontWeight: 700, color: C.textSecondary, flex: '1 1 220px', minWidth: 0 };
const card = { background: C.cardBg, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14 };
const h2 = { fontSize: 16, margin: '0 0 4px', color: C.text };
const small = { fontSize: 13.5, lineHeight: 1.55, color: C.textSecondary, margin: '0 0 12px' };
const row = { display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' };
const btn = (primary, off) => ({ minHeight: 38, padding: '0 14px', borderRadius: 6, fontSize: 13.5, fontWeight: 700, fontFamily: FONT, cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, border: primary ? 'none' : `1.5px solid ${C.border}`, background: primary ? C.primary : C.cardBg, color: primary ? '#fff' : C.text, display: 'inline-flex', alignItems: 'center', gap: 6 });
const money = (n, cur = 'INR') => (n == null ? 'No total' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n));
const STATUS = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };
const PAY = { unpaid: ['Not paid', '#92400E', '#FFFBEB'], claimed: ['Check payment', '#B91C1C', '#FEF2F2'], paid: ['Paid', '#166534', '#F0FDF4'], cod: ['Pay on delivery', '#1E40AF', '#EFF6FF'], refunded: ['Refunded', '#374151', '#F3F4F6'] };
const SOURCE = { chat: 'Ordered in the chat', page: 'From the website button', staff: 'Added by the team', api: 'From the website', shopify: 'Shopify', woocommerce: 'WooCommerce' };
const Note = ({ err, msg }) => (err || msg ? <div role={err ? 'alert' : 'status'} style={{ padding: '10px 14px', borderRadius: 8, marginBottom: 14, fontSize: 14, background: err ? '#FEF2F2' : '#F0FDF4', color: err ? '#B91C1C' : '#166534' }}>{err || msg}</div> : null);
const Tick = ({ on, onChange, children }) => <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, color: C.text, margin: '10px 0', cursor: 'pointer' }}><input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0 }} /><span>{children}</span></label>;

/* ================= orders ================= */
function Order({ o, can, onChanged, navigate, labels }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [track, setTrack] = useState(null);
  const run = async (fn) => { setBusy(true); setErr(''); try { const r = await fn(); if (r.message && !['sent', 'off'].includes(r.message.status)) setErr(`Saved, but the customer was not told. ${r.message.note || ''}`); refreshNavCounts(); await onChanged(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const change = (d) => run(() => api.shop.updateOrder(o.id, d)); const [payText, fg, bg] = PAY[o.payment]; const open = !['cancelled', 'delivered'].includes(o.status);
  const paid = () => window.confirm(`Did you see ${money(o.amount, o.currency)} for order ${o.orderId} arrive in your account?`) && change({ payment: 'paid' });
  return (
    <article style={{ ...card, borderColor: o.payment === 'claimed' ? '#FCA5A5' : C.border }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <b style={{ fontSize: 15 }}>{o.orderId}</b>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: fg, background: bg, padding: '3px 9px', borderRadius: 20 }}>{payText}</span>
        <span style={{ fontSize: 13, color: C.textSecondary }}>{STATUS[o.status]}</span>
        <b style={{ marginLeft: 'auto', fontSize: 16 }}>{money(o.amount, o.currency)}</b>
      </div>
      <div style={{ fontSize: 13.5, color: C.textSecondary, margin: '6px 0 8px' }}>{[o.name, o.phone && `+${o.phone}`, SOURCE[o.source] || o.source, new Date(o.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · ')}</div>
      {o.items.map((i, n) => <div key={n} style={{ fontSize: 14 }}>{i.qty} x {i.name}{i.price != null ? `, ${money(i.price * i.qty, o.currency)}` : ''}</div>)}
      {o.address && <div style={{ fontSize: 13.5, marginTop: 8, whiteSpace: 'pre-wrap' }}><b>Deliver to:</b> {o.address}</div>}
      {o.source === 'page' && o.payment === 'unpaid' && <p style={{ ...small, color: '#92400E', margin: '8px 0 0' }}>These prices came from the web page. Check the total before you send the QR.</p>}
      {!o.phone && <p style={{ ...small, margin: '8px 0 0' }}>No WhatsApp number came with this order, so no message is sent.</p>}
      {err && <p role="alert" style={{ color: '#B91C1C', fontSize: 13.5, margin: '8px 0 0' }}>{err}</p>}
      {can && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        {['unpaid', 'claimed'].includes(o.payment) && open && <button disabled={busy} style={btn(o.payment === 'claimed', busy)} onClick={paid}>Payment received</button>}
        {o.payment === 'claimed' && <button disabled={busy} style={btn(false, busy)} onClick={() => change({ payment: 'unpaid' })}>Not received</button>}
        {o.payment === 'unpaid' && open && o.phone && <button disabled={busy} style={btn(false, busy)} onClick={() => run(() => api.shop.send(o.id, 'payment_request'))}>Send payment QR</button>}
        {open && o.status !== 'shipped' && <button disabled={busy} style={btn(o.payment === 'paid', busy)} onClick={() => setTrack(track === null ? '' : null)}>Mark as shipped</button>}
        {o.status === 'shipped' && <button disabled={busy} style={btn(true, busy)} onClick={() => change({ status: 'delivered' })}>Mark as delivered</button>}
        {open && <button disabled={busy} style={btn(false, busy)} onClick={() => window.confirm(`Cancel order ${o.orderId}? The customer is told.`) && change({ status: 'cancelled' })}>Cancel order</button>}
        {o.proofMessageId && <a href={`/api/media/${encodeURIComponent(o.proofMessageId)}?businessId=${getBusinessId() || ''}`} target="_blank" rel="noreferrer" style={{ ...btn(false), textDecoration: 'none' }}>Payment screenshot</a>}
        {o.phone && o.waNumber && <button style={btn(false)} onClick={() => navigate('chats', o.waNumber, o.phone)}><MessageSquare size={14} /> Chat</button>}
      </div>}
      {track !== null && <div style={{ ...row, marginTop: 12 }}><label style={label}>Tracking link (optional)<input value={track} onChange={e => setTrack(e.target.value)} placeholder="https://" style={field} /></label>
        <button disabled={busy} style={btn(true, busy)} onClick={() => change({ status: 'shipped', ...(track.trim() ? { tracking_url: track.trim() } : {}) }).then(() => setTrack(null))}>Save and tell the customer</button></div>}
      {o.messages.length > 0 && <div style={{ marginTop: 12, fontSize: 13, color: C.textSecondary }}>{o.messages.map(m => <div key={m.event} style={{ color: ['failed', 'skipped'].includes(m.status) ? '#B91C1C' : C.textSecondary }}>{labels[m.event] || m.event}: {m.status === 'sent' ? 'sent' : m.status === 'sending' ? 'sending' : `not sent. ${m.note || ''}`}</div>)}</div>}
    </article>
  );
}
const LABELS = { order_received: 'Order message', payment_request: 'Payment QR', payment_received: 'Payment received message', shipped: 'Shipped message', delivered: 'Delivered message', cancelled: 'Cancelled message', cart_reminder: 'Cart reminder' };

function NewOrder({ onDone, onClose }) {
  const [d, setD] = useState({ phone: '', name: '', what: '', amount: '', address: '' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  const save = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { const r = await api.shop.addOrder({ ...d, items: d.what.split('\n').map(s => s.trim()).filter(Boolean).map(s => { const m = /^(\d+)\s*x\s+(.+)$/i.exec(s); return m ? { qty: Number(m[1]), name: m[2] } : { name: s, qty: 1 }; }) }); onDone(r); } catch (x) { setErr(x.message); setBusy(false); } };
  return <form onSubmit={save} style={card}><h2 style={h2}>New order</h2><p style={small}>For a customer who ordered in the chat or by phone. The payment QR is sent to them.</p><Note err={err} />
    <div style={row}><label style={label}>WhatsApp number<input required inputMode="tel" value={d.phone} onChange={set('phone')} placeholder="98765 43210" style={field} /></label><label style={label}>Name<input value={d.name} onChange={set('name')} style={field} /></label><label style={label}>Total (₹)<input required type="number" min="1" step="0.01" value={d.amount} onChange={set('amount')} style={field} /></label></div>
    <div style={{ ...row, margin: '12px 0' }}><label style={label}>What they ordered, one on each line<textarea required rows={3} value={d.what} onChange={set('what')} placeholder="1 x Brown bag" style={field} /></label><label style={label}>Delivery address (optional)<textarea rows={3} value={d.address} onChange={set('address')} style={field} /></label></div>
    <div style={{ display: 'flex', gap: 8 }}><button disabled={busy} style={btn(true, busy)}>{busy ? 'Saving…' : 'Save and send'}</button><button type="button" style={btn(false)} onClick={onClose}>Close</button></div></form>;
}

function Orders({ can, navigate }) {
  const [show, setShow] = useState(''); const [q, setQ] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(1); const [data, setData] = useState(null); const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [adding, setAdding] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setSearch(q.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  const load = useCallback(() => api.shop.orders({ show, q: search, page }).then(d => { setData(d); setErr(''); }).catch(e => setErr(e.message)), [show, search, page]);
  useEffect(() => { load(); const t = setInterval(() => document.visibilityState === 'visible' && load(), 20000); return () => clearInterval(t); }, [load]);
  const n = data?.counts || {}; const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return <>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
      {[['', 'All', n.all], ['check', 'Check payment', n.check], ['unpaid', 'Not paid', n.unpaid], ['send', 'To send', n.send]].map(([k, t, c]) => <button key={k} aria-pressed={show === k} onClick={() => { setShow(k); setPage(1); }} style={{ ...btn(false), borderColor: show === k ? C.primary : C.border, color: show === k ? C.primary : C.text }}>{t} {c ?? ''}</button>)}
      <label style={{ ...field, marginTop: 0, width: 'auto', flex: '1 1 200px', maxWidth: 320, display: 'flex', alignItems: 'center', gap: 8 }}><Search size={14} /><input aria-label="Search orders" value={q} onChange={e => setQ(e.target.value)} placeholder="Order, name or phone" style={{ border: 'none', outline: 'none', background: 'transparent', flex: 1, minWidth: 0, fontSize: 14, fontFamily: FONT, color: C.text }} /></label>
      {can && !adding && <button style={btn(true)} onClick={() => { setAdding(true); setMsg(''); }}><Plus size={15} /> New order</button>}
    </div>
    {data && n.paid30 > 0 && <p style={small}>Paid in the last 30 days: <b style={{ color: C.text }}>{money(n.paid30)}</b></p>}
    <Note err={err} msg={msg} />
    {adding && <NewOrder onClose={() => setAdding(false)} onDone={(r) => { setAdding(false); setMsg(r.message?.status === 'sent' ? 'Order saved and sent to the customer.' : `Order saved. The customer was not told. ${r.message?.note || ''}`); load(); }} />}
    {!data && !err ? <p style={small}>Loading…</p> : data?.orders.length === 0 ? <div style={{ ...card, textAlign: 'center', padding: 36 }}><b>{show || search ? 'No orders here' : 'No orders yet'}</b>{!show && !search && <p style={{ ...small, margin: '6px 0 0' }}>Orders from the chat, your website and your team appear here.</p>}</div>
      : data?.orders.map(o => <Order key={o.id} o={o} can={can} onChanged={load} navigate={navigate} labels={LABELS} />)}
    {pages > 1 && <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5 }}><button disabled={page <= 1} style={btn(false, page <= 1)} onClick={() => setPage(page - 1)}>Back</button>Page {page} of {pages}<button disabled={page >= pages} style={btn(false, page >= pages)} onClick={() => setPage(page + 1)}>Next</button></div>}
  </>;
}

/* ================= products ================= */
const EMPTY = { name: '', price: '', description: '', imageUrl: '', pageUrl: '', inStock: true };
function Products({ can }) {
  const [list, setList] = useState(null); const [edit, setEdit] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const load = () => api.shop.products().then(r => setList(r.products)).catch(e => setErr(e.message)); useEffect(() => { load(); }, []);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); await load(); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value });
  return <>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}><p style={{ ...small, margin: 0, flex: '1 1 260px' }}>Customers see these in the chat, choose with buttons, and order.</p>{can && !edit && <button style={btn(true)} onClick={() => setEdit(EMPTY)}><Plus size={15} /> Add product</button>}</div>
    <Note err={err} />
    {edit && <form style={card} onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.shop.saveProduct(edit))) setEdit(null); }}><h2 style={{ ...h2, marginBottom: 12 }}>{edit.id ? 'Change product' : 'New product'}</h2>
      <div style={row}><label style={{ ...label, flex: '2 1 260px' }}>Name<input required maxLength={80} value={edit.name} onChange={set('name')} style={field} /></label><label style={{ ...label, flex: '1 1 120px' }}>Price (₹)<input required type="number" min="0" step="0.01" value={edit.price} onChange={set('price')} style={field} /></label></div>
      <label style={{ ...label, marginTop: 12 }}>Details (optional)<textarea rows={3} maxLength={500} value={edit.description || ''} onChange={set('description')} placeholder="Size, colour, material" style={field} /></label>
      <div style={{ ...row, marginTop: 12 }}><label style={label}>Photo link (optional)<input value={edit.imageUrl || ''} onChange={set('imageUrl')} placeholder="https://…/bag.jpg" style={field} /></label><label style={label}>Page on your website (optional)<input value={edit.pageUrl || ''} onChange={set('pageUrl')} placeholder="https://" style={field} /></label></div>
      <p style={{ ...small, margin: '8px 0 0' }}>The photo link must open a JPG or PNG photo, for example from your website.</p>
      <Tick on={edit.inStock} onChange={v => setEdit({ ...edit, inStock: v })}>In stock. Customers see only products in stock.</Tick>
      <div style={{ display: 'flex', gap: 8 }}><button disabled={busy} style={btn(true, busy)}>{busy ? 'Saving…' : 'Save'}</button><button type="button" style={btn(false)} onClick={() => setEdit(null)}>Close</button></div></form>}
    {!list ? <p style={small}>Loading…</p> : !list.length && !edit ? <div style={{ ...card, textAlign: 'center', padding: 36 }}><b>No products yet</b><p style={{ ...small, margin: '6px 0 0' }}>Add your first product to show it in the chat.</p></div>
      : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 14 }}>{list.map(p => <div key={p.id} style={{ ...card, margin: 0, padding: 0, overflow: 'hidden', opacity: p.inStock ? 1 : 0.65, display: 'flex', flexDirection: 'column' }}>
        {p.imageUrl ? <img src={p.imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" style={{ width: '100%', height: 150, objectFit: 'cover', background: C.surfaceAlt }} /> : <div style={{ height: 150, display: 'grid', placeItems: 'center', background: C.surfaceAlt, color: C.textMuted }}><Package size={30} /></div>}
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}><b style={{ fontSize: 14.5, overflowWrap: 'anywhere' }}>{p.name}</b><span style={{ fontSize: 15 }}>{money(p.price)}</span>{!p.inStock && <span style={{ fontSize: 13, color: '#92400E' }}>Out of stock</span>}
          {can && <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 10 }}><button style={btn(false)} onClick={() => { setEdit(p); window.scrollTo?.(0, 0); }}>Change</button><button disabled={busy} style={btn(false, busy)} onClick={() => window.confirm(`Delete ${p.name}?`) && run(() => api.shop.removeProduct(p.id))}>Delete</button></div>}</div></div>)}</div>}
  </>;
}

/* ================= settings ================= */
const varsIn = (t) => [...new Set([...(t?.body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
const READY = { shop_order_received: ['first_name', 'order_id', 'amount'], shop_payment_due: ['first_name', 'order_id', 'amount', 'link'], shop_payment_received: ['first_name', 'amount', 'order_id'], shop_order_shipped: ['first_name', 'order_id'], shop_order_delivered: ['first_name', 'order_id'], shop_cart_reminder: ['first_name', 'shop', 'items'] };
function useSave(s, setS) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const save = async (data) => { setBusy(true); setErr(''); setMsg(''); try { setS(await api.shop.save(data)); setMsg('Saved'); return true; } catch (e) { setErr(e.message); return false; } finally { setBusy(false); } };
  return { busy, err, msg, save, setErr };
}
function Setup({ s, setS }) {
  const [d, setD] = useState(s); const { busy, err, msg, save } = useSave(s, setS); const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  return <form onSubmit={e => { e.preventDefault(); const { shopName, siteUrl, countryCode, upiId, upiName, autoQr, askAddress } = d; if (upiId !== s.upiId && s.upiId && !window.confirm(`Change the UPI ID to ${upiId || 'nothing'}? New payments go there.`)) return; save({ shopName, siteUrl, countryCode, upiId, upiName, autoQr, askAddress }); }}>
    <section style={card}><h2 style={{ ...h2, marginBottom: 12 }}>Your shop</h2><div style={row}><label style={label}>Shop name<input maxLength={60} value={d.shopName} onChange={set('shopName')} style={field} /></label><label style={label}>Website (optional)<input value={d.siteUrl} onChange={set('siteUrl')} placeholder="https://yourshop.com" style={field} /></label><label style={{ ...label, flex: '0 1 130px' }}>Country code<input inputMode="numeric" value={d.countryCode} onChange={set('countryCode')} style={field} /></label></div>
      <Tick on={d.askAddress} onChange={v => setD({ ...d, askAddress: v })}>Ask for the delivery address when someone orders in the chat</Tick></section>
    <section style={card}><h2 style={h2}>Payment</h2><p style={small}>Customers get a QR with the exact total. The money goes straight to your UPI ID. Rarevo cannot see your bank account, so check the money yourself and press Payment received.</p>
      <div style={row}><label style={label}>UPI ID<input value={d.upiId} onChange={set('upiId')} placeholder="name@bank" autoCapitalize="none" spellCheck={false} style={field} /></label><label style={label}>Name on the UPI account<input maxLength={60} value={d.upiName} onChange={set('upiName')} style={field} /></label></div>
      <Tick on={d.autoQr} onChange={v => setD({ ...d, autoQr: v })}>Send the QR by itself when an unpaid order arrives</Tick></section>
    <Note err={err} msg={msg} /><button disabled={busy} style={btn(true, busy)}>{busy ? 'Saving…' : 'Save'}</button></form>;
}
function Messages({ s, setS, navigate }) {
  const [m, setM] = useState(s.messages); const [o, setO] = useState({ offersOn: s.offersOn, offerTemplateId: s.offerTemplateId || '', cartMinutes: s.cartMinutes }); const { busy, err, msg, save } = useSave(s, setS);
  const set = (key, patch) => setM(m.map(x => (x.key === key ? { ...x, ...patch } : x)));
  const pick = (x, id) => { const t = s.templates.find(y => y.id === Number(id)); set(x.key, { templateId: t?.id || null, vars: t ? varsIn(t).map((_, i) => READY[t.name]?.[i] || 'first_name') : [] }); };
  return <>
    <p style={small}>Your own words are used when the customer wrote in the last 24 hours. After that WhatsApp allows only a template Meta approved, and Meta charges for it. <button style={{ border: 'none', background: 'none', color: C.primary, textDecoration: 'underline', cursor: 'pointer', padding: 0, font: 'inherit' }} onClick={() => navigate('template-builder')}>Ready-made shop templates</button> are on the Templates page.</p>
    {m.map(x => { const t = s.templates.find(y => y.id === x.templateId); return <section key={x.key} style={card}><Tick on={x.on} onChange={v => set(x.key, { on: v })}><b>{x.label}</b><br /><span style={{ fontSize: 13, color: C.textSecondary }}>{x.help}</span></Tick>
      {x.on && <><label style={label}>Message<textarea rows={4} maxLength={600} value={x.text} onChange={e => set(x.key, { text: e.target.value })} style={field} /></label>
        <div style={{ ...row, marginTop: 10 }}><label style={label}>Template after 24 hours<select value={x.templateId || ''} onChange={e => pick(x, e.target.value)} style={field}><option value="">None: do not send</option>{s.templates.map(y => <option key={y.id} value={y.id}>{y.name}</option>)}</select></label>
          {varsIn(t).map((n, i) => <label key={n} style={{ ...label, flex: '1 1 150px' }}>{`{{${n}}}`}<select value={x.vars[i] || 'first_name'} onChange={e => set(x.key, { vars: varsIn(t).map((_, k) => (k === i ? e.target.value : x.vars[k] || 'first_name')) })} style={field}>{Object.entries(s.fields).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>)}</div>
        {t && <p style={{ ...small, margin: '8px 0 0' }}>{t.body}</p>}</>}
      {x.key === 'cart_reminder' && x.on && <label style={{ ...label, marginTop: 10, maxWidth: 260 }}>Send after<select value={o.cartMinutes} onChange={e => setO({ ...o, cartMinutes: Number(e.target.value) })} style={field}>{[...new Set([30, 60, 180, 720, 1200, o.cartMinutes])].sort((a, b) => a - b).map(v => <option key={v} value={v}>{v < 60 ? `${v} minutes` : `${Math.round(v / 6) / 10} hour${v === 60 ? '' : 's'}`}</option>)}</select></label>}
    </section>; })}
    <p style={small}>You can use {Object.keys(s.fields).filter(k => k !== 'link').map(k => `{{${k}}}`).join(' ')} in your message.</p>
    <section style={card}><Tick on={o.offersOn} onChange={v => setO({ ...o, offersOn: v })}><b>Offers from your website</b><br /><span style={{ fontSize: 13, color: C.textSecondary }}>Your website may send an offer to your own customers. Meta charges for each one. Nobody gets more than one a day, and people who said STOP get none.</span></Tick>
      {o.offersOn && <label style={{ ...label, maxWidth: 360 }}>Offer template<select value={o.offerTemplateId} onChange={e => setO({ ...o, offerTemplateId: e.target.value })} style={field}><option value="">Choose</option>{s.templates.filter(t => t.category === 'MARKETING').map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}</section>
    <Note err={err} msg={msg} /><button disabled={busy} style={btn(true, busy)} onClick={() => save({ messages: m, ...o, offerTemplateId: o.offerTemplateId || null })}>{busy ? 'Saving…' : 'Save'}</button></>;
}
function Code({ text, name }) {
  const [ok, setOk] = useState(false);
  return <div style={{ position: 'relative', margin: '8px 0 12px' }}><pre style={{ margin: 0, padding: '12px 88px 12px 12px', background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: MONO, fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: C.text }}>{text}</pre>
    <button type="button" aria-label={`Copy ${name}`} style={{ ...btn(false), position: 'absolute', top: 6, right: 6, minHeight: 32 }} onClick={() => navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}>{ok ? <Check size={14} /> : <Copy size={14} />}{ok ? 'Copied' : 'Copy'}</button></div>;
}
function Connect({ s, setS }) {
  const [way, setWay] = useState('page'); const [secret, setSecret] = useState(null); const [cb, setCb] = useState(s.callbackUrl); const [shopify, setShopify] = useState(''); const { busy, err, msg, save, setErr } = useSave(s, setS);
  const make = async (kind, warn) => { if (warn && !window.confirm(warn)) return; setErr(''); try { const r = await api.shop.secret(kind); setSecret({ kind, value: r.secret }); setS(await api.shop.settings()); } catch (e) { setErr(e.message); } };
  const Shown = ({ kind }) => (secret?.kind === kind ? <><p style={{ ...small, color: '#92400E', margin: '8px 0 0' }}>Copy it now. It is shown only once.</p><Code text={secret.value} name="secret" /></> : null);
  return <>
    <Note err={err} msg={msg} />
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>{[['page', 'Any website'], ['shopify', 'Shopify'], ['woo', 'WooCommerce'], ['api', 'Your own backend']].map(([k, t]) => <button key={k} aria-pressed={way === k} onClick={() => setWay(k)} style={{ ...btn(false), borderColor: way === k ? C.primary : C.border, color: way === k ? C.primary : C.text }}>{t}</button>)}</div>
    {way === 'page' && <section style={card}><h2 style={h2}>Order on WhatsApp button</h2><p style={small}>For a website without its own checkout. {s.siteUrl ? `It works on ${s.siteUrl}` : 'First type your website in Set up.'}</p>
      <b style={{ fontSize: 14 }}>1. Add this once, before the end of the page</b><Code text={s.script} name="script" /><b style={{ fontSize: 14 }}>2. Add a button to each product</b><Code text={'<button data-wa-add="Brown bag" data-wa-price="999">Add to cart</button>'} name="product button" /><p style={{ ...small, margin: 0 }}>The customer taps Order on WhatsApp, and the order opens in your chat. Your team checks the total and sends the QR.</p></section>}
    {way === 'shopify' && <section style={card}><h2 style={h2}>Shopify {s.shopify && <span style={{ color: '#166534', fontSize: 13 }}>Connected</span>}</h2><ol style={{ ...small, paddingLeft: 20 }}><li>In Shopify open Settings, Notifications, Webhooks.</li><li>Create a webhook in JSON for each of these: Order creation, Order update, Checkout creation.</li><li>Use this address for all of them:</li></ol><Code text={s.shopifyUrl} name="Shopify address" />
      <div style={row}><label style={label}>Signing secret shown by Shopify<input type="password" autoComplete="off" value={shopify} onChange={e => setShopify(e.target.value)} placeholder={s.shopify ? 'Saved. Paste a new one to replace it' : ''} style={field} /></label><button disabled={busy || !shopify.trim()} style={btn(true, busy || !shopify.trim())} onClick={async () => { if (await save({ shopifySecret: shopify })) setShopify(''); }}>Save</button></div></section>}
    {way === 'woo' && <section style={card}><h2 style={h2}>WooCommerce {s.woo && <span style={{ color: '#166534', fontSize: 13 }}>Secret created</span>}</h2><ol style={{ ...small, paddingLeft: 20 }}><li>In WordPress open WooCommerce, Settings, Advanced, Webhooks.</li><li>Add two webhooks, both Active: Order created, and Order updated.</li><li>Paste this address and the secret in both.</li></ol><Code text={s.wooUrl} name="WooCommerce address" /><button style={btn(!s.woo)} onClick={() => make('woo', s.woo && 'Make a new secret? The old one stops working.')}>{s.woo ? 'Make a new secret' : 'Create secret'}</button><Shown kind="woo" /></section>}
    {way === 'api' && <><section style={card}><h2 style={h2}>Private key</h2><p style={small}>Keep the key on your server only, never in a web page or app.{s.key && ` The key ends in ${s.key.last4}. ${s.key.usedAt ? `Last used ${new Date(s.key.usedAt).toLocaleString('en-IN')}.` : 'Not used yet.'}`}</p>
      <div style={{ display: 'flex', gap: 8 }}><button style={btn(!s.key)} onClick={() => make('key', s.key && 'Make a new key? The old key stops working at once.')}>{s.key ? 'Make a new key' : 'Create key'}</button>{s.key && <button style={btn(false)} onClick={async () => { if (window.confirm('Delete the key? Your website cannot send orders any more.')) { await api.shop.removeKey(); setS(await api.shop.settings()); setSecret(null); } }}>Delete key</button>}</div><Shown kind="key" />
      <h2 style={{ ...h2, marginTop: 18 }}>Send an order</h2><p style={{ ...small, margin: 0 }}>Send the same order_id again when something changes. The customer gets each message once.</p>
      <Code name="order example" text={`POST ${s.api}/orders\nAuthorization: Bearer YOUR_KEY\nContent-Type: application/json\n\n{\n  "order_id": "1024",\n  "phone": "919876543210",\n  "name": "Asha",\n  "amount": 1998,\n  "items": [{ "name": "Brown bag", "qty": 2, "price": 999 }],\n  "status": "new",\n  "payment": "unpaid"\n}`} />
      <div style={{ overflowX: 'auto' }}><table style={{ fontSize: 13.5, borderCollapse: 'collapse', width: '100%' }}><tbody>{[['status', 'cart, new, confirmed, packed, shipped, delivered, cancelled'], ['payment', 'unpaid, paid, cod, refunded'], ['payment_url', 'Your own payment page. Used in place of the UPI QR'], ['checkout_url, cart_id', 'For an unfinished cart'], ['tracking_url', 'Adds a Track button'], ['ref', 'The wa_ref value from the shop link, in place of phone']].map(([a, b]) => <tr key={a} style={{ borderTop: `1px solid ${C.border}` }}><td style={{ padding: '7px 10px 7px 0', fontFamily: MONO, verticalAlign: 'top' }}>{a}</td><td style={{ padding: '7px 0' }}>{b}</td></tr>)}</tbody></table></div>
      <h2 style={{ ...h2, marginTop: 18 }}>More</h2><Code name="other addresses" text={`GET  ${s.api}/orders/1024\nPOST ${s.api}/links      { "phone": "919876543210", "path": "/bags" }\nPUT  ${s.api}/products   { "products": [{ "sku": "BAG-1", "name": "Brown bag", "price": 999, "image_url": "https://…" }] }\nPOST ${s.api}/offers     { "offer_id": "new-year", "phones": ["919876543210"], "values": { "1": "{{first_name}}", "2": "20% off", "3": "5 Jan" } }`} /></section>
      <section style={card}><h2 style={h2}>Updates to your backend</h2><p style={small}>Rarevo calls this address when an order is placed in the chat, paid, sent or cancelled.</p><div style={row}><label style={label}>Address<input value={cb} onChange={e => setCb(e.target.value)} placeholder="https://yourshop.com/rarevo" style={field} /></label><button disabled={busy} style={btn(true, busy)} onClick={() => save({ callbackUrl: cb })}>Save</button></div>
        {s.callbackError && <p role="alert" style={{ ...small, color: '#B91C1C', margin: '8px 0 0' }}>The last update did not arrive: {s.callbackError}</p>}
        <p style={{ ...small, margin: '12px 0 8px' }}>With a signing secret, each call has X-Rarevo-Signature: sha256 HMAC of the body, so your backend knows it is really Rarevo.</p><button style={btn(false)} onClick={() => make('callback', 'Create a signing secret? An older one stops working.')}>Create signing secret</button><Shown kind="callback" /></section></>}
  </>;
}

const TABS = [['orders', 'Orders'], ['products', 'Products'], ['setup', 'Set up'], ['messages', 'Messages'], ['connect', 'Connect website']];
export default function ShopPage({ navigate, subParts = [], bizActions, isAdmin }) {
  const can = (a) => isAdmin || bizActions.includes(a); const tabs = TABS.filter(([k]) => ['orders', 'products'].includes(k) || can('settings.edit'));
  const tab = tabs.some(([k]) => k === subParts[0]) ? subParts[0] : 'orders'; const [s, setS] = useState(null); const [err, setErr] = useState('');
  const needs = !['orders', 'products'].includes(tab); useEffect(() => { if (needs && !s) api.shop.settings().then(setS).catch(e => setErr(e.message)); }, [needs, s]);
  return <div style={{ padding: 'clamp(16px, 3vw, 24px)', fontFamily: FONT, color: C.text, overflowY: 'auto', height: '100%', boxSizing: 'border-box', width: '100%' }}><div style={{ maxWidth: 1000 }}>
    <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 14px' }}>Shop</h1>
    <nav aria-label="Shop" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', borderBottom: `1px solid ${C.border}`, marginBottom: 18 }}>{tabs.map(([k, t]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => navigate('shop', k)} style={{ border: 'none', background: 'none', padding: '10px 12px', fontSize: 14, fontWeight: 700, fontFamily: FONT, cursor: 'pointer', color: tab === k ? C.primary : C.textSecondary, borderBottom: `2px solid ${tab === k ? C.primary : 'transparent'}`, marginBottom: -1 }}>{t}</button>)}</nav>
    {tab === 'orders' ? <Orders can={can('customers.edit')} navigate={navigate} /> : tab === 'products' ? <Products can={can('customers.edit')} /> : err ? <Note err={err} /> : !s ? <p style={small}>Loading…</p>
      : <Fragment key={tab}>{tab === 'setup' ? <Setup s={s} setS={setS} /> : tab === 'messages' ? <Messages s={s} setS={setS} navigate={navigate} /> : <Connect s={s} setS={setS} />}</Fragment>}
  </div></div>;
}
