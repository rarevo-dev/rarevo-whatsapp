// Customer profile: everything about one customer on one screen (inside a business).
//   GET  /customers/:phone                 contact, leads, deals, follow-ups, automation runs, AI runs,
//                                          campaigns received, notes, recent messages + counts
//   POST /customers/:phone/notes { body }  add a note (customers.edit)
//   DELETE /customers/:phone/notes/:id     delete own note (or any, with customers.edit + admin role)
// Sales Agents (sees-own-only roles) only open customers assigned to them.
const express = require('express');
const pool = require('../db');
const { requireAction, seesAllChats } = require('../middleware/access');
const { normalizePhone } = require('../services/leadImport');
const router = express.Router();
const bad = (s, m) => Object.assign(new Error(m), { status: s, expose: true });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.expose) return res.status(e.status).json({ error: e.message }); console.error('[customers]', e.message); res.status(500).json({ error: 'Could not load the customer' }); } };

function phoneOf(raw) {
  const n = normalizePhone(raw, process.env.DEFAULT_COUNTRY_CODE || '91');
  const p = n.value || String(raw || '').replace(/\D/g, '');
  if (!/^\d{6,15}$/.test(p)) throw bad(400, 'Not a valid phone number');
  return p;
}
// Members who cannot see every chat (seesAllChats) only open customers assigned to them.
const ownOnly = async (req) => !seesAllChats(req);

router.get('/customers/:phone', requireAction(['customers.view', 'chats.view']), wrap(async (req, res) => {
  const phone = phoneOf(req.params.phone);
  const { rows: contacts } = await pool.query(
    `SELECT c.*, u.display_name AS assigned_name FROM coexistence.contacts c LEFT JOIN coexistence.forgecrm_users u ON u.id = c.assigned_user_id
      WHERE c.contact_number = $1 ORDER BY c.updated_at DESC NULLS LAST`, [phone]);
  const { rows: leads } = await pool.query(
    `SELECT l.id, l.name, l.email, l.status, l.source, l.product, l.requirement, l.enquiry_at, l.notes, l.tags, l.custom, l.assigned_user_id, u.display_name AS assigned_name, l.created_at
       FROM coexistence.leads l LEFT JOIN coexistence.forgecrm_users u ON u.id = l.assigned_user_id WHERE l.phone = $1 ORDER BY COALESCE(l.enquiry_at, l.created_at) DESC`, [phone]);
  if (!contacts.length && !leads.length) {
    const { rows: [m] } = await pool.query(`SELECT 1 FROM coexistence.chat_history WHERE contact_number = $1 LIMIT 1`, [phone]);
    if (!m) throw bad(404, 'No customer with this number in this business');
  }
  if (await ownOnly(req)) {
    const mine = contacts.some(c => Number(c.assigned_user_id) === Number(req.user.id)) || leads.some(l => Number(l.assigned_user_id) === Number(req.user.id));
    if (!mine) throw bad(403, 'This customer is assigned to someone else');
  }
  const q = (sql) => pool.query(sql, [phone]).then(r => r.rows).catch(e => { console.error('[customers] section failed:', e.message); return []; });
  const [counts, messages, deals, followUps, runs, agentRuns, campaigns, notes] = await Promise.all([
    q(`SELECT COUNT(*) FILTER (WHERE direction = 'incoming')::int AS received, COUNT(*) FILTER (WHERE direction = 'outgoing')::int AS sent,
              COUNT(*) FILTER (WHERE direction = 'outgoing' AND status = 'failed')::int AS failed,
              MIN(timestamp) AS first_at, MAX(timestamp) AS last_at, MAX(timestamp) FILTER (WHERE direction = 'incoming') AS last_incoming_at
         FROM coexistence.chat_history WHERE contact_number = $1`),
    q(`SELECT id, wa_number, direction, message_type, LEFT(message_body, 500) AS body, status, error_message, timestamp
         FROM coexistence.chat_history WHERE contact_number = $1 ORDER BY timestamp DESC LIMIT 30`),
    q(`SELECT d.id, d.title, d.value, d.currency, d.status, s.name AS stage, p.name AS pipeline, d.expected_close_date, d.updated_at
         FROM coexistence.deals d LEFT JOIN coexistence.pipeline_stages s ON s.id = d.stage_id LEFT JOIN coexistence.pipelines p ON p.id = d.pipeline_id
        WHERE d.contact_number = $1 ORDER BY d.updated_at DESC`),
    q(`SELECT e.id, s.name AS sequence, e.status, e.step_index, jsonb_array_length(s.steps) AS steps, e.next_run_at, e.stop_reason, e.created_at
         FROM coexistence.follow_up_enrollments e JOIN coexistence.follow_up_sequences s ON s.id = e.sequence_id WHERE e.phone = $1 ORDER BY e.created_at DESC LIMIT 20`),
    q(`SELECT e.id, c.name AS automation, e.status, e.error_message, e.started_at, e.completed_at
         FROM coexistence.automation_executions e LEFT JOIN coexistence.chatbots c ON c.id = e.automation_id WHERE e.contact_number = $1 ORDER BY e.started_at DESC LIMIT 20`),
    q(`SELECT r.id, a.name AS agent, r.status, LEFT(r.final_reply, 300) AS reply, r.error_message, r.started_at
         FROM coexistence.agent_runs r LEFT JOIN coexistence.agents a ON a.id = r.agent_id WHERE r.contact_number = $1 ORDER BY r.started_at DESC LIMIT 10`),
    q(`SELECT b.id, b.name, l.status, l.error_message, l.sent_at FROM coexistence.broadcast_logs l JOIN coexistence.broadcasts b ON b.id = l.broadcast_id
        WHERE l.sent_to = $1 AND l.action = 'BROADCAST' AND l.retried_at IS NULL ORDER BY l.sent_at DESC NULLS LAST LIMIT 20`),
    q(`SELECT n.id, n.body, n.created_at, n.created_by, u.display_name AS author FROM coexistence.customer_notes n
         LEFT JOIN coexistence.forgecrm_users u ON u.id = n.created_by WHERE n.contact_number = $1 ORDER BY n.created_at DESC`),
  ]);
  const c = counts[0] || {};
  const c0 = contacts[0] || {};
  res.json({
    phone,
    name: c0.name || c0.profile_name || (leads[0] && leads[0].name) || null,
    contact: contacts[0] ? { tags: c0.tags || [], customFields: c0.custom_fields || {}, assignedUserId: c0.assigned_user_id, assignedName: c0.assigned_name,
      optedOut: !!c0.opted_out, optedOutAt: c0.opted_out_at, createdAt: c0.created_at, waNumbers: contacts.map(x => x.wa_number), agentPaused: !!c0.agent_paused } : null,
    stats: { ...c, within24h: !!(c.last_incoming_at && Date.now() - new Date(c.last_incoming_at).getTime() < 24 * 3600 * 1000) },
    leads, deals, followUps, automationRuns: runs, agentRuns, campaigns, notes, messages,
  });
}));

