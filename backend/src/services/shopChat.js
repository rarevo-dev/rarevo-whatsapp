// Shop inside the chat: show products, fill a cart with buttons, ask the address, send the QR, take "I have paid".
const crypto = require('crypto');
const pool = require('../db');
const R = require('./shopRules');
const S = require('./shop');

const PAGE = 9; // WhatsApp shows at most 10 rows in a list; the last one is "More products"
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => `WA-${Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')}`;
const CODE = /\border code:?\s*(WA-[A-Z0-9]{8})\b/i;
const total = (items) => Math.round(items.reduce((n, i) => n + (i.price || 0) * i.qty, 0) * 100) / 100;

async function send(r, m) {
  const { account, error } = await require('./messageSender').resolveAccount({ fromPhoneNumber: r.wa_number });
  if (error) throw new Error(error);
  return S.dispatch(account, r.contact_number, m);
}
const cartOf = async (phone) => (await pool.query(`SELECT * FROM coexistence.shop_orders WHERE contact_number = $1 AND source = 'chat' AND status = 'cart' AND updated_at > NOW() - INTERVAL '2 days' ORDER BY id DESC LIMIT 1`, [phone])).rows[0];
const cartText = (o) => `Your cart:\n${R.itemsText(o.items)}\n\nTotal: ${R.money(o.amount)}`;

async function productList(offset = 0, intro) {
  const { rows } = await pool.query('SELECT id, name, price, description FROM coexistence.shop_products WHERE in_stock ORDER BY position, id LIMIT $1 OFFSET $2', [PAGE + 1, offset]);
  if (!rows.length) return offset ? productList(0, intro) : null;
  const text = intro || 'Here are our products. Tap the button and choose one.';
  const list = rows.slice(0, PAGE).map(p => ({ id: `rvshop:p:${p.id}`, title: p.name.slice(0, 24), description: `${R.money(p.price)}${p.name.length > 24 ? `, ${p.name}` : p.description ? `, ${p.description}` : ''}`.replace(/\s+/g, ' ').slice(0, 72) }));
  if (rows.length > PAGE) list.push({ id: `rvshop:more:${offset + PAGE}`, title: 'More products' });
  return { kind: 'interactive', body: text, payload: { interactive: { type: 'list', body: { text }, action: { button: 'See products', sections: [{ title: 'Products', rows: list }] } } } };
}
const EMPTY = 'Our product list is not ready yet. Please tell us what you need and our team will help you here.';

/** The cart becomes an order: tell the team and the website, then send the payment QR (or a thank you). */
async function finish(c, r, o) {
  const { rows: [done] } = await pool.query(`UPDATE coexistence.shop_orders SET status = 'new', awaiting = NULL, address = COALESCE($2, address), created_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'cart' RETURNING *`, [o.id, o.address || null]);
  if (!done) return;
  await S.alertTeam(done, 'New order'); S.callback(c, done, null);
  await S.sendEvent(done, c.auto_qr && S.messageOf(c, 'payment_request').on && S.canPay(c, done) ? 'payment_request' : 'order_received', { force: true });
}

