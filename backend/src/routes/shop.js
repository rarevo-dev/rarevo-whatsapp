// Shop.
//   adminRouter  (inside a business)            /shop/…  the Shop page and Settings
//   apiRouter    (/api/shop/v1, Bearer key)     POST /orders  GET /orders/:id  POST /links  PUT /products  POST /offers
//   hookRouter   (/api/shop/hook/:id/shopify|woocommerce)   signed by the shop system
//   publicRouter (/api/public/shop, no login)   shop link, payment page and QR, website button
const { Router, json } = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { hashApiKey, encrypt, decrypt } = require('../util/crypto');
const { runInBusiness, runAsPlatform, getBusinessId } = require('../tenant');
const { requireAction, buildWaScope, auditLog } = require('../middleware/access');
const { approved } = require('../features');
const S = require('../services/shop');
const R = require('../services/shopRules');
const { newCode } = require('../services/shopChat');
const { bad } = S;

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message });
    console.error('[shop]', e.message); return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};
const view = requireAction('customers.view'); const edit = requireAction('customers.edit'); const setup = requireAction('settings.edit');
const adminRouter = Router(); const apiRouter = Router(); const hookRouter = Router(); const publicRouter = Router();

/* ================= the Shop page ================= */
adminRouter.get('/shop/switch', setup, wrap(async (req, res) => { const c = await S.connection(); res.json({ approved: approved(req.business?.features, 'shop'), on: !!c?.enabled }); }));
adminRouter.put('/shop/switch', setup, wrap(async (req, res) => {
  if (!approved(req.business?.features, 'shop')) throw bad('The Rarevo admin must approve Shop for this business first', 403);
  await S.ensureConnection(); const on = req.body?.on === true;
  await pool.query('UPDATE coexistence.shop_connections SET enabled = $1, updated_at = NOW()', [on]);
  auditLog({ actor: req.user, action: on ? 'shop.on' : 'shop.off', targetType: 'business', targetId: getBusinessId() });
  res.json({ approved: true, on });
}));
// Everything else needs both: approved by the Super Admin, and switched on by the business.
adminRouter.use('/shop', wrap2(async (req) => { if (!(await S.live())) throw bad('Switch on Shop in Settings first', 403); }));
function wrap2(check) { return async (req, res, next) => { try { await check(req); next(); } catch (e) { if (e.status) res.status(e.status).json({ error: e.message, code: 'SHOP_OFF' }); else next(e); } }; }

const orderJson = (o) => ({ id: Number(o.id), orderId: o.external_id, source: o.source, name: o.name, phone: o.contact_number, waNumber: o.wa_number, items: o.items, amount: o.amount == null ? null : Number(o.amount), currency: o.currency, status: o.status, payment: o.payment,
  address: o.address, trackingUrl: o.tracking_url, paymentUrl: o.payment_url, proofMessageId: o.proof_message_id, createdAt: o.created_at, messages: o.messages || [] });
const MSGS = `(SELECT COALESCE(json_agg(json_build_object('event', m.event, 'at', m.created_at, 'note', COALESCE(m.note, h.error_message),
    'status', CASE WHEN h.status = 'failed' THEN 'failed' ELSE m.status END) ORDER BY m.id), '[]'::json)
  FROM coexistence.shop_messages m LEFT JOIN LATERAL (SELECT status, error_message FROM coexistence.chat_history h WHERE m.local_message_id IS NOT NULL AND (h.message_id = m.local_message_id OR h.local_message_id = m.local_message_id) LIMIT 1) h ON TRUE
  WHERE m.ref = 'order:' || o.id) AS messages`;
