// Chat requests + the team member's "My work" dashboard. Runs inside one business.
//   GET  /chat-requests                 pending requests offered to me
//   POST /chat-requests/:id/accept      first one wins → 409 with who got it
//   POST /chat-requests                 ask the team for help on a chat (manual)
//   GET  /my-work                       my open requests, my assigned chats, today's numbers
const { Router } = require('express');
const pool = require('../db');
const { requireAction, assertContactAccess } = require('../middleware/access');
const { teamAnswered, endsTalk } = require('../services/teamChats');
const CR = require('../services/chatRequests');

const router = Router();
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (e) {
    if (e.expose) return res.status(e.status || 400).json({ error: e.message, request: e.request });
    console.error('[chat-requests]', e.message);
    res.status(500).json({ error: 'Chat request failed' });
  }
};

router.get('/chat-requests', requireAction('chats.reply'), wrap(async (req, res) => {
  res.json({ requests: await CR.listForUser(req.user) });
}));

router.post('/chat-requests/:id/accept', requireAction('chats.reply'), wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'Invalid request id' });
  res.json({ request: await CR.acceptRequest(id, req.user) });
}));

// "Already handled": someone spoke to the customer outside Rarevo. For a waiting request, or for any chat I may open.
router.post('/chat-requests/:id/handled', requireAction('chats.reply'), wrap(async (req, res) => {
  const { rows: [r] } = await pool.query(`SELECT wa_number, contact_number FROM coexistence.chat_requests WHERE id = $1 AND status = 'pending'`, [/^\d{1,15}$/.test(req.params.id) ? Number(req.params.id) : 0]);
  if (!r) return res.status(409).json({ error: 'This request is already closed' });
  await teamAnswered(r.wa_number, r.contact_number, { userId: req.user.id, handled: true });
  return res.json({ ok: true });
}));
router.post('/chat-handled', requireAction('chats.reply'), wrap(async (req, res) => {
  const wa = String(req.body?.waNumber || '').replace(/\D/g, ''); const contact = String(req.body?.contactNumber || '').replace(/\D/g, '');
  if (!wa || !contact) return res.status(400).json({ error: 'Choose a chat' });
  if (!(await assertContactAccess(req, res, wa, contact))) return undefined;
  await teamAnswered(wa, contact, { userId: req.user.id, handled: true });
  return res.json({ ok: true });
}));

router.post('/chat-requests', requireAction(['chats.reply', 'chats.assign']), wrap(async (req, res) => {
  const { waNumber, contactNumber, reason } = req.body || {};
  if (!waNumber || !contactNumber) return res.status(400).json({ error: 'waNumber and contactNumber are required' });
  const r = await CR.openRequest({ waNumber: String(waNumber), contactNumber: String(contactNumber), reason, source: 'manual' });
  res.status(r.created ? 201 : 200).json(r);
}));

router.get('/my-work', requireAction(['chats.view', 'chats.reply']), wrap(async (req, res) => {
  const uid = req.user.id;
  const [pending, mine, today] = await Promise.all([
    CR.listForUser(req.user),
    pool.query(
      `SELECT c.wa_number, c.contact_number, COALESCE(c.name, c.profile_name) AS name, c.agent_paused,
              lm.message_body AS last_body, lm.direction AS last_direction, lm.at AS last_at,
              (lm.direction = 'incoming' AND (c.handled_at IS NULL OR lm.at > c.handled_at) AND NOT ${endsTalk('lm.message_body')}) AS needs_reply
         FROM coexistence.contacts c
         LEFT JOIN LATERAL (
           SELECT h.message_body, h.direction, COALESCE(h.timestamp, h.created_at) AS at
             FROM coexistence.chat_history h
            WHERE h.wa_number = c.wa_number AND h.contact_number = c.contact_number AND h.message_type NOT IN ('status','reaction')
            ORDER BY COALESCE(h.timestamp, h.created_at) DESC LIMIT 1) lm ON TRUE
        WHERE c.assigned_user_id = $1
        ORDER BY lm.at DESC NULLS LAST LIMIT 50`, [uid]),
    pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM coexistence.chat_requests WHERE accepted_by = $1 AND accepted_at >= date_trunc('day', NOW())) AS accepted_today,
         (SELECT COUNT(*)::int FROM coexistence.contacts WHERE assigned_user_id = $1) AS assigned_total`, [uid]),
  ]);
  const chats = mine.rows.map(r => ({
    waNumber: r.wa_number, contactNumber: r.contact_number, name: r.name, botPaused: !!r.agent_paused,
    lastMessage: r.last_body, lastDirection: r.last_direction, lastAt: r.last_at,
    waitingForReply: !!r.needs_reply,
  }));
  res.json({
    pending, chats,
    stats: { pending: pending.length, ...today.rows[0], waitingForReply: chats.filter(c => c.waitingForReply).length },
  });
}));

module.exports = { router };
