// Messages a business's own website or backend asks for: offers, order, payment and other alerts.
//   adminRouter (inside a business):  /app-messages/…  overview, message types, keys, sent list, test
//   apiRouter (/api/messages/v1, Authorization: Bearer <key>), called from their server only:
//     GET  /types       -> the message types and the details each one needs
//     POST /send        { type, phone, data: { name: "Asha" }, id?: "order-1042" }          -> { ok, id }
//     POST /send-many   { type, people: [{ phone, data, id? }] }  (at most 500)               -> { ok, accepted, skipped: [{ phone, reason }] }
//     GET  /messages/:id -> did it reach WhatsApp?
// Rarevo never reads their database: their system decides who gets what. Only templates approved by Meta are sent.
const { Router } = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { hashApiKey } = require('../util/crypto');
const { runInBusiness, runAsPlatform, getBusinessId } = require('../tenant');
const { requireAction, auditLog } = require('../middleware/access');
const { buildTemplateComponents, resolveTemplateText, extractVarIndexes } = require('../services/templateComponents');

const adminRouter = Router(); const apiRouter = Router();
const manage = requireAction('integrations.manage');
const digits = (s) => String(s || '').replace(/\D/g, '');
const idOf = (v) => (/^\d{1,15}$/.test(String(v)) ? Number(v) : 0);
const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) {
  if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  console.error('[app-messages]', e.message); return res.status(500).json({ error: 'Something went wrong. Please try again.' }); } };

// kind -> the ready-made template and the names of its details. `promo`: never sent to people who asked us to stop.
const KINDS = {
  offer: { label: 'Offer', promo: true, ready: 'special_offer', fields: { 1: 'name', 2: 'offer', 3: 'valid_until' } },
  order: { label: 'Order update', ready: 'order_confirmed', fields: { 1: 'name', 2: 'order', 3: 'delivery_date' } },
  payment: { label: 'Payment reminder', ready: 'payment_reminder', fields: { 1: 'name', 2: 'amount', 3: 'payment_for', 4: 'due_date' } },
  booking: { label: 'Booking confirmed', ready: 'appointment_confirmed', fields: { 1: 'name', 2: 'date', 3: 'time' } },
  reminder: { label: 'Booking reminder', ready: 'appointment_reminder', fields: { 1: 'name', 2: 'date', 3: 'time' } },
  alert: { label: 'Alert', ready: 'account_alert', fields: { 1: 'name', 2: 'subject', 3: 'message' } },
  feedback: { label: 'Ask for feedback', promo: true, ready: 'feedback_request', fields: { 1: 'name' } },
  other: { label: 'Something else' },
};
const PER_PHONE_HOUR = 10; const MAX_MANY = 500;
const FIELD = /^[a-z][a-z0-9_]{0,39}$/;
const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** Every {{n}} of a template that needs a value: in the header, the text and the links. */
const places = (t) => extractVarIndexes([t.header_type === 'TEXT' ? t.header_text : '', t.body, ...(Array.isArray(t.buttons) ? t.buttons : []).filter(b => String(b?.type).toUpperCase() === 'URL').map(b => b.value)].join(' '));
const TYPE_SQL = `SELECT y.id, y.key, y.name, y.kind, y.fields, y.is_active, y.template_id, y.created_at, t.name AS t_name, t.status AS t_status, t.category AS t_category, t.language, t.header_type, t.header_text, t.body, t.footer, t.buttons, t.samples, t.header_media_library_id, t.whatsapp_account_id, t.rejection_reason
  FROM coexistence.message_types y LEFT JOIN coexistence.message_templates t ON t.id = y.template_id WHERE y.deleted_at IS NULL`;
const approved = (r) => String(r.t_status || '').toUpperCase() === 'APPROVED';
const needs = (r) => [...new Set(places(r).map(n => r.fields?.[n]).filter(Boolean))];
const typeJson = (r) => ({ id: Number(r.id), key: r.key, name: r.name, kind: r.kind, kindLabel: KINDS[r.kind]?.label || 'Other', isActive: r.is_active, fields: r.fields || {}, needs: needs(r), text: r.body || '', samples: r.samples || {},
  template: r.template_id ? { id: Number(r.template_id), name: r.t_name, status: String(r.t_status || '').toUpperCase(), category: r.t_category, reason: r.rejection_reason || null } : null, ready: r.is_active && approved(r) });

