// Shop: links to the business's website, orders from any website or backend, UPI payment QR, order messages, offers.
// Everything runs inside one business. Rules without a database are in shopRules.js.
const crypto = require('crypto');
const pool = require('../db');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { approved } = require('../features');
const { decrypt } = require('../util/crypto');
const R = require('./shopRules');

const id = (n) => crypto.randomBytes(n).toString('base64url');
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const base = () => { const b = String(process.env.APP_URL || process.env.PUBLIC_BASE_URL || process.env.CORS_ORIGIN || '').split(',')[0].trim().replace(/\/+$/, ''); return /^https?:\/\//.test(b) ? b : ''; };
const payPage = (o) => `${base()}/api/public/shop/pay/${o.pay_token}`;

async function connection() { return (await pool.query('SELECT * FROM coexistence.shop_connections')).rows[0] || null; }
/** The connection when the Super Admin approved Shop for this business AND the business switched it on; otherwise null. */
async function live() {
  const c = await connection(); if (!c?.enabled) return null;
  const { rows: [b] } = await runAsPlatform(() => pool.query('SELECT features, status FROM coexistence.businesses WHERE id = $1 AND deleted_at IS NULL', [c.business_id]));
  return b && b.status === 'active' && approved(b.features, 'shop') ? c : null;
}
async function ensureConnection() {
  await pool.query('INSERT INTO coexistence.shop_connections (public_id) VALUES ($1) ON CONFLICT (business_id) DO NOTHING', [id(12)]);
  return connection();
}
const messageOf = (c, event) => ({ ...R.MESSAGES[event], ...((c?.messages || {})[event] || {}) });
const canUpi = (c, o) => !!(c?.upi_id && base() && o.currency === 'INR' && Number(o.amount) > 0);
const canPay = (c, o) => !!o.payment_url || canUpi(c, o);

/* ---------- shop link ---------- */
async function shopLink({ waNumber, contactNumber, path = '' }) {
  const c = await connection();
  if (!c?.site_url) throw bad('Add the website address on the Shop page first', 409);
  if (!base()) throw bad('The address of Rarevo is not set on the server', 500);
  const token = id(18);
  await pool.query('INSERT INTO coexistence.shop_links (token, wa_number, contact_number, path) VALUES ($1,$2,$3,$4)', [token, waNumber || null, contactNumber, String(path || '').slice(0, 500) || null]);
  return `${base()}/api/public/shop/go/${token}`;
}
/** The page to open, always on the business's own website. */
function targetOf(siteUrl, path, token) {
  const site = new URL(siteUrl); let u = site;
  if (path) { try { const t = new URL(path, site); if (t.origin === site.origin) u = t; } catch { /* keep the home page */ } }
  const out = new URL(u.href); out.searchParams.set('wa_ref', token); return out.href;
}

/* ---------- messages ---------- */
const cta = (text, label, url) => ({ kind: 'interactive', body: text, payload: { interactive: { type: 'cta_url', body: { text }, action: { name: 'cta_url', parameters: { display_text: label.slice(0, 20), url } } } } });
const buttons = (text, list, image) => ({ kind: 'interactive', body: text, payload: { interactive: { type: 'button', ...(image ? { header: { type: 'image', image: { link: image } } } : {}), body: { text: text.slice(0, 1024) }, action: { buttons: list.map(([bid, title]) => ({ type: 'reply', reply: { id: bid, title } })) } } } });
const plain = (text) => ({ kind: 'text', body: text, payload: { body: text } });

function build(c, o, event, text) {
  if (event === 'payment_request') {
    if (o.payment_url) return cta(text, 'Pay now', o.payment_url);
    const body = `${text}\n\nScan the QR, or pay to UPI ID ${c.upi_id}\nOn this phone: ${payPage(o)}`;
    return buttons(body, [[`rvshop:paid:${o.id}`, 'I have paid'], [`rvshop:help:${o.id}`, 'I need help']], `${payPage(o)}/qr.png`);
  }
  if (event === 'shipped' && o.tracking_url) return cta(text, 'Track order', o.tracking_url);
  if (event === 'cart_reminder' && o.source === 'chat') return buttons(text, [[`rvshop:done:${o.id}`, 'Order now'], ['rvshop:more:0', 'See products']]);
  if (event === 'cart_reminder' && (o.checkout_url || c.site_url)) return cta(text, 'Finish order', o.checkout_url || c.site_url);
  return plain(text);
}
function values(c, o, event) {
  const name = o.name || ''; const link = event === 'payment_request' ? (o.payment_url || payPage(o)) : event === 'shipped' ? o.tracking_url : event === 'cart_reminder' ? o.checkout_url : null;
  return { name, first_name: name.split(' ')[0] || '', order_id: o.external_id, amount: R.money(o.amount, o.currency), items: R.itemsText(o.items, o.currency), shop: c.shop_name || 'our shop', link: link || c.site_url || '' };
}

async function windowOpen(account, phone) {
  const s = await require('./messageSender').secondsSinceLastIncoming({ accountPhoneNumberId: account.phoneNumberId, contactNumber: phone });
  return s != null && s < 86400 - 60;
}
async function dispatch(account, phone, m, sentByUserId = null) {
  const S = require('./messageSender');
  const localId = await S.insertPendingRow({ account, toNumber: phone, messageType: m.kind, messageBody: m.body, sentByUserId });
  await require('../queue/sendQueue').enqueueSend({ kind: m.kind, accountId: account.id, to: phone, localMessageId: localId, payload: m.payload });
  return localId;
}
async function templateMessage(templateId, vals) {
  const { rows: [t] } = await pool.query(`SELECT * FROM coexistence.message_templates WHERE id = $1 AND status = 'APPROVED'`, [templateId || 0]);
  if (!t) return null;
  const T = require('./templateComponents');
  // Meta does not accept an empty value or a line break inside a template value.
  const clean = Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, String(v ?? '').replace(/\s*\n+\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 600) || '-']));
  return { kind: 'template', accountId: t.whatsapp_account_id, body: T.resolveTemplateText(t.body, clean, {}, {}), payload: { name: t.name, languageCode: t.language || 'en', components: T.buildTemplateComponents({ template: t, values: clean }) } };
}

