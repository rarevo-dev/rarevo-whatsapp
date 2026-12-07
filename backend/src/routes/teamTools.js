// Team tools inside one business.
//   GET/POST /quick-replies, PUT/DELETE /quick-replies/:id      saved answers ("/" in the chat box)
//   GET/POST /contact-notes, DELETE /contact-notes/:id          internal notes on a chat
//   GET/PUT  /support-settings                                  office hours + "nobody accepted" alert
//   GET      /chat-templates?waNumber=                          approved templates usable from a chat
//   POST     /messages/send-template                            send an approved template from a chat
//   GET      /reports/team?days=7                               per-member performance
const { Router } = require('express');
const pool = require('../db');
const { requireAction, assertContactAccess } = require('../middleware/access');
const { getBusinessId } = require('../tenant');
const OH = require('../services/officeHours');
const P = require('../permissions');

const router = Router();
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status, expose: true });
const wrap = (tag, fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e.expose) return res.status(e.status || 400).json({ error: e.message });
    if (e.code === '23505') return res.status(409).json({ error: 'That shortcut is already used' });
    console.error(`[${tag}]`, e.message);
    res.status(500).json({ error: 'Something went wrong' });
  }
};
const digits = (v) => String(v || '').replace(/\D/g, '');
const canManage = (req) => P.isAdmin(req.user) || !!(req.businessActions && req.businessActions.has && req.businessActions.has('settings.edit'));

// ── Quick replies ────────────────────────────────────────────────────────────
const shapeQR = (r) => ({ id: Number(r.id), shortcut: r.shortcut, body: r.body, createdBy: r.created_by != null ? Number(r.created_by) : null, updatedAt: r.updated_at });
function cleanQR(body) {
  const shortcut = String(body?.shortcut || '').trim().toLowerCase().replace(/^\//, '').replace(/\s+/g, '-');
  const text = String(body?.body || '').trim();
  if (!/^[a-z0-9_-]{1,32}$/.test(shortcut)) throw bad('Shortcut: 1–32 letters, numbers, - or _ (e.g. price)');
  if (!text) throw bad('Write the reply text');
  if (text.length > 4096) throw bad('Reply is too long (max 4096 characters)');
  return { shortcut, text };
}

router.get('/quick-replies', requireAction(['chats.reply', 'chats.view']), wrap('quick-replies', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM coexistence.quick_replies ORDER BY shortcut');
  res.json({ items: rows.map(shapeQR) });
}));
router.post('/quick-replies', requireAction('chats.reply'), wrap('quick-replies', async (req, res) => {
  const { shortcut, text } = cleanQR(req.body);
  const { rows } = await pool.query(
    'INSERT INTO coexistence.quick_replies (shortcut, body, created_by) VALUES ($1,$2,$3) RETURNING *', [shortcut, text, req.user.id]);
  res.status(201).json(shapeQR(rows[0]));
}));
async function ownQR(req) {
  const { rows } = await pool.query('SELECT * FROM coexistence.quick_replies WHERE id = $1', [parseInt(req.params.id, 10) || 0]);
  if (!rows[0]) throw bad('Quick reply not found', 404);
  if (!canManage(req) && Number(rows[0].created_by) !== Number(req.user.id)) throw bad('Only its creator or a business admin can change this', 403);
  return rows[0];
}
router.put('/quick-replies/:id', requireAction('chats.reply'), wrap('quick-replies', async (req, res) => {
  const r = await ownQR(req);
  const { shortcut, text } = cleanQR(req.body);
  const { rows } = await pool.query(
    'UPDATE coexistence.quick_replies SET shortcut=$2, body=$3, updated_at=NOW() WHERE id=$1 RETURNING *', [r.id, shortcut, text]);
  res.json(shapeQR(rows[0]));
}));
router.delete('/quick-replies/:id', requireAction('chats.reply'), wrap('quick-replies', async (req, res) => {
  const r = await ownQR(req);
  await pool.query('DELETE FROM coexistence.quick_replies WHERE id = $1', [r.id]);
  res.json({ ok: true });
}));