const MSG = `LEFT JOIN LATERAL (SELECT h.status, h.error_message FROM coexistence.chat_history h WHERE m.local_message_id IS NOT NULL AND (h.message_id = m.local_message_id OR h.local_message_id = m.local_message_id) LIMIT 1) h ON TRUE`;
const STATE = `CASE WHEN h.status IN ('failed','delivered','read','sent') THEN h.status WHEN m.created_at < NOW() - INTERVAL '10 minutes' THEN 'unknown' ELSE 'sending' END`;
const APP = `a.id::int, a.name, a.key_last4 AS last4, a.is_active AS "isActive", a.last_used_at AS "lastUsedAt"`;

/* ---------- sending ---------- */
async function typeByKey(key) {
  const { rows } = await pool.query(`${TYPE_SQL} AND y.key = $1`, [String(key || '').slice(0, 60)]);
  const r = rows[0];
  if (!r) throw bad(`There is no message type "${String(key || '').slice(0, 60)}". Use GET /types to see yours.`, 404, 'UNKNOWN_TYPE');
  if (!r.is_active) throw bad('This message type is switched off in Rarevo', 409, 'TYPE_OFF');
  if (!approved(r)) throw bad('Meta has not approved this message yet', 409, 'NOT_APPROVED');
  return r;
}
/** The values for the template, from `data`. Meta refuses line breaks and long gaps inside a value. */
function valuesOf(r, data) {
  const d = data && typeof data === 'object' && !Array.isArray(data) ? data : {}; const out = {};
  for (const n of places(r)) {
    const field = r.fields?.[n]; if (!field) throw bad(`Place {{${n}}} of this message has no detail yet. Set it in Rarevo.`, 409, 'NOT_SET_UP');
    const v = ['string', 'number'].includes(typeof d[field]) ? String(d[field]).replace(/\s+/g, ' ').trim() : '';
    if (!v) throw bad(`data.${field} is missing`, 400, 'MISSING_DATA');
    if (v.length > 300) throw bad(`data.${field} is too long. Use at most 300 letters.`, 400, 'TOO_LONG');
    out[n] = v;
  }
  return out;
}
async function sender(r) {
  const S = require('../services/messageSender');
  const { account, error } = await S.resolveAccount(r.whatsapp_account_id ? { accountId: r.whatsapp_account_id } : {});
  if (error || !account) throw bad(error || 'No WhatsApp number is connected', 409, 'CANNOT_SEND');
  let media = null;
  if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(String(r.header_type || '').toUpperCase()) && r.header_media_library_id) media = (await require('./mediaLibrary').syncMediaToAccount(r.header_media_library_id, account.id))?.metaMediaId || null;
  return { S, account, media };
}
/** Sends one message. Throws with a clear reason when it must not go out. */
async function sendOne(r, via, { phone: raw, data, id: clientId }, { appId = null, test = false } = {}) {
  const phone = digits(raw);
  if (!/^[1-9]\d{9,14}$/.test(phone)) throw bad('phone must include the country code, for example 919876543210', 400, 'BAD_PHONE');
  if (clientId !== undefined && clientId !== null && (!['string', 'number'].includes(typeof clientId) || String(clientId).length > 120)) throw bad('id must be a text of at most 120 letters', 400, 'BAD_ID');
  const own = clientId === undefined || clientId === null || clientId === '' ? null : String(clientId);
  const values = valuesOf(r, data);
  if (KINDS[r.kind]?.promo || String(r.t_category).toUpperCase() === 'MARKETING') {
    const { rowCount } = await pool.query(`SELECT 1 FROM coexistence.contacts WHERE regexp_replace(contact_number, '\\D', '', 'g') = $1 AND opted_out LIMIT 1`, [phone]);
    if (rowCount) throw bad('This person asked not to get offers', 409, 'OPTED_OUT');
  }
  const client = await pool.connect(); let rowId;
  try {
    await client.query('BEGIN');
    // One at a time for each phone, so a mistake in their code cannot flood somebody.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`app-msg:${getBusinessId()}:${phone}`]);
    const { rows: [n] } = await client.query(`SELECT COUNT(*)::int AS n FROM coexistence.app_messages WHERE phone = $1 AND created_at > NOW() - INTERVAL '1 hour'`, [phone]);
    const ins = own && await client.query('SELECT id FROM coexistence.app_messages WHERE client_id = $1', [own]);
    if (ins?.rows[0]) { await client.query('ROLLBACK'); return { id: Number(ins.rows[0].id), repeated: true }; }
    if (n.n >= PER_PHONE_HOUR) throw bad(`Too many messages to this phone. At most ${PER_PHONE_HOUR} in an hour.`, 429, 'TOO_MANY');
    ({ rows: [{ id: rowId }] } = await client.query('INSERT INTO coexistence.app_messages (app_id, type_id, phone, client_id, is_test) VALUES ($1,$2,$3,$4,$5) RETURNING id', [appId, r.id, phone, own, test]));
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') { const { rows } = await pool.query('SELECT id FROM coexistence.app_messages WHERE client_id = $1', [own]); if (rows[0]) return { id: Number(rows[0].id), repeated: true }; }
    throw e;
  } finally { client.release(); }
  try {
    const localId = await via.S.insertPendingRow({ account: via.account, toNumber: phone, messageType: 'template', messageBody: resolveTemplateText(r.body, values, r.samples, null) || `Template: ${r.t_name}`,
      templateMeta: { header_type: r.header_type || 'NONE', header_text: r.header_text || null, header_media_library_id: r.header_media_library_id || null, footer: r.footer || null, buttons: Array.isArray(r.buttons) ? r.buttons : [], message_type: r.key } });
    await pool.query('UPDATE coexistence.app_messages SET local_message_id = $2 WHERE id = $1', [rowId, localId]);
    await require('../queue/sendQueue').enqueueSend({ kind: 'template', accountId: via.account.id, to: phone, localMessageId: localId, payload: { name: r.t_name, languageCode: r.language || 'en', components: buildTemplateComponents({ template: { ...r, samples: {} }, values, headerMediaId: via.media }) } });
  } catch (e) { // nothing went out: the same id may be tried again
    await pool.query('DELETE FROM coexistence.app_messages WHERE id = $1 AND local_message_id IS NULL', [rowId]).catch(() => {});
    throw e.status ? e : bad(e.code && /limit/i.test(String(e.code)) ? e.message : 'The message could not be sent. Please try again.', 409, 'CANNOT_SEND');
  }
  return { id: Number(rowId) };
}

