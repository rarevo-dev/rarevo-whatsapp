// Chat requests: a conversation that needs a human is offered to every eligible
// team member at once; the first to accept gets it.
//
//   openRequest({ waNumber, contactNumber, reason, source, candidateUserIds })
//       Pauses the bot for that chat, creates (or reuses) the pending request,
//       notifies the candidates (bell + email) and pushes a live 'chat-request'
//       event so their popup appears.
//   acceptRequest(id, user)  → atomic: only one person can win. Assigns the chat.
//   listForUser(user, bizActions)  pending requests this person may accept.
//
// Must run inside a business context (tenant middleware / runInBusiness).
const pool = require('../db');
const bus = require('../events');
const { getBusinessId } = require('../tenant');
const P = require('../permissions');

const emit = (event, payload) => { try { bus.emit(event, payload); } catch { /* best-effort */ } };
const err = (status, message, extra = {}) => Object.assign(new Error(message), { status, expose: true, ...extra });

// Active members of this business who can reply to chats.
async function eligibleUserIds(businessId) {
  const { rows } = await pool.query(
    `SELECT m.user_id, m.role, m.permissions
       FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      WHERE m.business_id = $1 AND m.is_active AND u.is_active AND u.role <> 'admin'`, [businessId]);
  return rows.filter(r => P.effectiveBusinessActions(r.role, r.permissions).has('chats.reply')).map(r => Number(r.user_id));
}

function shape(r) {
  return {
    id: Number(r.id), waNumber: r.wa_number, contactNumber: r.contact_number, contactName: r.contact_name || null,
    reason: r.reason || null, source: r.source, status: r.status,
    acceptedBy: r.accepted_by != null ? Number(r.accepted_by) : null, acceptedByName: r.accepted_by_name || null,
    acceptedAt: r.accepted_at, createdAt: r.created_at,
  };
}

async function openRequest({ waNumber, contactNumber, reason = null, source = 'agent', candidateUserIds = [] }) {
  const businessId = getBusinessId();
  const allowed = await eligibleUserIds(businessId);
  const wanted = (Array.isArray(candidateUserIds) ? candidateUserIds : []).map(Number).filter(Boolean);
  // A pool picked in the agent/automation settings narrows the list; if none of them
  // can currently reply (removed, deactivated…), fall back to the whole team.
  let candidates = wanted.length ? allowed.filter(id => wanted.includes(id)) : allowed;
  if (!candidates.length) candidates = allowed;

  // The bot stops answering while a human is being found.
  await pool.query(
    `UPDATE coexistence.contacts
        SET agent_paused = TRUE, agent_paused_at = NOW(), agent_paused_reason = $3, agent_paused_by = $4, updated_at = NOW()
      WHERE wa_number = $1 AND contact_number = $2`,
    [waNumber, contactNumber, (reason || '').slice(0, 500) || null, source]);

  const { rows: c } = await pool.query(
    `SELECT COALESCE(name, profile_name) AS name FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2`,
    [waNumber, contactNumber]);
  const contactName = c[0]?.name || null;

  const { rows: ins } = await pool.query(
    `INSERT INTO coexistence.chat_requests (wa_number, contact_number, contact_name, reason, source, candidate_user_ids)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (business_id, wa_number, contact_number) WHERE status = 'pending' DO NOTHING
     RETURNING *`,
    [waNumber, contactNumber, contactName, (reason || '').slice(0, 500) || null, source, JSON.stringify(candidates)]);
  if (!ins[0]) {
    // Already waiting for someone; don't notify again.
    const { rows } = await pool.query(
      `SELECT * FROM coexistence.chat_requests WHERE wa_number = $1 AND contact_number = $2 AND status = 'pending'`, [waNumber, contactNumber]);
    return { request: rows[0] ? shape(rows[0]) : null, created: false };
  }
  const request = shape(ins[0]);
  emit('chat-request', { ...request, candidateUserIds: candidates });

  const who = contactName ? `${contactName} (+${contactNumber})` : `+${contactNumber}`;
  require('./notifications').notify({
    businessId, userIds: candidates, kind: 'chat_request', severity: 'warning',
    title: `Customer waiting: ${who}`,
    body: reason ? `Reason: ${reason}. Open Rarevo and press Accept to take this chat.` : 'Open Rarevo and press Accept to take this chat.',
    link: `chats/${waNumber}/${contactNumber}`, dedupeKey: `chat_request:${request.id}`,
  }).catch(() => {});
  return { request, created: true };
}