// ── Internal notes ───────────────────────────────────────────────────────────
router.get('/contact-notes', requireAction('chats.view'), wrap('contact-notes', async (req, res) => {
  const wa = digits(req.query.waNumber), c = digits(req.query.contactNumber);
  if (!wa || !c) throw bad('waNumber and contactNumber required');
  if (!(await assertContactAccess(req, res, wa, c))) return;
  const { rows } = await pool.query(
    `SELECT n.*, COALESCE(u.display_name, u.username) AS author_name
       FROM coexistence.contact_notes n LEFT JOIN coexistence.forgecrm_users u ON u.id = n.author_id
      WHERE n.wa_number = $1 AND n.contact_number = $2 ORDER BY n.created_at DESC LIMIT 200`, [wa, c]);
  res.json({ items: rows.map(r => ({ id: Number(r.id), body: r.body, authorId: r.author_id != null ? Number(r.author_id) : null, authorName: r.author_name || 'Someone', createdAt: r.created_at })) });
}));
router.post('/contact-notes', requireAction(['chats.reply', 'customers.edit']), wrap('contact-notes', async (req, res) => {
  const wa = digits(req.body?.waNumber), c = digits(req.body?.contactNumber);
  const text = String(req.body?.body || '').trim();
  if (!wa || !c) throw bad('waNumber and contactNumber required');
  if (!text) throw bad('Write a note');
  if (text.length > 4000) throw bad('Note is too long (max 4000 characters)');
  if (!(await assertContactAccess(req, res, wa, c))) return;
  const { rows } = await pool.query(
    'INSERT INTO coexistence.contact_notes (wa_number, contact_number, body, author_id) VALUES ($1,$2,$3,$4) RETURNING *', [wa, c, text, req.user.id]);
  const r = rows[0];
  res.status(201).json({ id: Number(r.id), body: r.body, authorId: Number(req.user.id), authorName: req.user.displayName || req.user.username || 'You', createdAt: r.created_at });
}));
router.delete('/contact-notes/:id', requireAction(['chats.reply', 'customers.edit']), wrap('contact-notes', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM coexistence.contact_notes WHERE id = $1', [parseInt(req.params.id, 10) || 0]);
  if (!rows[0]) throw bad('Note not found', 404);
  if (!canManage(req) && Number(rows[0].author_id) !== Number(req.user.id)) throw bad('Only the writer or a business admin can delete this note', 403);
  await pool.query('DELETE FROM coexistence.contact_notes WHERE id = $1', [rows[0].id]);
  res.json({ ok: true });
}));

// ── Office hours + overdue alert ─────────────────────────────────────────────
async function supportSettings() {
  const { rows } = await pool.query('SELECT office_hours, request_timeout_minutes FROM coexistence.businesses WHERE id = $1', [getBusinessId()]);
  const hours = OH.normalize(rows[0] && rows[0].office_hours);
  return { officeHours: hours, requestTimeoutMinutes: rows[0]?.request_timeout_minutes ?? null, openNow: OH.isOpen(hours), nextOpen: OH.nextOpen(hours) };
}
router.get('/support-settings', requireAction(['chats.view', 'settings.view', 'settings.edit']), wrap('support-settings', async (req, res) => {
  res.json(await supportSettings());
}));
router.put('/support-settings', requireAction('settings.edit'), wrap('support-settings', async (req, res) => {
  const b = req.body || {};
  const hours = OH.normalize(b.officeHours);
  let timeout = b.requestTimeoutMinutes;
  if (timeout === '' || timeout == null || Number(timeout) === 0) timeout = null;
  else {
    timeout = parseInt(timeout, 10);
    if (!(timeout >= 1 && timeout <= 1440)) throw bad('Alert time must be between 1 and 1440 minutes');
  }
  await pool.query('UPDATE coexistence.businesses SET office_hours = $2, request_timeout_minutes = $3 WHERE id = $1',
    [getBusinessId(), JSON.stringify(hours), timeout]);
  res.json(await supportSettings());
}));