/* ---------- inside Rarevo ---------- */
adminRouter.get('/app-messages/overview', manage, wrap(async (req, res) => {
  const [types, { rows: apps }, { rows: [n] }, { rows: templates }, { rows: [w] }] = await Promise.all([
    pool.query(`${TYPE_SQL} ORDER BY y.id`),
    pool.query(`SELECT ${APP} FROM coexistence.message_apps a WHERE a.deleted_at IS NULL ORDER BY a.id`),
    pool.query(`SELECT COUNT(*)::int AS sent, COUNT(*) FILTER (WHERE s IN ('delivered','read'))::int AS reached, COUNT(*) FILTER (WHERE s = 'failed')::int AS failed FROM (SELECT ${STATE} AS s FROM coexistence.app_messages m ${MSG} WHERE m.created_at > NOW() - INTERVAL '7 days') x`),
    pool.query(`SELECT id::int, name, category, language, body, header_type, header_text, buttons FROM coexistence.message_templates WHERE upper(status) = 'APPROVED' AND upper(category) <> 'AUTHENTICATION' ORDER BY name`),
    pool.query(`SELECT display_phone_number AS phone, meta_status FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id LIMIT 1`),
  ]);
  const pay = w ? require('../services/metaStatus').paymentOf(w.meta_status) : null; const list = types.rows.map(typeJson);
  const steps = [
    { key: 'number', label: 'WhatsApp number', done: !!w, text: w ? `+${digits(w.phone)}` : 'No number is connected yet. Your Rarevo admin connects it.' },
    { key: 'payment', label: 'Payment in Meta', done: !!w && pay.state !== 'problem', text: !w ? 'Checked after a number is connected.' : pay.state === 'problem' ? 'Not active. Meta sends nothing until a card or UPI works.' : 'No problem reported by Meta.', link: pay?.state === 'problem' ? pay.link : null },
    { key: 'type', label: 'A message approved by Meta', done: list.some(t => t.ready), text: list.some(t => t.ready) ? `${list.filter(t => t.ready).length} ready to send.` : list.length ? 'Waiting for Meta. Most are checked in minutes, some take a day.' : 'Add your first message below.' },
    { key: 'app', label: 'Your website or backend', done: apps.some(a => a.lastUsedAt), text: apps.some(a => a.lastUsedAt) ? 'Connected.' : apps.length ? 'The key is made. No message was asked for yet.' : 'Make a key and give it to your developer.' },
  ];
  res.json({ steps, types: list, apps, numbers: n, templates: templates.map(t => ({ id: t.id, name: t.name, category: t.category, text: t.body, places: places(t) })), kinds: Object.entries(KINDS).map(([key, k]) => ({ key, label: k.label, ready: !!k.ready, fields: k.fields || {}, text: k.ready ? require('../library/templates').TEMPLATES.find(x => x.key === k.ready).body : '' })), baseUrl: `${String(process.env.APP_URL || process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '')}/api/messages/v1` });
}));