const PAGE = 30;
async function findOrder(req, orderId) {
  const scope = await buildWaScope(req, 'o', 2);
  const { rows: [o] } = await pool.query(`SELECT o.*, ${MSGS} FROM coexistence.shop_orders o WHERE o.id = $1${scope.sql ? ` AND ${scope.sql}` : ''}`, [parseInt(orderId, 10) || 0, ...scope.params]);
  if (!o) throw bad('This order was not found', 404); return o;
}
adminRouter.get('/shop/orders', view, wrap(async (req, res) => {
  const p = []; const w = [`o.status <> 'cart'`]; const add = (sql, v) => { p.push(v); w.push(sql.replace(/\?/g, `$${p.length}`)); };
  const scope = await buildWaScope(req, 'o', 1); if (scope.sql) { p.push(...scope.params); w.push(scope.sql); }
  const mine = w.join(' AND '); const nMine = p.length; const { show, q } = req.query;
  if (show === 'check') w.push(`o.payment = 'claimed'`); else if (show === 'unpaid') w.push(`o.payment = 'unpaid' AND o.status <> 'cancelled'`); else if (show === 'send') w.push(`o.payment IN ('paid','cod') AND o.status IN ('new','confirmed','packed')`);
  if (q) add('(o.external_id ILIKE ? OR o.name ILIKE ? OR o.contact_number ILIKE ?)', `%${String(q).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const [list, count, sums] = await Promise.all([
    pool.query(`SELECT o.*, ${MSGS} FROM coexistence.shop_orders o WHERE ${w.join(' AND ')} ORDER BY o.created_at DESC, o.id DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, p),
    pool.query(`SELECT COUNT(*)::int n FROM coexistence.shop_orders o WHERE ${w.join(' AND ')}`, p),
    pool.query(`SELECT COUNT(*)::int AS "all", COUNT(*) FILTER (WHERE o.payment = 'claimed')::int AS "check", COUNT(*) FILTER (WHERE o.payment = 'unpaid' AND o.status <> 'cancelled')::int AS unpaid,
        COUNT(*) FILTER (WHERE o.payment IN ('paid','cod') AND o.status IN ('new','confirmed','packed'))::int AS send,
        COALESCE(SUM(o.amount) FILTER (WHERE o.payment = 'paid' AND o.currency = 'INR' AND o.paid_at > NOW() - INTERVAL '30 days'), 0)::float AS paid30 FROM coexistence.shop_orders o WHERE ${mine}`, p.slice(0, nMine)),
  ]);
  res.json({ orders: list.rows.map(orderJson), total: count.rows[0].n, pageSize: PAGE, counts: sums.rows[0] });
}));
adminRouter.post('/shop/orders', edit, wrap(async (req, res) => {
  const b = req.body || {}; if (!b.phone) throw bad('Type the customer\'s WhatsApp number');
  if (!(Number(b.amount) > 0)) throw bad('Type the total amount');
  const out = await S.saveOrder({ order_id: newCode(), phone: b.phone, name: b.name, items: b.items, amount: b.amount, address: b.address }, { source: 'staff', notifySite: true });
  res.status(201).json({ order: orderJson(out.order), message: out.message });
}));
adminRouter.patch('/shop/orders/:id', edit, wrap(async (req, res) => {
  const o = await findOrder(req, req.params.id); const b = req.body || {}; if (o.status === 'cart') throw bad('This order was not found', 404);
  const patch = { order_id: o.external_id }; for (const k of ['status', 'payment', 'amount', 'tracking_url']) if (b[k] !== undefined) patch[k] = b[k];
  if (patch.status === 'cart') throw bad('Choose another status');
  // A person may put a mistaken "I have paid" back to unpaid.
  if (patch.payment === 'unpaid' && o.payment === 'claimed') { await pool.query(`UPDATE coexistence.shop_orders SET payment = 'unpaid', proof_message_id = NULL, updated_at = NOW() WHERE id = $1`, [o.id]); delete patch.payment; }
  const out = await S.saveOrder(patch, { notifySite: true, userId: req.user.id, quiet: b.tell === false });
  if (patch.payment === 'paid') auditLog({ actor: req.user, action: 'shop.payment_confirmed', targetType: 'shop_order', targetId: o.id, payload: { orderId: o.external_id, amount: o.amount } });
  res.json({ order: orderJson(await findOrder(req, o.id)), message: out.message });
}));
adminRouter.post('/shop/orders/:id/send', edit, wrap(async (req, res) => {
  const o = await findOrder(req, req.params.id); const event = String(req.body?.event || '');
  if (!R.MESSAGES[event] || event === 'cart_reminder') throw bad('Choose a message');
  if (event === 'payment_request' && !['unpaid', 'claimed'].includes(o.payment)) throw bad('This order does not need a payment');
  const s = await S.sendEvent(o, event, { force: true, userId: req.user.id });
  if (s.status !== 'sent') throw bad(s.status === 'already' ? 'It was sent a moment ago' : s.note || 'It could not be sent', 409);
  res.json({ ok: true, order: orderJson(await findOrder(req, o.id)) });
}));