/** Tell the customer about one step of an order, once. force = a team member pressed the button. */
async function sendEvent(order, event, { force = false, userId = null } = {}) {
  const c = await connection(); const m = messageOf(c, event); const ref = `order:${order.id}`;
  if (!c || !order.contact_number || (!m.on && !force)) return { status: 'off' };
  if (event === 'payment_request' && !canPay(c, order)) return { status: 'skipped', note: 'Add a UPI ID and an amount in rupees first' };
  // The row is taken before sending, so two notices at the same moment send one message.
  const { rows: [row] } = await pool.query(
    `INSERT INTO coexistence.shop_messages (ref, event, contact_number) VALUES ($1,$2,$3)
     ON CONFLICT (business_id, ref, event) DO UPDATE SET status = 'sending', note = NULL, created_at = NOW()
       WHERE shop_messages.status IN ('skipped','failed') OR ($4 AND shop_messages.created_at < NOW() - INTERVAL '20 seconds') RETURNING id`, [ref, event, order.contact_number, force]);
  if (!row) return { status: 'already' };
  const done = async (status, note = null, localId = null) => { await pool.query('UPDATE coexistence.shop_messages SET status = $2, note = $3, local_message_id = $4 WHERE id = $1', [row.id, status, note, localId]); return { status, note }; };
  try {
    const { rows: out } = await pool.query('SELECT 1 FROM coexistence.contacts WHERE contact_number = $1 AND opted_out LIMIT 1', [order.contact_number]);
    if (out.length) return await done('skipped', 'This customer asked for no more messages (STOP)');
    const S = require('./messageSender'); const vals = values(c, order, event);
    let { account, error } = await S.resolveAccount(order.wa_number ? { fromPhoneNumber: order.wa_number } : {});
    if (error) return await done('failed', error);
    if (await windowOpen(account, order.contact_number)) {
      return await done('sent', null, await dispatch(account, order.contact_number, build(c, order, event, R.fill(m.text, vals)), userId));
    }
    const mapped = Object.fromEntries((m.vars || []).map((f, i) => [String(i + 1), vals[f] || (/name/.test(f) ? 'customer' : '-')]));
    const t = await templateMessage(m.templateId, mapped);
    if (!t) return await done('skipped', 'The customer has not written in the last 24 hours. Choose an approved template for this message');
    if (t.accountId) ({ account, error } = await S.resolveAccount({ accountId: t.accountId }));
    if (error) return await done('failed', error);
    return await done('sent', null, await dispatch(account, order.contact_number, t, userId));
  } catch (e) { console.error('[shop] message:', e.message); return done('failed', String(e.message).slice(0, 300)); }
}

