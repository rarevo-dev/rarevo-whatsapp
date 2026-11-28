// Notification centre (platform level: a person's notifications from every business).
//   GET  /notifications?unread=1&limit=50     list + unread count
//   POST /notifications/read  { ids?: [], all?: true }
//   GET  /me/notification-settings            { email, emailConfigured }
//   PUT  /me/notification-settings { email }
//   POST /notifications/test-email            send yourself a test e-mail (real SMTP result)
const express = require('express');
const pool = require('../db');
const { runAsPlatform } = require('../tenant');
const { isConfigured, sendMail } = require('../util/mailer');
const router = express.Router();
const wrap = (fn) => async (req, res) => { try { await runAsPlatform(() => fn(req, res)); } catch (e) { console.error('[notify] route:', e.message); res.status(500).json({ error: 'Request failed' }); } };

router.get('/notifications', wrap(async (req, res) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const unreadOnly = req.query.unread === '1';
  const { rows } = await pool.query(
    `SELECT n.id, n.business_id, b.name AS business_name, n.kind, n.severity, n.title, n.body, n.link, n.read_at, n.emailed_at, n.email_error, n.created_at
       FROM coexistence.notifications n LEFT JOIN coexistence.businesses b ON b.id = n.business_id
      WHERE n.user_id = $1 ${unreadOnly ? 'AND n.read_at IS NULL' : ''}
      ORDER BY n.created_at DESC, n.id DESC LIMIT ${limit}`, [req.user.id]);
  const { rows: [c] } = await pool.query(`SELECT COUNT(*)::int AS n FROM coexistence.notifications WHERE user_id = $1 AND read_at IS NULL`, [req.user.id]);
  res.json({ unread: c.n, items: rows.map(r => ({ ...r, id: Number(r.id), business_id: r.business_id && Number(r.business_id) })) });
}));

router.post('/notifications/read', wrap(async (req, res) => {
  const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean).slice(0, 500);
  if (!(req.body && req.body.all) && !ids.length) return res.status(400).json({ error: 'Nothing to mark' });
  const { rowCount } = req.body.all
    ? await pool.query(`UPDATE coexistence.notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`, [req.user.id])
    : await pool.query(`UPDATE coexistence.notifications SET read_at = NOW() WHERE user_id = $1 AND id = ANY($2::bigint[]) AND read_at IS NULL`, [req.user.id, ids]);
  res.json({ marked: rowCount });
}));

router.get('/me/notification-settings', wrap(async (req, res) => {
  const { rows: [u] } = await pool.query(`SELECT email, email_notifications FROM coexistence.forgecrm_users WHERE id = $1`, [req.user.id]);
  res.json({ email: !!(u && u.email_notifications), address: u && u.email, emailConfigured: isConfigured() });
}));
router.put('/me/notification-settings', wrap(async (req, res) => {
  await pool.query(`UPDATE coexistence.forgecrm_users SET email_notifications = $2 WHERE id = $1`, [req.user.id, !!(req.body && req.body.email)]);
  res.json({ ok: true, email: !!(req.body && req.body.email) });
}));
router.post('/notifications/test-email', wrap(async (req, res) => {
  const { rows: [u] } = await pool.query(`SELECT email FROM coexistence.forgecrm_users WHERE id = $1`, [req.user.id]);
  const r = await sendMail({ to: u && u.email, subject: 'Rarevo test e-mail', text: 'E-mail notifications are working.' });
  res.status(r.ok ? 200 : 400).json(r.ok ? { ok: true } : { error: r.error });
}));

module.exports = { router };