/* ---------- products ---------- */
function cleanProduct(b = {}) {
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 80); const price = Number(b.price);
  if (!name) throw bad('Type the product name'); if (b.price === '' || b.price == null || !Number.isFinite(price) || price < 0 || price > 99999999) throw bad(`Type the price of ${name}`);
  const link = (k, label) => { if (!b[k]) return null; const u = R.httpsUrl(b[k]); if (!u) throw bad(`The ${label} link must start with https://`); return u; };
  return [name, String(b.description || '').trim().slice(0, 500) || null, Math.round(price * 100) / 100, link('imageUrl', 'photo'), link('pageUrl', 'page'), b.inStock !== false];
}
const PRODUCT = 'id::int, sku, name, description, price::float, image_url AS "imageUrl", page_url AS "pageUrl", in_stock AS "inStock"';
adminRouter.get('/shop/products', view, wrap(async (req, res) => res.json({ products: (await pool.query(`SELECT ${PRODUCT} FROM coexistence.shop_products ORDER BY position, shop_products.id LIMIT 1000`)).rows })));
adminRouter.post('/shop/products', edit, wrap(async (req, res) => {
  const v = cleanProduct(req.body); const { rows: [n] } = await pool.query('SELECT COUNT(*)::int n FROM coexistence.shop_products'); if (n.n >= 1000) throw bad('At most 1,000 products');
  const { rows } = await pool.query(`INSERT INTO coexistence.shop_products (name, description, price, image_url, page_url, in_stock) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${PRODUCT}`, v); res.status(201).json(rows[0]);
}));
adminRouter.put('/shop/products/:id', edit, wrap(async (req, res) => {
  const { rows } = await pool.query(`UPDATE coexistence.shop_products SET name=$1, description=$2, price=$3, image_url=$4, page_url=$5, in_stock=$6, updated_at=NOW() WHERE id = $7 RETURNING ${PRODUCT}`, [...cleanProduct(req.body), parseInt(req.params.id, 10) || 0]);
  if (!rows[0]) throw bad('This product was not found', 404); res.json(rows[0]);
}));
adminRouter.delete('/shop/products/:id', edit, wrap(async (req, res) => { await pool.query('DELETE FROM coexistence.shop_products WHERE id = $1', [parseInt(req.params.id, 10) || 0]); res.json({ ok: true }); }));