/* ---------- orders ---------- */
function clean(input, c) {
  const p = {}; const has = (k) => input[k] !== undefined && input[k] !== null && input[k] !== '';
  if (has('status')) { p.status = String(input.status).toLowerCase(); if (!R.STATUS.includes(p.status)) throw bad(`status must be one of: ${R.STATUS.join(', ')}`); }
  if (has('payment')) { p.payment = String(input.payment).toLowerCase(); if (!R.PAYMENT.includes(p.payment)) throw bad(`payment must be one of: ${R.PAYMENT.join(', ')}`); }
  if (has('amount')) { const n = Number(input.amount); if (!Number.isFinite(n) || n < 0 || n > 99999999) throw bad('amount must be a number, for example 1499'); p.amount = Math.round(n * 100) / 100; }
  if (has('currency')) { p.currency = String(input.currency).toUpperCase(); if (!/^[A-Z]{3}$/.test(p.currency)) throw bad('currency must have 3 letters, for example INR'); }
  if (has('phone')) { p.contact_number = R.cleanPhone(input.phone, c.country_code); if (!p.contact_number) throw bad('phone is not a valid number, for example 919876543210'); }
  if (has('address')) p.address = String(input.address).trim().slice(0, 500);
  if (has('name')) p.name = String(input.name).replace(/\s+/g, ' ').trim().slice(0, 120);
  if (input.items !== undefined) p.items = R.cleanItems(input.items);
  for (const k of ['payment_url', 'checkout_url', 'tracking_url']) if (has(k)) { p[k] = R.httpsUrl(input[k]); if (!p[k]) throw bad(`${k} must start with https://`); }
  return p;
}

