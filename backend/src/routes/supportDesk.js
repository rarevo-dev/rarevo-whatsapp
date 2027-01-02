// Support desk: one screen for the support team — alerts first, then my chats,
// customers' answers (flow choices + website forms) and follow-ups due today.
// Members who see all chats (managers, supervisors, chats.assign) also get the
// unassigned queue; everyone else only their own contacts. RLS keeps it to the business.
const { Router } = require('express');
const pool = require('../db');
const { requireAction, seesAllChats } = require('../middleware/access');
const { endsTalk } = require('../services/teamChats');

const router = Router();
const DAY = 24 * 3600 * 1000;

router.get('/support-desk', requireAction(['chats.view', 'chats.reply']), async (req, res) => {
  try {
    const uid = req.user.id;
    const all = seesAllChats(req);
    const [chats, answers, forms, follow, me] = await Promise.all([
      pool.query(
        `WITH last AS (
           SELECT DISTINCT ON (ch.wa_number, ch.contact_number) ch.wa_number, ch.contact_number, ch.direction, ch.message_body, ch.timestamp
             FROM coexistence.chat_history ch
            WHERE ch.timestamp > NOW() - INTERVAL '30 days' AND ch.message_type NOT IN ('status','reaction')
            ORDER BY ch.wa_number, ch.contact_number, ch.timestamp DESC)
         SELECT l.wa_number, l.contact_number, l.direction, l.message_body, l.timestamp,
                COALESCE(NULLIF(c.name, ''), c.profile_name) AS name, c.assigned_user_id,
                (l.direction = 'incoming' AND (c.handled_at IS NULL OR l.timestamp > c.handled_at) AND NOT ${endsTalk('l.message_body')}) AS needs_reply,
                (SELECT MAX(h.timestamp) FROM coexistence.chat_history h
                  WHERE h.wa_number = l.wa_number AND h.contact_number = l.contact_number AND h.direction = 'incoming') AS last_in
           FROM last l
           LEFT JOIN coexistence.contacts c ON c.wa_number = l.wa_number AND c.contact_number = l.contact_number
          WHERE c.assigned_user_id = $1 OR ($2 AND c.assigned_user_id IS NULL)
          ORDER BY l.timestamp DESC LIMIT 300`, [uid, all]),
      pool.query(
        `SELECT s.id, s.output_data->>'picked' AS picked, s.input_data->>'reply' AS reply, s.node_name, s.created_at,
                e.contact_number, a.name AS automation, COALESCE(NULLIF(c.name, ''), c.profile_name) AS name
           FROM coexistence.automation_execution_steps s
           JOIN coexistence.automation_executions e ON e.id = s.execution_id
           LEFT JOIN coexistence.chatbots a ON a.id = e.automation_id
           LEFT JOIN LATERAL (SELECT name, profile_name, assigned_user_id FROM coexistence.contacts x
                               WHERE x.contact_number = e.contact_number ORDER BY x.updated_at DESC NULLS LAST LIMIT 1) c ON TRUE
          WHERE s.node_type = 'choice' AND s.input_data ? 'reply' AND s.created_at > NOW() - INTERVAL '30 days'
            AND ($2 OR c.assigned_user_id = $1)
          ORDER BY s.id DESC LIMIT 25`, [uid, all]),
      pool.query(
        `SELECT l.id, l.name, l.phone, l.email, l.product, l.requirement, l.status, l.created_at, f.name AS form
           FROM coexistence.leads l JOIN coexistence.lead_forms f ON f.id = l.form_id
          WHERE l.created_at > NOW() - INTERVAL '30 days' AND ($2 OR l.assigned_user_id = $1)
          ORDER BY l.created_at DESC LIMIT 25`, [uid, all]),
      pool.query(
        `SELECT e.id, e.name, e.phone, e.next_run_at, e.step_index, s.name AS sequence
           FROM coexistence.follow_up_enrollments e
           JOIN coexistence.follow_up_sequences s ON s.id = e.sequence_id
           LEFT JOIN coexistence.leads l ON l.id = e.lead_id
          WHERE e.status = 'active' AND e.next_run_at < date_trunc('day', NOW()) + INTERVAL '1 day'
            AND ($2 OR l.assigned_user_id = $1)
          ORDER BY e.next_run_at ASC LIMIT 50`, [uid, all]),
      pool.query(`SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM coexistence.forgecrm_users WHERE id = $1`, [uid]),
    ]);
    const now = Date.now();
    const view = (r) => ({
      waNumber: r.wa_number, contactNumber: r.contact_number, name: r.name || null, lastMessage: r.message_body,
      lastAt: r.timestamp, lastFromCustomer: r.direction === 'incoming', needsReply: !!r.needs_reply, lastIn: r.last_in,
      mine: Number(r.assigned_user_id) === Number(uid), unassigned: r.assigned_user_id == null,
      windowOpen: !!(r.last_in && now - new Date(r.last_in).getTime() < DAY),
    });
    const rows = chats.rows.map(view);
    res.json({
      me: { id: uid, name: (me.rows[0] && me.rows[0].name) || '', role: req.businessRole || (all ? 'admin' : ''), seesAll: all },
      waiting: rows.filter(c => c.needsReply && c.windowOpen),
      needTemplate: rows.filter(c => c.mine && c.needsReply && !c.windowOpen) /* nobody answered in time */,
      myChats: rows.filter(c => c.mine).slice(0, 50),
      answers: answers.rows,
      formLeads: forms.rows,
      followUps: follow.rows,
    });
  } catch (err) {
    console.error('[support-desk] error:', err.message);
    res.status(500).json({ error: 'Failed to load the support dashboard' });
  }
});

module.exports = { router };