async function onTap(c, r, action, arg, qty) {
  if (action === 'more') { await send(r, await productList(Math.max(0, Number(arg) || 0)) || S.plain(EMPTY)); return true; }
  if (action === 'p') {
    const { rows: [p] } = await pool.query('SELECT * FROM coexistence.shop_products WHERE id = $1 AND in_stock', [arg]);
    if (!p) { await send(r, await productList(0, 'Sorry, that product is not available now. Please choose another one.') || S.plain(EMPTY)); return true; }
    await send(r, S.buttons([p.name, R.money(p.price), p.description, p.page_url].filter(Boolean).join('\n').slice(0, 1000), [[`rvshop:add:${p.id}:1`, 'Add 1'], [`rvshop:add:${p.id}:2`, 'Add 2'], ['rvshop:more:0', 'Other products']], p.image_url)); return true;
  }
  if (action === 'add') {
    const { rows: [p] } = await pool.query('SELECT * FROM coexistence.shop_products WHERE id = $1 AND in_stock', [arg]);
    if (!p) { await send(r, S.plain('Sorry, that product is not available now.')); return true; }
    let o = await cartOf(r.contact_number); const items = [...(o?.items || [])]; const n = Math.min(99, Math.max(1, Number(qty) || 1));
    const at = items.findIndex(i => i.id === Number(p.id));
    if (at >= 0) items[at] = { ...items[at], qty: Math.min(999, items[at].qty + n), price: Number(p.price) }; // the price always comes from the product list
    else if (items.length < 50) items.push({ id: Number(p.id), name: p.name, qty: n, price: Number(p.price) });
    if (o) ({ rows: [o] } = await pool.query('UPDATE coexistence.shop_orders SET items = $2, amount = $3, awaiting = NULL, updated_at = NOW() WHERE id = $1 RETURNING *', [o.id, JSON.stringify(items), total(items)]));
    else ({ rows: [o] } = await pool.query(
      `INSERT INTO coexistence.shop_orders (external_id, source, status, wa_number, contact_number, name, items, amount, pay_token)
       VALUES ($1,'chat','cart',$2,$3,(SELECT COALESCE(NULLIF(name,''), profile_name) FROM coexistence.contacts WHERE contact_number = $3 AND wa_number = $2),$4,$5,$6) RETURNING *`,
      [newCode(), r.wa_number, r.contact_number, JSON.stringify(items), total(items), S.id(24)]));
    await send(r, S.buttons(cartText(o), [[`rvshop:done:${o.id}`, 'Order now'], ['rvshop:more:0', 'Add more'], [`rvshop:empty:${o.id}`, 'Empty cart']])); return true;
  }
  if (action === 'empty') { await pool.query(`DELETE FROM coexistence.shop_orders WHERE id = $1 AND contact_number = $2 AND status = 'cart'`, [arg, r.contact_number]); await send(r, S.buttons('Your cart is empty.', [['rvshop:more:0', 'See products']])); return true; }

  const { rows: [o] } = await pool.query('SELECT * FROM coexistence.shop_orders WHERE id = $1 AND contact_number = $2', [arg, r.contact_number]);
  if (!o) return false;
  if (action === 'done') {
    if (o.status !== 'cart') { await send(r, S.plain(`We already have your order ${o.external_id}.`)); return true; }
    if (c.ask_address && !o.address) {
      await pool.query(`UPDATE coexistence.shop_orders SET awaiting = 'address', updated_at = NOW() WHERE id = $1`, [o.id]);
      await send(r, S.plain('Please type your full delivery address with PIN code.')); return true;
    }
    await finish(c, r, o); return true;
  }
  if (action === 'help') {
    await require('./chatRequests').openRequest({ waNumber: r.wa_number, contactNumber: r.contact_number, reason: `Needs help paying for order ${o.external_id}`, source: 'automation' });
    await send(r, S.plain('Our team will help you here soon.')); return true;
  }
  if (action === 'paid') {
    if (o.payment === 'paid') { await send(r, S.plain(`Your payment for order ${o.external_id} is already confirmed. Thank you!`)); return true; }
    const { rows: [now] } = await pool.query(`UPDATE coexistence.shop_orders SET payment = 'claimed', updated_at = NOW() WHERE id = $1 AND payment = 'unpaid' AND status <> 'cancelled' RETURNING *`, [o.id]);
    if (now) { await S.alertTeam(now, 'Check payment'); S.callback(c, now, o); await send(r, S.plain(`Thank you! Please send a screenshot of the payment for order ${o.external_id}. Our team will check it and confirm here.`)); }
    return true;
  }
  return false;
}

/** A message from a customer. true = Shop answered, so no automation answers as well. */
async function onInbound(r) {
  const c = await S.live(); if (!c) return false;
  const tap = /^rvshop:([a-z]+):(\d+)(?::(\d+))?$/.exec(String(r.button_id || ''));
  if (tap) return onTap(c, r, tap[1], tap[2], tap[3]);
  const text = String(r.message_body || '').trim(); const code = CODE.exec(text);
  if (code) {
    const ext = code[1].toUpperCase();
    const { rows: [o] } = await pool.query(
      `UPDATE coexistence.shop_orders SET contact_number = $2, wa_number = $3, status = 'new', name = COALESCE(name, (SELECT COALESCE(NULLIF(name,''), profile_name) FROM coexistence.contacts WHERE contact_number = $2 AND wa_number = $3)), updated_at = NOW()
        WHERE external_id = $1 AND source = 'page' AND contact_number IS NULL AND status = 'cart' RETURNING *`, [ext, r.contact_number, r.wa_number]);
    if (!o) return (await pool.query('SELECT 1 FROM coexistence.shop_orders WHERE external_id = $1 AND contact_number = $2', [ext, r.contact_number])).rowCount > 0; // sent twice: stay silent
    await S.alertTeam(o, 'New order'); S.callback(c, o, null);
    // These prices came from a web page, so a person checks the total before the payment QR goes out.
    await S.sendEvent(o, 'order_received'); return true;
  }
  if (r.message_type === 'text' && text) {
    const { rows: [o] } = await pool.query(`SELECT * FROM coexistence.shop_orders WHERE contact_number = $1 AND status = 'cart' AND awaiting = 'address' AND updated_at > NOW() - INTERVAL '1 hour' ORDER BY updated_at DESC LIMIT 1`, [r.contact_number]);
    if (!o || require('./followUps').OPT_OUT.test(text)) return false;
    if (text.length < 12) { await send(r, S.buttons('Please type the full delivery address with PIN code.', [[`rvshop:empty:${o.id}`, 'Cancel order']])); return true; }
    await finish(c, r, { ...o, address: text.slice(0, 500) }); return true;
  }
  if (['image', 'document'].includes(r.message_type) && r.media_url) {
    const { rows: [o] } = await pool.query(
      `UPDATE coexistence.shop_orders SET proof_message_id = $2, updated_at = NOW() WHERE id = (SELECT id FROM coexistence.shop_orders
         WHERE contact_number = $1 AND payment = 'claimed' AND proof_message_id IS NULL AND updated_at > NOW() - INTERVAL '1 day' ORDER BY updated_at DESC LIMIT 1) RETURNING external_id`, [r.contact_number, r.message_id]);
    if (!o) return false;
    await send(r, S.plain(`Got it, thank you. We will confirm your payment for order ${o.external_id} here soon.`)); return true;
  }
  return false;
}