router.post('/customers/:phone/notes', requireAction('customers.edit'), wrap(async (req, res) => {
  const phone = phoneOf(req.params.phone);
  const body = String((req.body && req.body.body) || '').trim();
  if (!body) throw bad(400, 'Write a note first');
  const { rows: [n] } = await pool.query(`INSERT INTO coexistence.customer_notes (contact_number, body, created_by) VALUES ($1,$2,(SELECT id FROM coexistence.forgecrm_users WHERE id = $3)) RETURNING id, body, created_at, created_by`,
    [phone, body.slice(0, 4000), req.user.id]);
  res.status(201).json({ note: { ...n, id: Number(n.id) } });
}));
router.delete('/customers/:phone/notes/:id', requireAction('customers.edit'), wrap(async (req, res) => {
  const { rows: [n] } = await pool.query(`SELECT created_by FROM coexistence.customer_notes WHERE id = $1`, [Number(req.params.id)]);
  if (!n) throw bad(404, 'Note not found');
  if (Number(n.created_by) !== Number(req.user.id) && req.user.role !== 'admin') {
    const { rows: [m] } = await pool.query(`SELECT role FROM coexistence.business_members WHERE user_id = $1`, [req.user.id]);
    if (!m || !['business_admin', 'business_manager', 'manager'].includes(m.role)) throw bad(403, 'You can only delete your own notes');
  }
  await pool.query(`DELETE FROM coexistence.customer_notes WHERE id = $1`, [Number(req.params.id)]);
  res.json({ ok: true });
}));

module.exports = { router };