/* ---------- settings ---------- */
const settingsJson = async (c) => {
  const { rows: templates } = await pool.query(`SELECT id::int, name, category, body, status FROM coexistence.message_templates WHERE category <> 'AUTHENTICATION' AND status = 'APPROVED' AND COALESCE(header_type,'NONE') IN ('NONE','TEXT') AND COALESCE(buttons::text,'') NOT LIKE '%{{%' AND COALESCE(header_text,'') NOT LIKE '%{{%' ORDER BY name`);
  const root = S.base();
  return { shopName: c.shop_name || '', siteUrl: c.site_url || '', countryCode: c.country_code, upiId: c.upi_id || '', upiName: c.upi_name || '', autoQr: c.auto_qr, askAddress: c.ask_address, cartMinutes: c.cart_minutes, offersOn: c.offers_on, offerTemplateId: c.offer_template_id && Number(c.offer_template_id),
    messages: Object.keys(R.MESSAGES).map(k => { const { label, help, on, text, templateId = null, vars = [] } = S.messageOf(c, k); return { key: k, label, help, on, text, templateId, vars }; }), fields: R.FIELDS, templates,
    key: c.key_hash ? { last4: c.key_last4, usedAt: c.key_used_at } : null, callbackUrl: c.callback_url || '', callbackError: c.callback_error, shopify: !!c.shopify_secret, woo: !!c.woo_secret,
    api: `${root}/api/shop/v1`, shopifyUrl: `${root}/api/shop/hook/${c.public_id}/shopify`, wooUrl: `${root}/api/shop/hook/${c.public_id}/woocommerce`, script: `<script src="${root}/api/public/shop/${c.public_id}/button.js" defer></script>` };
};
adminRouter.get('/shop/settings', setup, wrap(async (req, res) => res.json(await settingsJson(await S.ensureConnection()))));
adminRouter.put('/shop/settings', setup, wrap(async (req, res) => {
  const c = await S.ensureConnection(); const b = req.body || {}; const set = {}; const str = (v, n) => String(v ?? '').trim().slice(0, n) || null;
  if (b.shopName !== undefined) set.shop_name = str(b.shopName, 60);
  if (b.siteUrl !== undefined) { set.site_url = b.siteUrl ? R.httpsUrl(/^[a-z]+:/i.test(b.siteUrl) ? b.siteUrl : `https://${String(b.siteUrl).trim()}`) : null; if (b.siteUrl && !set.site_url) throw bad('The website address must start with https://'); }
  if (b.countryCode !== undefined) { set.country_code = R.digits(b.countryCode); if (!/^[1-9]\d{0,2}$/.test(set.country_code)) throw bad('Type the country code, for example 91'); }
  if (b.upiId !== undefined) { set.upi_id = str(b.upiId, 170); if (set.upi_id && !R.validUpi(set.upi_id)) throw bad('This is not a UPI ID. It looks like name@bank'); }
  if (b.upiName !== undefined) set.upi_name = str(b.upiName, 60);
  for (const [k, col] of [['autoQr', 'auto_qr'], ['askAddress', 'ask_address'], ['offersOn', 'offers_on']]) if (b[k] !== undefined) set[col] = b[k] === true;
  if (b.cartMinutes !== undefined) { set.cart_minutes = parseInt(b.cartMinutes, 10); if (!(set.cart_minutes >= 15 && set.cart_minutes <= 1380)) throw bad('Choose 15 minutes to 23 hours'); }
  const okTemplate = async (tid) => { if (!tid) return null; const { rows } = await pool.query(`SELECT id FROM coexistence.message_templates WHERE id = $1 AND status = 'APPROVED' AND category <> 'AUTHENTICATION'`, [parseInt(tid, 10) || 0]); if (!rows[0]) throw bad('Choose a template that Meta has approved'); return Number(rows[0].id); };
  if (b.offerTemplateId !== undefined) set.offer_template_id = await okTemplate(b.offerTemplateId);
  if (b.messages !== undefined) {
    const m = { ...(c.messages || {}) };
    for (const x of Array.isArray(b.messages) ? b.messages : []) {
      if (!R.MESSAGES[x.key]) continue; const text = String(x.text || '').trim(); if (!text) throw bad(`Type the message for "${R.MESSAGES[x.key].label}"`); if (text.length > 600) throw bad(`"${R.MESSAGES[x.key].label}" is too long (at most 600 letters)`);
      m[x.key] = { on: x.on === true, text, templateId: await okTemplate(x.templateId), vars: (Array.isArray(x.vars) ? x.vars : []).slice(0, 10).map(v => (R.FIELDS[v] ? v : 'name')) };
    }
    set.messages = JSON.stringify(m);
  }
  if (b.callbackUrl !== undefined) {
    set.callback_url = b.callbackUrl ? R.httpsUrl(b.callbackUrl) : null; if (b.callbackUrl && !set.callback_url) throw bad('The address for updates must start with https://');
    if (set.callback_url) { try { await require('../engine/extraNodes').assertPublicUrl(set.callback_url); } catch { throw bad('This address for updates cannot be reached from the internet'); } }
    set.callback_error = null;
  }
  if (b.shopifySecret !== undefined) set.shopify_secret = b.shopifySecret ? encrypt(String(b.shopifySecret).trim().slice(0, 200)) : null;
  const k = Object.keys(set); if (k.length) await pool.query(`UPDATE coexistence.shop_connections SET ${k.map((x, i) => `${x} = $${i + 1}`).join(', ')}, updated_at = NOW()`, Object.values(set));
  if (set.upi_id !== undefined && set.upi_id !== c.upi_id) auditLog({ actor: req.user, action: 'shop.upi_changed', targetType: 'business', targetId: getBusinessId(), payload: { from: c.upi_id, to: set.upi_id } });
  res.json(await settingsJson(await S.connection()));
}));
// Secrets are shown once, in this answer only.
adminRouter.post('/shop/secret/:kind', setup, wrap(async (req, res) => {
  await S.ensureConnection(); const kind = req.params.kind; const secret = `${{ key: 'rvs_live_', woo: 'rvs_woo_', callback: 'rvs_sign_' }[kind] || ''}${crypto.randomBytes(24).toString('base64url')}`;
  if (kind === 'key') await pool.query('UPDATE coexistence.shop_connections SET key_hash = $1, key_last4 = $2, key_used_at = NULL', [hashApiKey(secret), secret.slice(-4)]);
  else if (kind === 'woo') await pool.query('UPDATE coexistence.shop_connections SET woo_secret = $1', [encrypt(secret)]);
  else if (kind === 'callback') await pool.query('UPDATE coexistence.shop_connections SET callback_secret = $1', [encrypt(secret)]);
  else throw bad('Unknown', 404);
  auditLog({ actor: req.user, action: `shop.new_${kind}`, targetType: 'business', targetId: getBusinessId() }); res.status(201).json({ secret });
}));
adminRouter.delete('/shop/secret/key', setup, wrap(async (req, res) => { await pool.query('UPDATE coexistence.shop_connections SET key_hash = NULL, key_last4 = NULL'); res.json({ ok: true }); }));

