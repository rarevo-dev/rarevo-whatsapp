// Shop: the parts without a database, so they can be tested alone.
const MESSAGES = {
  order_received: { label: 'Order received', on: true, text: 'Thank you {{first_name}}! We have your order {{order_id}}.\n\n{{items}}\n\nTotal: {{amount}}', help: 'When an order arrives' },
  payment_request: { label: 'Payment QR', on: true, text: 'Hi {{first_name}}, your order {{order_id}} is ready for payment.\n\n{{items}}\n\nTotal: {{amount}}', help: 'QR or payment link for an unpaid order' },
  payment_received: { label: 'Payment received', on: true, text: 'We have received your payment of {{amount}} for order {{order_id}}. Thank you {{first_name}}!', help: 'When the payment is confirmed' },
  shipped: { label: 'Shipped', on: true, text: 'Good news {{first_name}}! Your order {{order_id}} is on the way.', help: 'When the order is sent. Adds a Track button when there is a tracking link' },
  delivered: { label: 'Delivered', on: true, text: 'Your order {{order_id}} is delivered. Thank you for shopping with {{shop}}!', help: 'When the order is delivered' },
  cancelled: { label: 'Cancelled', on: true, text: 'Your order {{order_id}} is cancelled. Reply here if you have a question.', help: 'When the order is cancelled' },
  cart_reminder: { label: 'Unfinished cart', on: false, text: 'Hi {{first_name}}, you left something in your cart at {{shop}}:\n\n{{items}}\n\nWould you like to finish your order?', help: 'One reminder for a cart that was not ordered' },
};
const FIELDS = { name: 'Customer name', first_name: 'First name', order_id: 'Order number', amount: 'Total', items: 'Items', shop: 'Shop name', link: 'Link (track, pay or cart)' };
const STATUS = ['cart', 'new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
const PAYMENT = ['unpaid', 'claimed', 'paid', 'cod', 'refunded'];
const digits = (s) => String(s ?? '').replace(/\D/g, '');

/** Any way a website writes a phone number -> digits with the country code, or null. */
function cleanPhone(raw, country = '91') {
  const s = String(raw ?? '').trim(); let d = digits(s);
  if (d.startsWith('00')) d = d.slice(2);
  else if (!s.startsWith('+')) {
    if (d.startsWith('0')) d = d.replace(/^0+/, '');
    if (d.length <= 10) d = country + d;
  }
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}
const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username ? u.href.slice(0, 2000) : null; } catch { return null; } };
const money = (amount, currency = 'INR') => {
  if (amount == null || amount === '') return '';
  try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: Number(amount) % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(Number(amount)); } catch { return `${currency} ${amount}`; }
};
const validUpi = (v) => /^[a-zA-Z0-9._-]{2,100}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(String(v || ''));
function upiLink({ upiId, upiName, amount, orderId }) {
  const q = { pa: upiId, pn: upiName || 'Shop', am: Number(amount).toFixed(2), cu: 'INR', tn: `Order ${orderId}`.slice(0, 50) };
  return `upi://pay?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;
}
const cleanItems = (list) => (Array.isArray(list) ? list : []).slice(0, 50).map(i => ({
  name: String(i?.name ?? i?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 120), qty: Math.min(9999, Math.max(1, parseInt(i?.qty ?? i?.quantity ?? 1, 10) || 1)),
  ...(Number.isFinite(Number(i?.price)) && i?.price !== '' && i?.price != null && Number(i.price) >= 0 ? { price: Math.round(Number(i.price) * 100) / 100 } : {}),
})).filter(i => i.name);
const itemsText = (items, currency) => {
  const l = (items || []).slice(0, 10).map(i => `${i.qty} x ${i.name}${i.price != null ? ` (${money(i.price * i.qty, currency)})` : ''}`);
  if ((items || []).length > 10) l.push(`and ${items.length - 10} more`);
  return l.join('\n');
};
const fill = (text, vals) => String(text || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k) => (k.toLowerCase() in vals ? vals[k.toLowerCase()] : m)).replace(/[ \t]+([!,.])/g, '$1').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1000);

/**
 * What to tell the customer after a change. `before` is null for a new order. At most one message for one change:
 * a new unpaid order gets the payment message, which already lists the order.
 */
function eventFor(before, after, { canPay = false } = {}) {
  if (after.status === 'cart') return null;
  const fresh = !before || before.status === 'cart';
  if (after.status === 'cancelled') return !fresh && before.status !== 'cancelled' ? 'cancelled' : null;
  if (after.status !== before?.status && ['shipped', 'delivered'].includes(after.status)) return after.status;
  if (fresh) return after.payment === 'unpaid' && canPay ? 'payment_request' : 'order_received';
  if (after.payment === 'paid' && before.payment !== 'paid') return 'payment_received';
  return null;
}
/** Websites repeat and reorder their notices: an order never goes back a step, and "paid" is never undone by "unpaid". */
function merge(before, patch) {
  const out = { ...patch };
  if (!before) return out;
  if (out.status && (before.status === 'cancelled' || (out.status !== 'cancelled' && STATUS.indexOf(out.status) < STATUS.indexOf(before.status)))) delete out.status;
  if (out.payment === 'unpaid' || (before.payment === 'refunded') || (before.payment === 'paid' && out.payment !== 'refunded')) delete out.payment;
  return out;
}

/* ---------- shop systems ---------- */
const refIn = (...urls) => { for (const u of urls) { const m = /[?&]wa_ref=([\w-]{16,64})/.exec(String(u || '')); if (m) return m[1]; } return undefined; };
function fromShopify(topic, o = {}) {
  const who = o.customer || {}; const ship = o.shipping_address || o.billing_address || {};
  const base = { phone: o.phone || ship.phone || who.phone || who.default_address?.phone, name: ship.name || [who.first_name, who.last_name].filter(Boolean).join(' '), amount: o.current_total_price ?? o.total_price, currency: o.currency || o.presentment_currency,
    items: (o.line_items || []).map(i => ({ name: i.name || i.title, qty: i.quantity, price: i.price })), created_at: o.created_at,
    ref: (o.note_attributes || []).find(a => a.name === 'wa_ref')?.value || refIn(o.landing_site, o.landing_site_ref) };
  if (/^checkouts\//.test(topic)) return o.completed_at ? null : { ...base, order_id: `cart-${o.token || o.id}`, status: 'cart', checkout_url: o.abandoned_checkout_url };
  if (!/^orders\//.test(topic)) return null;
  const f = (o.fulfillments || []).filter(x => x.status !== 'cancelled').at(-1); const cod = (o.payment_gateway_names || []).some(g => /cash|cod/i.test(g));
  return { ...base, order_id: o.name || String(o.id), cart_id: o.checkout_token ? `cart-${o.checkout_token}` : undefined,
    status: o.cancelled_at ? 'cancelled' : f?.shipment_status === 'delivered' ? 'delivered' : o.fulfillment_status === 'fulfilled' ? 'shipped' : 'new', tracking_url: f?.tracking_url || undefined,
    payment: ({ paid: 'paid', refunded: 'refunded' })[o.financial_status] || (cod ? 'cod' : 'unpaid') };
}
function fromWoo(topic, o = {}) {
  if (!/^order\.(created|updated|restored)$/.test(topic) || !o.id) return null;
  if (['checkout-draft', 'auto-draft', 'trash'].includes(o.status)) return null;
  const b = o.billing || {}; const paid = ['processing', 'completed'].includes(o.status) && o.payment_method !== 'cod';
  return { order_id: `#${o.number || o.id}`, phone: b.phone || o.shipping?.phone, name: [b.first_name, b.last_name].filter(Boolean).join(' '), amount: o.total, currency: o.currency, created_at: o.date_created_gmt ? `${o.date_created_gmt}Z` : undefined,
    items: (o.line_items || []).map(i => ({ name: i.name, qty: i.quantity, price: i.price })), payment_url: o.payment_url || undefined,
    ref: refIn((o.meta_data || []).find(m => m.key === '_wc_order_attribution_session_entry')?.value),
    status: ['cancelled', 'failed'].includes(o.status) ? 'cancelled' : o.status === 'completed' ? 'shipped' : 'new',
    payment: o.status === 'refunded' ? 'refunded' : paid || o.date_paid ? 'paid' : o.payment_method === 'cod' ? 'cod' : 'unpaid' };
}

module.exports = { MESSAGES, FIELDS, STATUS, PAYMENT, digits, cleanPhone, httpsUrl, money, validUpi, upiLink, cleanItems, itemsText, fill, eventFor, merge, fromShopify, fromWoo };