async function acceptRequest(id, user) {
  const businessId = getBusinessId();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Only the first accept matches status = 'pending'; everyone after gets 0 rows.
    const { rows } = await client.query(
      `UPDATE coexistence.chat_requests
          SET status = 'accepted', accepted_by = $2, accepted_at = NOW(), closed_at = NOW()
        WHERE id = $1 AND status = 'pending'
          AND (jsonb_array_length(candidate_user_ids) = 0 OR candidate_user_ids @> to_jsonb($2::bigint) OR $3)
        RETURNING *`,
      [id, user.id, P.isAdmin(user)]);
    if (!rows[0]) {
      const { rows: cur } = await client.query(
        `SELECT r.*, COALESCE(u.display_name, u.username) AS accepted_by_name
           FROM coexistence.chat_requests r LEFT JOIN coexistence.forgecrm_users u ON u.id = r.accepted_by WHERE r.id = $1`, [id]);
      await client.query('ROLLBACK');
      if (!cur[0]) throw err(404, 'This chat request no longer exists');
      if (cur[0].status === 'accepted') {
        throw err(409, Number(cur[0].accepted_by) === Number(user.id) ? 'You already accepted this chat' : `${cur[0].accepted_by_name || 'Someone else'} already accepted this chat`,
          { request: shape(cur[0]) });
      }
      if (cur[0].status === 'pending') throw err(403, 'This chat request was not offered to you');
      throw err(410, 'This chat request was cancelled');
    }
    const r = rows[0];
    await client.query(
      `UPDATE coexistence.contacts SET assigned_user_id = $3, agent_paused = TRUE, agent_paused_by = $4, updated_at = NOW()
        WHERE wa_number = $1 AND contact_number = $2`,
      [r.wa_number, r.contact_number, user.id, `manual:${user.id}`]);
    await client.query('COMMIT');
    const name = user.displayName || user.username || null;
    const request = shape({ ...r, accepted_by_name: name });
    emit('chat-request-closed', { ...request, businessId });
    emit('contact-assignment-changed', { waNumber: r.wa_number, contactNumber: r.contact_number, assignedUserId: user.id, businessId });
    return request;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

// Cancel the open request for a conversation (e.g. the chat was handed back to the bot).
async function cancelForConversation(waNumber, contactNumber) {
  const { rows } = await pool.query(
    `UPDATE coexistence.chat_requests SET status = 'cancelled', closed_at = NOW()
      WHERE wa_number = $1 AND contact_number = $2 AND status = 'pending' RETURNING *`, [waNumber, contactNumber]);
  for (const r of rows) emit('chat-request-closed', shape(r));
  return rows.length;
}

async function listForUser(user, { status = 'pending', limit = 50 } = {}) {
  const admin = P.isAdmin(user);
  const { rows } = await pool.query(
    `SELECT r.*, COALESCE(u.display_name, u.username) AS accepted_by_name
       FROM coexistence.chat_requests r LEFT JOIN coexistence.forgecrm_users u ON u.id = r.accepted_by
      WHERE r.status = $1
        AND ($2 OR jsonb_array_length(r.candidate_user_ids) = 0 OR r.candidate_user_ids @> to_jsonb($3::bigint))
      ORDER BY r.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT $4`,
    [status, admin, user.id, Math.min(200, limit)]);
  return rows.map(shape);
}

module.exports = { openRequest, acceptRequest, cancelForConversation, listForUser, eligibleUserIds };