/* ================= any backend ================= */
const enter = (sql) => async (req, res, next) => {
  try {
    const value = sql.of(req); if (!value) return res.status(401).json({ error: 'Send the header Authorization: Bearer <API key>' });
    const { rows: [c] } = await runAsPlatform(() => pool.query(`SELECT business_id FROM coexistence.shop_connections WHERE ${sql.column} = $1`, [value]));
    if (!c) return res.status(sql.status).json({ error: sql.error });
    return await runInBusiness(c.business_id, async () => { req.shop = await S.live(); if (!req.shop) return res.status(403).json({ error: 'Shop is switched off for this business' }); return next(); });
  } catch (e) { console.error('[shop] auth:', e.message); return res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
};
apiRouter.use(enter({ column: 'key_hash', of: (req) => { const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || ''); return m && hashApiKey(m[1]); }, status: 401, error: 'Invalid API key' }));
apiRouter.use((req, res, next) => { pool.query('UPDATE coexistence.shop_connections SET key_used_at = NOW()').catch(() => {}); next(); });
apiRouter.post('/orders', wrap(async (req, res) => {
  const { order, created, message } = await S.saveOrder(req.body || {}, { source: 'api' });
  res.status(created ? 201 : 200).json({ ok: true, order_id: order.external_id, status: order.status, payment: order.payment, customer_found: !!order.contact_number, message: message ? { event: message.event, status: message.status, note: message.note || undefined } : null });
}));
apiRouter.get('/orders/:id', wrap(async (req, res) => {
  const { rows: [o] } = await pool.query('SELECT * FROM coexistence.shop_orders WHERE external_id = $1', [req.params.id]); if (!o) throw bad('Order not found', 404);
  res.json({ order_id: o.external_id, status: o.status, payment: o.payment, amount: o.amount == null ? null : Number(o.amount), currency: o.currency, items: o.items, address: o.address });
}));
apiRouter.post('/links', wrap(async (req, res) => { const phone = R.cleanPhone(req.body?.phone, req.shop.country_code); if (!phone) throw bad('phone is not a valid number'); res.status(201).json({ ok: true, url: await S.shopLink({ contactNumber: phone, path: req.body?.path }) }); }));
apiRouter.put('/products', wrap(async (req, res) => {
  const list = req.body?.products; if (!Array.isArray(list) || !list.length || list.length > 500) throw bad('products must be a list of 1 to 500 products');
  const rows = list.map(p => { const sku = String(p?.sku || '').trim().slice(0, 100); if (!sku) throw bad('Every product needs a sku'); return [sku, ...cleanProduct({ name: p.name, price: p.price, description: p.description, imageUrl: p.image_url, pageUrl: p.page_url, inStock: p.in_stock })]; });
  for (const v of rows) await pool.query(`INSERT INTO coexistence.shop_products (sku, name, description, price, image_url, page_url, in_stock) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (business_id, sku) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description, price=EXCLUDED.price, image_url=EXCLUDED.image_url, page_url=EXCLUDED.page_url, in_stock=EXCLUDED.in_stock, updated_at=NOW()`, v);
  res.json({ ok: true, saved: rows.length });
}));
apiRouter.post('/offers', wrap(async (req, res) => { const b = req.body || {}; res.json({ ok: true, ...(await S.sendOffer({ offerId: b.offer_id, phones: b.phones, values: b.values })) }); }));