/** Which detail fills which place. Every place needs a simple name. */
function cleanFields(fields, list) {
  const out = {};
  for (const n of list) { const f = slug(fields?.[n]); if (!FIELD.test(f)) throw bad(`Give a name to place {{${n}}}, for example name or amount`); out[n] = f; }
  return out;
}
const templateFor = async (id) => { const { rows: [t] } = await pool.query(`SELECT * FROM coexistence.message_templates WHERE id = $1 AND upper(category) <> 'AUTHENTICATION'`, [idOf(id)]); if (!t) throw bad('Choose a message'); return t; };
function checkKind(kind, t) { if (!Object.hasOwn(KINDS, String(kind))) throw bad('Choose what kind of message it is'); if (kind === 'offer' && String(t.category).toUpperCase() !== 'MARKETING') throw bad('An offer needs a template of the category Marketing'); }

adminRouter.post('/app-messages/types', manage, wrap(async (req, res) => {
  const { kind, templateId, fields } = req.body || {}; const k = Object.hasOwn(KINDS, String(kind)) ? KINDS[kind] : null; if (!k) throw bad('Choose what kind of message it is');
  const name = String(req.body?.name || k.label).replace(/\s+/g, ' ').trim().slice(0, 60); const key = slug(req.body?.key || name); if (!name || !FIELD.test(key)) throw bad('Type a name that starts with a letter');
  const { rows: [c] } = await pool.query('SELECT COUNT(*)::int AS n, BOOL_OR(key = $1) AS taken FROM coexistence.message_types WHERE deleted_at IS NULL', [key]);
  if (c.taken) throw bad('You already have a message with this name'); if (c.n >= 40) throw bad('At most 40 messages');
  let t; let names = fields; let note = null;
  if (templateId) t = await templateFor(templateId);
  else {
    if (!k.ready) throw bad('Choose an approved template');
    const { rows: [acc] } = await pool.query('SELECT id FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id LIMIT 1'); if (!acc) throw bad('Connect a WhatsApp number first', 409);
    await require('./library').addTemplate(require('../library/templates').TEMPLATES.find(x => x.key === k.ready), acc.id);
    ({ rows: [t] } = await pool.query(`SELECT * FROM coexistence.message_templates WHERE whatsapp_account_id = $1 AND lower(name) = $2 ORDER BY (upper(status) = 'APPROVED') DESC, id DESC LIMIT 1`, [acc.id, k.ready]));
    names = { ...k.fields, ...(fields || {}) };
    if (String(t.status).toUpperCase() === 'DRAFT') { const [code, body] = await require('./templates').submitById(t.id); if (code >= 400) note = body.error || 'Meta did not accept the message yet'; }
  }
  checkKind(kind, t);
  const { rows: [y] } = await pool.query('INSERT INTO coexistence.message_types (key, name, kind, template_id, fields) VALUES ($1,$2,$3,$4,$5) RETURNING id', [key, name, kind, t.id, JSON.stringify(cleanFields(names, places(t)))]);
  auditLog({ actor: req.user, action: 'message_type.added', targetType: 'message_type', targetId: y.id, payload: { key } });
  const { rows } = await pool.query(`${TYPE_SQL} AND y.id = $1`, [y.id]); res.status(201).json({ type: typeJson(rows[0]), note });
}));
adminRouter.patch('/app-messages/types/:id', manage, wrap(async (req, res) => {
  const { rows: [old] } = await pool.query(`${TYPE_SQL} AND y.id = $1`, [idOf(req.params.id)]); if (!old) throw bad('This message was not found', 404);
  const b = req.body || {}; const t = b.templateId ? await templateFor(b.templateId) : null; if (t) checkKind(old.kind, t);
  const fields = t || b.fields ? cleanFields(b.fields || old.fields, places(t || old)) : old.fields;
  const name = b.name === undefined ? old.name : String(b.name).replace(/\s+/g, ' ').trim().slice(0, 60); if (!name) throw bad('Type a name');
  await pool.query('UPDATE coexistence.message_types SET name = $2, template_id = $3, fields = $4, is_active = $5 WHERE id = $1', [old.id, name, t ? t.id : old.template_id, JSON.stringify(fields), typeof b.isActive === 'boolean' ? b.isActive : old.is_active]);
  const { rows } = await pool.query(`${TYPE_SQL} AND y.id = $1`, [old.id]); res.json({ type: typeJson(rows[0]) });
}));
adminRouter.delete('/app-messages/types/:id', manage, wrap(async (req, res) => {
  const { rowCount } = await pool.query('UPDATE coexistence.message_types SET deleted_at = NOW(), is_active = FALSE WHERE id = $1 AND deleted_at IS NULL', [idOf(req.params.id)]);
  if (!rowCount) throw bad('This message was not found', 404); res.json({ ok: true });
}));
adminRouter.post('/app-messages/types/:id/test', manage, wrap(async (req, res) => {
  const { rows: [r] } = await pool.query(`${TYPE_SQL} AND y.id = $1`, [idOf(req.params.id)]); if (!r) throw bad('This message was not found', 404);
  const t = await typeByKey(r.key); const data = Object.fromEntries(places(t).map(n => [t.fields[n], String(req.body?.data?.[t.fields[n]] || t.samples?.[n] || 'Example')]));
  res.json({ ok: true, ...(await sendOne(t, await sender(t), { phone: req.body?.phone, data }, { test: true })) });
}));
adminRouter.get('/app-messages/sent', manage, wrap(async (req, res) => {
  const p = []; const w = ['TRUE']; const add = (sql, v) => { p.push(v); w.push(sql.replace('?', `$${p.length}`)); }; const SIZE = 50; const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  if (idOf(req.query.type)) add('m.type_id = ?', idOf(req.query.type)); if (digits(req.query.q)) add('m.phone LIKE ?', `%${digits(req.query.q).slice(0, 15)}%`);
  if (['sending', 'sent', 'delivered', 'read', 'failed', 'unknown'].includes(req.query.state)) add(`${STATE} = ?`, req.query.state);
  const from = `FROM coexistence.app_messages m LEFT JOIN coexistence.message_types y ON y.id = m.type_id LEFT JOIN coexistence.message_apps a ON a.id = m.app_id ${MSG} WHERE ${w.join(' AND ')}`;
  const [{ rows }, { rows: [c] }] = await Promise.all([pool.query(`SELECT m.id::int, m.phone, m.created_at AS at, y.name AS type, CASE WHEN m.is_test THEN 'Test from Rarevo' ELSE COALESCE(a.name, 'Deleted key') END AS app, ${STATE} AS state, h.error_message AS reason ${from} ORDER BY m.id DESC LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, p), pool.query(`SELECT COUNT(*)::int AS n ${from}`, p)]);
  res.json({ items: rows.map(r => ({ ...r, reason: r.state === 'failed' ? r.reason || 'WhatsApp did not say why' : null })), total: c.n, pageSize: SIZE });
}));

// A key is shown only in the answer that creates it.
const newKey = () => `rvo_msg_${crypto.randomBytes(24).toString('base64url')}`;
adminRouter.post('/app-messages/apps', manage, wrap(async (req, res) => {
  const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (!name) throw bad('Type a name, for example My website');
  const { rows: [n] } = await pool.query('SELECT COUNT(*)::int AS n, BOOL_OR(lower(name) = lower($1)) AS taken FROM coexistence.message_apps WHERE deleted_at IS NULL', [name]); if (n.taken) throw bad('You already have a key with this name'); if (n.n >= 20) throw bad('At most 20 keys');
  const key = newKey(); const { rows } = await pool.query(`INSERT INTO coexistence.message_apps AS a (name, key_hash, key_last4) VALUES ($1,$2,$3) RETURNING ${APP}`, [name, hashApiKey(key), key.slice(-4)]);
  auditLog({ actor: req.user, action: 'message_app.added', targetType: 'message_app', targetId: rows[0].id, payload: { name } }); res.status(201).json({ app: rows[0], apiKey: key });
}));
adminRouter.patch('/app-messages/apps/:id', manage, wrap(async (req, res) => {
  const { rows } = await pool.query(`UPDATE coexistence.message_apps a SET is_active = $2 WHERE a.id = $1 AND a.deleted_at IS NULL RETURNING ${APP}`, [idOf(req.params.id), req.body?.isActive === true]); if (!rows[0]) throw bad('This key was not found', 404); res.json({ app: rows[0] });
}));
adminRouter.delete('/app-messages/apps/:id', manage, wrap(async (req, res) => {
  const { rowCount } = await pool.query('UPDATE coexistence.message_apps SET deleted_at = NOW(), is_active = FALSE WHERE id = $1 AND deleted_at IS NULL', [idOf(req.params.id)]); if (!rowCount) throw bad('This key was not found', 404);
  auditLog({ actor: req.user, action: 'message_app.deleted', targetType: 'message_app', targetId: req.params.id }); res.json({ ok: true });
}));

/* ---------- their backend ---------- */
apiRouter.use(async (req, res, next) => {
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || ''); if (!m) return res.status(401).json({ error: 'Send the header Authorization: Bearer <your key>' });
    const { rows } = await runAsPlatform(() => pool.query(`SELECT a.id AS app_id, a.business_id, a.is_active, b.features, b.category FROM coexistence.message_apps a JOIN coexistence.businesses b ON b.id = a.business_id WHERE a.key_hash = $1 AND a.deleted_at IS NULL AND b.deleted_at IS NULL AND b.status = 'active'`, [hashApiKey(m[1])]));
    const a = rows[0]; if (!a) return res.status(401).json({ error: 'This key is not valid' });
    if (!a.is_active || !require('../features').routeAllowed('POST', '/app-messages/types', a.features)) return res.status(403).json({ error: 'This key is switched off in Rarevo' });
    runAsPlatform(() => pool.query('UPDATE coexistence.message_apps SET last_used_at = NOW() WHERE id = $1', [a.app_id])).catch(() => {});
    req.app_ = a; return runInBusiness(a.business_id, next);
  } catch (e) { console.error('[app-messages] auth:', e.message); return res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});
apiRouter.get('/types', wrap(async (req, res) => { const { rows } = await pool.query(`${TYPE_SQL} ORDER BY y.id`); res.json({ types: rows.map(typeJson).map(t => ({ type: t.key, name: t.name, data: t.needs, ready: t.ready })) }); }));
apiRouter.post('/send', wrap(async (req, res) => { const b = req.body || {}; const t = await typeByKey(b.type); res.json({ ok: true, ...(await sendOne(t, await sender(t), b, { appId: req.app_.app_id })) }); }));
apiRouter.post('/send-many', wrap(async (req, res) => {
  const { type, people } = req.body || {}; if (!Array.isArray(people) || !people.length) throw bad('people must be a list of { phone, data }'); if (people.length > MAX_MANY) throw bad(`Send at most ${MAX_MANY} people in one call`);
  const t = await typeByKey(type); const via = await sender(t); const skipped = []; let accepted = 0; const seen = new Set();
  for (const p of people) {
    const phone = digits(p?.phone);
    try { if (phone && seen.has(phone)) throw bad('Twice in this list', 400, 'TWICE'); await sendOne(t, via, p || {}, { appId: req.app_.app_id }); seen.add(phone); accepted++; }
    catch (e) { if (!e.status || e.status >= 500) { console.error('[app-messages] many:', e.message); skipped.push({ phone, reason: 'Could not be sent', code: 'CANNOT_SEND' }); } else skipped.push({ phone, reason: e.message, code: e.code }); }
  }
  res.json({ ok: true, accepted, skipped });
}));
apiRouter.get('/messages/:id', wrap(async (req, res) => {
  const { rows: [r] } = await pool.query(`SELECT m.id::int, ${STATE} AS state, h.error_message AS reason FROM coexistence.app_messages m ${MSG} WHERE m.id = $1 AND m.app_id = $2`, [idOf(req.params.id), req.app_.app_id]); if (!r) throw bad('Message not found', 404);
  res.json({ id: r.id, state: r.state, ...(r.state === 'failed' ? { reason: r.reason || null } : {}) });
}));
module.exports = { adminRouter, apiRouter, KINDS };