/** Create or update an order. quiet = save only. notifySite = tell the business's own backend (never for its own calls). */
async function saveOrder(input, { source = 'api', quiet = false, notifySite = false, userId = null } = {}) {
  const c = await ensureConnection(); const ext = String(input.order_id ?? '').trim().slice(0, 100);
  if (!ext) throw bad('order_id is required');
  const patch = clean(input, c);
  if (input.ref && /^[\w-]{16,64}$/.test(String(input.ref))) {
    const { rows: [l] } = await pool.query(`SELECT wa_number, contact_number FROM coexistence.shop_links WHERE token = $1 AND created_at > NOW() - INTERVAL '7 days'`, [String(input.ref)]);
    // The number typed at checkout wins: the link may have been passed to someone else.
    if (l && (!patch.contact_number || patch.contact_number === l.contact_number)) { patch.contact_number = l.contact_number; patch.wa_number = l.wa_number; }
  }
  // The chat this customer already has, so the team can open it from the order.
  if (patch.contact_number && !patch.wa_number) {
    const { rows: [k] } = await pool.query('SELECT wa_number FROM coexistence.contacts WHERE contact_number = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1', [patch.contact_number]);
    if (k) patch.wa_number = k.wa_number;
  }
  const db = await pool.connect(); let before; let after;
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`shop:${getBusinessId()}:${ext}`]); // one notice at a time for each order
    before = (await db.query('SELECT * FROM coexistence.shop_orders WHERE external_id = $1', [ext])).rows[0] || null;
    const p = R.merge(before, patch);
    if (before?.contact_number) { delete p.contact_number; delete p.wa_number; } // an order never moves to another customer
    if (p.payment === 'paid') { p.paid_at = new Date(); if (userId) p.paid_by = userId; }
    if (p.items) p.items = JSON.stringify(p.items);
    const cols = Object.keys(p);
    if (!before) {
      const all = { ...p, external_id: ext, source, pay_token: id(24) }; const k = Object.keys(all);
      after = (await db.query(`INSERT INTO coexistence.shop_orders (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, Object.values(all))).rows[0];
    } else after = (await db.query(`UPDATE coexistence.shop_orders SET ${cols.map((k, i) => `${k} = $${i + 2}, `).join('')}updated_at = NOW() WHERE id = $1 RETURNING *`, [before.id, ...Object.values(p)])).rows[0];
    if (input.cart_id && after.status !== 'cart') await db.query(`DELETE FROM coexistence.shop_orders WHERE external_id = $1 AND status = 'cart'`, [String(input.cart_id).slice(0, 100)]);
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }

  // An order from days ago that a shop system sends again is saved without a message.
  const old = !before && input.created_at && Date.now() - new Date(input.created_at).getTime() > 2 * 86400000;
  const payNow = messageOf(c, 'payment_request').on && c.auto_qr && canPay(c, after) && source !== 'page';
  const event = R.eventFor(before, after, { canPay: payNow });
  if (!before && after.status !== 'cart' && !old) await alertTeam(after, 'New order');
  const message = event && !quiet && !old ? { event, ...(await sendEvent(after, event)) } : null;
  if (notifySite) callback(c, after, before);
  return { order: after, created: !before, message };
}

async function alertTeam(o, title) {
  const { notify, ADMIN_ROLES } = require('./notifications');
  await notify({ businessId: getBusinessId(), roles: ADMIN_ROLES, kind: 'shop', severity: 'info', title: `${title}: ${o.external_id}`, body: [o.name, R.money(o.amount, o.currency)].filter(Boolean).join(', ') || null, link: 'shop', dedupeKey: `shop:${title}:${o.id}`, email: false });
}

/** Tell the business's own backend that something changed in Rarevo. Signed, three tries, never blocks the chat. */
async function callback(c, o, before) {
  if (!c.callback_url) return;
  if (before && before.status === o.status && before.payment === o.payment) return;
  const body = JSON.stringify({ event: before ? 'order.updated' : 'order.created', order_id: o.external_id, status: o.status, payment: o.payment, amount: o.amount == null ? null : Number(o.amount), currency: o.currency, phone: o.contact_number, items: o.items, sent_at: new Date().toISOString() });
  const key = c.callback_secret && decrypt(c.callback_secret);
  const headers = { 'Content-Type': 'application/json', ...(key ? { 'X-Rarevo-Signature': `sha256=${crypto.createHmac('sha256', key).update(body).digest('hex')}` } : {}) };
  let error = null;
  for (const wait of [0, 2000, 10000]) {
    if (wait) await new Promise(r => setTimeout(r, wait));
    try {
      await require('../engine/extraNodes').assertPublicUrl(c.callback_url);
      const r = await fetch(c.callback_url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(10000) });
      error = r.ok ? null : `The website answered ${r.status}`; if (r.ok) break;
    } catch (e) { error = String(e.message).slice(0, 200); }
  }
  await pool.query('UPDATE coexistence.shop_connections SET callback_error = $1', [error]).catch(() => {});
}

/* ---------- offers and unfinished carts ---------- */
async function sendOffer({ offerId, phones, values: vals = {} }) {
  const c = await connection();
  if (!c?.offers_on) throw bad('Offers from the website are switched off. Turn them on in Shop, Messages', 403);
  const oid = String(offerId || '').trim().slice(0, 80); if (!oid) throw bad('offer_id is required');
  if (!Array.isArray(phones) || !phones.length || phones.length > 500) throw bad('phones must be a list of 1 to 500 numbers');
  const list = [...new Set(phones.map(p => R.cleanPhone(p, c.country_code)).filter(Boolean))]; const S = require('./messageSender'); const out = { sent: 0, skipped: phones.length - list.length, failed: 0 };
  // Only this business's own customers, never someone who said STOP, and at most one offer a day each.
  const { rows } = await pool.query(
    `SELECT x.phone, (SELECT COALESCE(NULLIF(c.name,''), c.profile_name) FROM coexistence.contacts c WHERE c.contact_number = x.phone ORDER BY c.updated_at DESC NULLS LAST LIMIT 1) AS name FROM unnest($1::text[]) AS x(phone)
      WHERE (EXISTS (SELECT 1 FROM coexistence.chat_history h WHERE h.contact_number = x.phone AND h.direction = 'incoming') OR EXISTS (SELECT 1 FROM coexistence.shop_orders o WHERE o.contact_number = x.phone AND o.status NOT IN ('cart','cancelled')))
        AND NOT EXISTS (SELECT 1 FROM coexistence.contacts c WHERE c.contact_number = x.phone AND c.opted_out)
        AND NOT EXISTS (SELECT 1 FROM coexistence.shop_messages m WHERE m.contact_number = x.phone AND m.event = 'offer' AND m.status IN ('sending','sent') AND m.created_at > NOW() - INTERVAL '1 day')`, [list]);
  out.skipped += list.length - rows.length;
  for (const p of rows) {
    const { rows: [row] } = await pool.query(`INSERT INTO coexistence.shop_messages (ref, event, contact_number) VALUES ($1,'offer',$2) ON CONFLICT (business_id, ref, event) DO NOTHING RETURNING id`, [`offer:${oid}:${p.phone}`, p.phone]);
    if (!row) { out.skipped++; continue; }
    let note = null; let localId = null;
    try {
      const own = Object.fromEntries(Object.entries(vals || {}).filter(([k]) => /^\d{1,2}$/.test(k)).map(([k, v]) => [k, R.fill(v, { name: p.name || 'customer', first_name: String(p.name || 'customer').split(' ')[0] })]));
      const t = await templateMessage(c.offer_template_id, own); if (!t) throw bad('Choose an approved offer template in Shop, Messages', 409);
      const { account, error } = await S.resolveAccount(t.accountId ? { accountId: t.accountId } : {}); if (error) throw bad(error, 409);
      localId = await dispatch(account, p.phone, t); out.sent++;
    } catch (e) { note = String(e.message).slice(0, 300); out.failed++; }
    await pool.query('UPDATE coexistence.shop_messages SET status = $2, note = $3, local_message_id = $4 WHERE id = $1', [row.id, note ? 'failed' : 'sent', note, localId]);
    if (note) out.error = note;
  }
  return out;
}

async function runDue() {
  const c = await live(); if (!c) return 0;
  await pool.query(`DELETE FROM coexistence.shop_orders WHERE status = 'cart' AND updated_at < NOW() - INTERVAL '7 days'`);
  await pool.query(`DELETE FROM coexistence.shop_links WHERE created_at < NOW() - INTERVAL '30 days'`);
  if (!messageOf(c, 'cart_reminder').on) return 0;
  const { rows } = await pool.query(
    `SELECT o.* FROM coexistence.shop_orders o WHERE o.status = 'cart' AND o.contact_number IS NOT NULL AND o.updated_at < NOW() - make_interval(mins => $1) AND o.updated_at > NOW() - INTERVAL '2 days'
        AND NOT EXISTS (SELECT 1 FROM coexistence.shop_orders x WHERE x.contact_number = o.contact_number AND x.status <> 'cart' AND x.created_at >= o.created_at)
        AND NOT EXISTS (SELECT 1 FROM coexistence.shop_messages m WHERE m.contact_number = o.contact_number AND m.event = 'cart_reminder' AND m.created_at > NOW() - INTERVAL '1 day') ORDER BY o.updated_at LIMIT 100`, [c.cart_minutes]);
  const seen = new Set(); let n = 0;
  for (const o of rows) { if (seen.has(o.contact_number)) continue; seen.add(o.contact_number); if ((await sendEvent(o, 'cart_reminder')).status === 'sent') n++; }
  return n;
}

module.exports = { live, cta, plain, buttons, dispatch, alertTeam, connection, ensureConnection, messageOf, canPay, shopLink, targetOf, sendEvent, saveOrder, sendOffer, runDue, callback, payPage, id, bad, base };