const signed = (req, secret, header) => { const key = secret && decrypt(secret); if (!key || !req.rawBody) return false; const want = crypto.createHmac('sha256', key).update(req.rawBody).digest(); const got = Buffer.from(String(req.headers[header] || ''), 'base64'); return got.length === want.length && crypto.timingSafeEqual(got, want); };
hookRouter.use('/:publicId', enter({ column: 'public_id', of: (req) => req.params.publicId, status: 404, error: 'Unknown shop' }));
hookRouter.post('/:publicId/shopify', wrap(async (req, res) => {
  if (!signed(req, req.shop.shopify_secret, 'x-shopify-hmac-sha256')) throw bad('Wrong signature', 401);
  const o = R.fromShopify(String(req.headers['x-shopify-topic'] || ''), req.body); res.json({ ok: true, saved: o ? await fromShop(o, 'shopify') : false });
}));
hookRouter.post('/:publicId/woocommerce', wrap(async (req, res) => {
  if (!req.headers['x-wc-webhook-topic']) return res.json({ ok: true }); // WooCommerce checks the address once, without an order
  if (!signed(req, req.shop.woo_secret, 'x-wc-webhook-signature')) throw bad('Wrong signature', 401);
  const o = R.fromWoo(String(req.headers['x-wc-webhook-topic']), req.body); return res.json({ ok: true, saved: o ? await fromShop(o, 'woocommerce') : false });
}));
/** A shop system cannot fix a bad phone number, so the order is saved without it. */
async function fromShop(o, source) { const c = await S.connection(); if (o.phone && !R.cleanPhone(o.phone, c.country_code)) delete o.phone; for (const k of ['payment_url', 'checkout_url', 'tracking_url']) if (o[k] && !R.httpsUrl(o[k])) delete o[k]; await S.saveOrder(o, { source }); return true; }

