// Chat requests + the team member's "My work" dashboard. Runs inside one business.
//   GET  /chat-requests                 pending requests offered to me
//   POST /chat-requests/:id/accept      first one wins → 409 with who got it
//   POST /chat-requests                 ask the team for help on a chat (manual)
//   GET  /my-work                       my open requests, my assigned chats, today's numbers
const { Router } = require('express');
const pool = require('../db');
const { requireAction } = require('../middleware/access');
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
              lm.message_body AS last_body, lm.direction AS last_direction, lm.at AS last_at
         FROM coexistence.contacts c
         LEFT JOIN LATERAL (
           SELECT h.message_body, h.direction, COALESCE(h.timestamp, h.created_at) AS at
             FROM coexistence.chat_history h
            WHERE h.wa_number = c.wa_number AND h.contact_number = c.contact_number AND h.message_type <> 'status'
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
    waitingForReply: r.last_direction === 'incoming',
  }));
  res.json({
    pending, chats,
    stats: { pending: pending.length, ...today.rows[0], waitingForReply: chats.filter(c => c.waitingForReply).length },
  });
}));

module.exports = { router };