/* The "Shop" block of an automation: products | link | status | pay */
async function executeShopNode(client, executionId, node, context, { logStep, resolveVariables }) {
  const r = { wa_number: context.trigger_data?.wa_number, contact_number: context.contact_number }; const mode = node.shopAction || 'products';
  const end = async (ok, output, error, localId) => { const step = await logStep(client, executionId, node, { shopAction: mode }, output, ok ? 'success' : 'error', error, localId, localId ? 'sending' : undefined); step.__branch = ok ? 'success' : 'error'; return step; };
  try {
    if (!(await S.live())) return await end(false, {}, 'Shop is not switched on for this business');
    const text = node.text ? resolveVariables(String(node.text), context).slice(0, 1000) : '';
    if (mode === 'products') return await end(true, {}, null, await send(r, await productList(0, text) || S.plain(EMPTY)));
    if (mode === 'link') {
      const url = await S.shopLink({ waNumber: r.wa_number, contactNumber: r.contact_number, path: node.path });
      return await end(true, { url }, null, await send(r, S.cta(text || 'Tap below to see our products and order.', String(node.buttonText || 'Open shop'), url)));
    }
    const { rows: [o] } = await pool.query(`SELECT * FROM coexistence.shop_orders WHERE contact_number = $1 AND status <> 'cart' ${mode === 'pay' ? `AND payment IN ('unpaid','claimed') AND status <> 'cancelled'` : ''} ORDER BY created_at DESC LIMIT 1`, [r.contact_number]);
    if (!o) return await end(true, { found: false }, null, await send(r, S.plain(mode === 'pay' ? 'You have no order waiting for payment.' : 'We could not find an order for this number. Please send us your order number.')));
    if (mode === 'pay') {
      const checked = o.source !== 'page' || (await pool.query(`SELECT 1 FROM coexistence.shop_messages WHERE ref = $1 AND event = 'payment_request' AND status = 'sent'`, [`order:${o.id}`])).rowCount;
      if (!checked) return await end(true, { orderId: Number(o.id) }, null, await send(r, S.plain(`We are checking the total of your order ${o.external_id}. We will send the payment QR here soon.`)));
      const s = await S.sendEvent(o, 'payment_request', { force: true }); return await end(['sent', 'already'].includes(s.status), { orderId: Number(o.id), ...s }, s.note);
    }
    const PAY = { unpaid: 'Not paid yet', claimed: 'We are checking your payment', paid: 'Paid', cod: 'Pay on delivery', refunded: 'Refunded' }; const ST = { new: 'Received', confirmed: 'Confirmed', packed: 'Packed', shipped: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled' };
    const status = [`Order ${o.external_id}`, `Status: ${ST[o.status]}`, `Payment: ${PAY[o.payment]}`, o.amount != null && `Total: ${R.money(o.amount, o.currency)}`].filter(Boolean).join('\n');
    return await end(true, { orderId: Number(o.id) }, null, await send(r, o.tracking_url && o.status === 'shipped' ? S.cta(status, 'Track order', o.tracking_url) : S.plain(status)));
  } catch (e) { return end(false, {}, e.message); }
}
module.exports = { onInbound, executeShopNode, newCode };