// ── Templates from a chat (24-hour window closed) ────────────────────────────
router.get('/chat-templates', requireAction('chats.reply'), wrap('chat-templates', async (req, res) => {
  const { resolveAccount } = require('../services/messageSender');
  const { account } = await resolveAccount({ fromPhoneNumber: digits(req.query.waNumber) });
  const { rows } = await pool.query(
    `SELECT id, name, language, category, body, header_type, samples FROM coexistence.message_templates
      WHERE upper(status) = 'APPROVED' AND ($1::bigint IS NULL OR whatsapp_account_id = $1) ORDER BY name`, [account ? account.id : null]);
  res.json({ items: rows.map(r => {
    const vars = [...new Set((String(r.body || '').match(/\{\{(\d+)\}\}/g) || []).map(v => v.replace(/\D/g, '')))].sort((a, b) => a - b);
    return { id: Number(r.id), name: r.name, language: r.language, category: r.category, body: r.body, headerType: r.header_type, variables: vars, samples: r.samples || null };
  }) });
}));

router.post('/messages/send-template', requireAction('chats.reply'), wrap('send-template', async (req, res) => {
  const { fromNumber, toNumber, templateId, values = {} } = req.body || {};
  if (!fromNumber || !toNumber || !templateId) throw bad('fromNumber, toNumber and templateId required');
  if (!(await assertContactAccess(req, res, fromNumber, toNumber))) return;
  const { resolveAccount, insertPendingRow } = require('../services/messageSender');
  const { enqueueSend } = require('../queue/sendQueue');
  const { buildTemplateComponents, resolveTemplateText } = require('../services/templateComponents');
  const { account, error } = await resolveAccount({ fromPhoneNumber: digits(fromNumber) });
  if (error || !account) throw bad(error || 'This WhatsApp number is not set up to send');
  const { rows } = await pool.query(
    `SELECT id, name, language, header_type, header_text, body, footer, buttons, samples, header_media_library_id, whatsapp_account_id, status
       FROM coexistence.message_templates WHERE id = $1`, [parseInt(templateId, 10) || 0]);
  const tpl = rows[0];
  if (!tpl) throw bad('Template not found', 404);
  if (String(tpl.status).toUpperCase() !== 'APPROVED') throw bad('Only approved templates can be sent');
  if (tpl.whatsapp_account_id && Number(tpl.whatsapp_account_id) !== Number(account.id)) throw bad('This template belongs to another WhatsApp number');
  const vals = values && typeof values === 'object' ? values : {};
  let headerMediaId = null;
  if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(String(tpl.header_type || '').toUpperCase()) && tpl.header_media_library_id) {
    try { headerMediaId = (await require('./mediaLibrary').syncMediaToAccount(tpl.header_media_library_id, account.id))?.metaMediaId || null; }
    catch (e) { console.error('[send-template] media resolve failed:', e.message); }
  }
  const components = buildTemplateComponents({ template: tpl, values: vals, headerMediaId });
  const localId = await insertPendingRow({
    account, toNumber, messageType: 'template', sentByUserId: req.user.id,
    messageBody: resolveTemplateText(tpl.body, vals, tpl.samples, null) || `Template: ${tpl.name}`,
    templateMeta: {
      header_type: tpl.header_type || 'NONE', header_text: tpl.header_text || null,
      header_media_library_id: tpl.header_media_library_id || null, footer: tpl.footer || null,
      buttons: Array.isArray(tpl.buttons) ? tpl.buttons : (tpl.buttons || []),
    },
  });
  await enqueueSend({ kind: 'template', accountId: account.id, to: digits(toNumber), localMessageId: localId,
    payload: { name: tpl.name, languageCode: tpl.language || 'en', components } });
  res.status(202).json({ ok: true, messageId: localId, status: 'sending' });
}));