/* ================= public ================= */
publicRouter.use(rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false }));
publicRouter.use((req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }); next(); });
const publicWrap = (fn) => wrap(fn);
publicRouter.get('/go/:token', publicWrap(async (req, res) => {
  const { rows: [l] } = await runAsPlatform(() => pool.query(`UPDATE coexistence.shop_links l SET clicks = clicks + 1 FROM coexistence.shop_connections c WHERE l.token = $1 AND c.business_id = l.business_id RETURNING l.path, c.site_url`, [req.params.token]));
  if (!l?.site_url) return res.status(404).type('text').send('This link has expired. Please ask for a new one in the chat.');
  return res.redirect(302, S.targetOf(l.site_url, l.path, req.params.token));
}));
const payRow = async (token) => (await runAsPlatform(() => pool.query(`SELECT o.*, c.upi_id, c.upi_name, c.shop_name FROM coexistence.shop_orders o JOIN coexistence.shop_connections c ON c.business_id = o.business_id AND c.enabled WHERE o.pay_token = $1`, [token]))).rows[0];
const due = (o) => o && o.upi_id && o.currency === 'INR' && Number(o.amount) > 0 && ['unpaid', 'claimed'].includes(o.payment) && o.status !== 'cancelled';
const upiOf = (o) => R.upiLink({ upiId: o.upi_id, upiName: o.upi_name || o.shop_name, amount: o.amount, orderId: o.external_id });
// Drawn when asked for; no file is kept.
publicRouter.get('/pay/:token/qr.png', publicWrap(async (req, res) => {
  const o = await payRow(req.params.token); if (!due(o)) return res.status(404).end();
  const png = await require('qrcode').toBuffer(upiOf(o), { width: 720, margin: 3, errorCorrectionLevel: 'M' });
  return res.set('Cross-Origin-Resource-Policy', 'cross-origin').type('png').send(png);
}));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
publicRouter.get('/pay/:token', publicWrap(async (req, res) => {
  const o = await payRow(req.params.token); const ok = due(o); const title = !o ? 'This link does not work' : o.payment === 'paid' ? 'Paid. Thank you!' : ok ? `Pay ${R.money(o.amount)}` : 'No payment is needed';
  res.status(o ? 200 : 404).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#f7f7f3;color:#111;font:16px/1.5 system-ui,sans-serif}main{max-width:380px;margin:0 auto;padding:28px 20px;text-align:center}h1{font-size:26px;margin:4px 0}p{margin:6px 0;color:#444}img{width:100%;max-width:280px;border-radius:12px;background:#fff;margin:14px auto;display:block}a{display:block;background:#0f6e56;color:#fff;text-decoration:none;font-weight:700;padding:14px;border-radius:10px;margin:14px 0}code{font-size:17px;color:#111;user-select:all;overflow-wrap:anywhere}</style>
<main>${o ? `<p>${esc(o.shop_name || o.upi_name || '')}</p>` : ''}<h1>${esc(title)}</h1>${o ? `<p>Order ${esc(o.external_id)}</p>` : ''}${ok ? `<a href="${esc(upiOf(o))}">Open UPI app</a><img alt="UPI payment QR" src="${esc(req.params.token)}/qr.png"><p>UPI ID<br><code>${esc(o.upi_id)}</code></p><p>After paying, go back to WhatsApp and tap <b>I have paid</b>.</p>` : ''}</main></html>`);
}));

// One line on any website: buttons with data-wa-add="Brown bag" data-wa-price="999" fill a cart that is ordered in WhatsApp.
publicRouter.get('/:publicId/button.js', publicWrap(async (req, res) => {
  if (!/^[\w-]{10,40}$/.test(req.params.publicId)) return res.status(404).end();
  return res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'public, max-age=3600' }).type('js').send(`(${pageScript})(${JSON.stringify(`${S.base()}/api/public/shop/${req.params.publicId}/cart`)});`);
}));
/* eslint-disable */
const pageScript = function (url) {
  var KEY = 'rarevo_cart', d = document, cart = [];
  try { cart = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) {}
  var b = d.createElement('button'); b.type = 'button';
  b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;background:#0f6e56;color:#fff;border:0;border-radius:26px;padding:14px 20px;font:700 15px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25);cursor:pointer';
  function count() { return cart.reduce(function (n, i) { return n + i.qty; }, 0); }
  function draw() { b.textContent = 'Order on WhatsApp (' + count() + ')'; b.style.display = cart.length ? '' : 'none'; try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} }
  d.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-wa-add]'); if (!t) return; e.preventDefault();
    var name = t.getAttribute('data-wa-add'), old = cart.filter(function (i) { return i.name === name; })[0];
    if (old) old.qty++; else cart.push({ name: name, price: Number(t.getAttribute('data-wa-price')) || 0, qty: 1 }); draw();
  });
  b.onclick = function () {
    b.disabled = true; b.textContent = 'Opening WhatsApp...';
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: cart }) }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.url) throw new Error(r.error); cart = []; draw(); location.href = r.url;
    }).catch(function () { alert('Please try again.'); }).then(function () { b.disabled = false; draw(); });
  };
  function start() { d.body.appendChild(b); draw(); } if (d.body) start(); else d.addEventListener('DOMContentLoaded', start);
};
/* eslint-enable */
const cartCors = (req, res, next) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST', 'Cross-Origin-Resource-Policy': 'cross-origin' }); return req.method === 'OPTIONS' ? res.status(204).end() : next(); };
publicRouter.options('/:publicId/cart', cartCors);
publicRouter.post('/:publicId/cart', cartCors, rateLimit({ windowMs: 10 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false }), json({ limit: '32kb' }), enter({ column: 'public_id', of: (req) => req.params.publicId, status: 404, error: 'Unknown shop' }), wrap(async (req, res) => {
  const site = req.shop.site_url && new URL(req.shop.site_url).hostname.replace(/^www\./, ''); let from = ''; try { from = new URL(req.headers.origin).hostname.replace(/^www\./, ''); } catch { /* no origin */ }
  if (!site || from !== site) throw bad('This website is not connected', 403);
  const items = R.cleanItems(req.body?.items); if (!items.length) throw bad('The cart is empty');
  const { account, error } = await require('../services/messageSender').resolveAccount({}); if (error) throw bad('Orders are not possible now', 409);
  const code = newCode(); const amount = items.reduce((n, i) => n + (i.price || 0) * i.qty, 0);
  await pool.query(`INSERT INTO coexistence.shop_orders (external_id, source, status, items, amount, pay_token) VALUES ($1,'page','cart',$2,$3,$4)`, [code, JSON.stringify(items), Math.min(99999999, amount), S.id(24)]);
  const text = `Hi, I want to order:\n${R.itemsText(items)}\n\nOrder code: ${code}`;
  res.status(201).json({ url: `https://wa.me/${R.digits(account.displayPhoneNumber)}?text=${encodeURIComponent(text)}` });
}));

module.exports = { adminRouter, apiRouter, hookRouter, publicRouter };