// ── Team performance report ──────────────────────────────────────────────────
router.get('/reports/team', requireAction(['reports.view', 'team.view', 'team.manage']), wrap('team-report', async (req, res) => {
  const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 7));
  const bid = getBusinessId();
  const { rows } = await pool.query(
    `WITH members AS (
       SELECT m.user_id, COALESCE(u.display_name, u.username) AS name, m.role
         FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
        WHERE m.business_id = $1 AND m.is_active AND u.is_active AND u.role <> 'admin'),
     acc AS (
       SELECT accepted_by AS user_id, count(*) AS accepted,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM accepted_at - COALESCE(notified_at, created_at))) AS accept_secs
         FROM coexistence.chat_requests
        WHERE status = 'accepted' AND accepted_at > NOW() - ($2::int * INTERVAL '1 day') GROUP BY 1),
     sent AS (
       SELECT sent_by_user_id AS user_id, count(*) AS messages, count(DISTINCT contact_number) AS customers
         FROM coexistence.chat_history
        WHERE sent_by_user_id IS NOT NULL AND direction = 'outgoing' AND timestamp > NOW() - ($2::int * INTERVAL '1 day') GROUP BY 1),
     -- Reply speed: for each customer message in an assigned chat, time until that member's next reply.
     waits AS (
       SELECT c.assigned_user_id AS user_id,
              EXTRACT(EPOCH FROM (SELECT min(o.timestamp) FROM coexistence.chat_history o
                                   WHERE o.wa_number = i.wa_number AND o.contact_number = i.contact_number
                                     AND o.direction = 'outgoing' AND o.sent_by_user_id = c.assigned_user_id
                                     AND o.timestamp > i.timestamp) - i.timestamp) AS secs
         FROM coexistence.chat_history i
         JOIN coexistence.contacts c ON c.wa_number = i.wa_number AND c.contact_number = i.contact_number
        WHERE i.direction = 'incoming' AND c.assigned_user_id IS NOT NULL
          AND i.timestamp > NOW() - ($2::int * INTERVAL '1 day')),
     speed AS (SELECT user_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS reply_secs, count(*) FILTER (WHERE secs IS NULL) AS unanswered
                 FROM waits GROUP BY 1),
     open AS (SELECT assigned_user_id AS user_id, count(*) AS chats FROM coexistence.contacts WHERE assigned_user_id IS NOT NULL GROUP BY 1)
     SELECT m.user_id, m.name, m.role,
            COALESCE(acc.accepted, 0) AS accepted, acc.accept_secs,
            COALESCE(sent.messages, 0) AS messages, COALESCE(sent.customers, 0) AS customers,
            speed.reply_secs, COALESCE(speed.unanswered, 0) AS unanswered, COALESCE(open.chats, 0) AS assigned
       FROM members m
       LEFT JOIN acc ON acc.user_id = m.user_id LEFT JOIN sent ON sent.user_id = m.user_id
       LEFT JOIN speed ON speed.user_id = m.user_id LEFT JOIN open ON open.user_id = m.user_id
      ORDER BY COALESCE(sent.messages, 0) DESC, m.name`, [bid, days]);
  const { rows: w } = await pool.query(
    `SELECT count(*) FILTER (WHERE status = 'pending') AS waiting,
            count(*) FILTER (WHERE status = 'pending' AND escalated_at IS NOT NULL) AS overdue
       FROM coexistence.chat_requests`);
  const num = (v) => (v == null ? null : Math.round(Number(v)));
  res.json({
    days,
    waiting: Number(w[0].waiting), overdue: Number(w[0].overdue),
    members: rows.map(r => ({
      userId: Number(r.user_id), name: r.name, role: r.role,
      accepted: Number(r.accepted), medianAcceptSeconds: num(r.accept_secs),
      messages: Number(r.messages), customers: Number(r.customers),
      medianReplySeconds: num(r.reply_secs), unanswered: Number(r.unanswered), assignedChats: Number(r.assigned),
    })),
  });
}));

module.exports = router;
