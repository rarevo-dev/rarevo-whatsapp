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
const { capActions, featureSet } = require('../features');

const emit = (event, payload) => { try { bus.emit(event, payload); } catch { /* best-effort */ } };
const err = (status, message, extra = {}) => Object.assign(new Error(message), { status, expose: true, ...extra });

// Active members of this business who can reply to chats.
async function eligibleUserIds(businessId) {
  const { rows } = await pool.query(
    `SELECT m.user_id, m.role, m.permissions, (SELECT b.features FROM coexistence.businesses b WHERE b.id = m.business_id) AS features
       FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      WHERE m.business_id = $1 AND m.is_active AND u.is_active AND u.role <> 'admin'`, [businessId]);
  return rows.filter(r => capActions(P.effectiveBusinessActions(r.role, r.permissions), r.features).has('chats.reply')).map(r => Number(r.user_id));
}

function shape(r) {
  return {
    id: Number(r.id), waNumber: r.wa_number, contactNumber: r.contact_number, contactName: r.contact_name || null,
    reason: r.reason || null, source: r.source, status: r.status,
    acceptedBy: r.accepted_by != null ? Number(r.accepted_by) : null, acceptedByName: r.accepted_by_name || null,
    acceptedAt: r.accepted_at, createdAt: r.created_at,
  };
}

// Popup + bell + e-mail for the people who may accept.
function announce(businessId, request, candidates) {
  emit('chat-request', { ...request, candidateUserIds: candidates, businessId: Number(businessId) });
  const who = request.contactName ? `${request.contactName} (+${request.contactNumber})` : `+${request.contactNumber}`;
  require('./notifications').notify({
    businessId, userIds: candidates, kind: 'chat_request', severity: 'warning',
    title: `Customer waiting: ${who}`,
    body: request.reason ? `Reason: ${request.reason}. Open Rarevo and press Accept to take this chat.` : 'Open Rarevo and press Accept to take this chat.',
    link: `chats/${request.waNumber}/${request.contactNumber}`, dedupeKey: `chat_request:${request.id}`,
  }).catch(() => {});
  // The super admin sees it in the bell from any page (no e-mail for every lead).
  require('./notifications').notify({ businessId, superAdmins: true, email: false, kind: 'chat_request', severity: 'warning', title: `Customer waiting: ${who}`,
    body: request.reason ? `Reason: ${request.reason}` : null, link: `chats/${request.waNumber}/${request.contactNumber}`, dedupeKey: `chat_request:${request.id}` }).catch(() => {});
}

/** Does this business share chats between several people? (Super Admin: Login and options → Support team) */
async function teamSupportOn(businessId) {
  const { rows } = await require('../tenant').runAsPlatform(() => pool.query('SELECT features FROM coexistence.businesses WHERE id = $1', [businessId]));
  const on = featureSet(rows[0]?.features);
  return !on || on.has('support-desk');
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

  // No support team: there is nobody to choose between, so just tell the people who answer chats.
  if (!(await teamSupportOn(businessId))) {
    const who = contactName ? `${contactName} (+${contactNumber})` : `+${contactNumber}`;
    require('./notifications').notify({ businessId, userIds: candidates, superAdmins: !candidates.length, kind: 'chat_request', severity: 'warning',
      title: `Customer wants to talk to you: ${who}`, body: reason ? `Reason: ${reason}` : 'Open the chat to reply.', link: `chats/${waNumber}/${contactNumber}`,
      dedupeKey: `chat_direct:${waNumber}:${contactNumber}:${new Date().toISOString().slice(0, 13)}` }).catch(() => {});
    return { request: null, created: true, direct: true };
  }

  const { rows: ins } = await pool.query(
    `INSERT INTO coexistence.chat_requests (wa_number, contact_number, contact_name, reason, source, candidate_user_ids, notified_at)
     VALUES ($1,$2,$3,$4,$5,$6,NOW())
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
  // Outside office hours the request waits quietly; the sweeper announces it when the business opens.
  const hours = await require('./officeHours').getForBusiness(businessId);
  if (hours.holdRequests && !require('./officeHours').isOpen(hours)) {
    await pool.query('UPDATE coexistence.chat_requests SET notified_at = NULL WHERE id = $1', [request.id]);
    return { request, created: true, held: true };
  }
  announce(businessId, request, candidates);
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
        RETURNING *`,
      [id, user.id]);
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
      throw err(410, 'This chat request was cancelled');
    }
    const r = rows[0];
    await client.query(
      `UPDATE coexistence.contacts SET assigned_user_id = $3, agent_paused = TRUE, agent_paused_by = $4, updated_at = NOW()
        WHERE wa_number = $1 AND contact_number = $2`,
      [r.wa_number, r.contact_number, user.id, `manual:${user.id}`]);
    // The lead goes to the same person, unless someone already has it.
    await client.query(`UPDATE coexistence.leads SET assigned_user_id = $2, updated_at = NOW() WHERE phone = regexp_replace($1, '\\D', '', 'g') AND assigned_user_id IS NULL`, [r.contact_number, user.id]);
    await client.query('COMMIT');
    const name = user.displayName || user.username || null;
    const request = shape({ ...r, accepted_by_name: name });
    await require('../tenant').runAsPlatform(() => pool.query('UPDATE coexistence.notifications SET read_at = NOW() WHERE business_id = $1 AND dedupe_key = ANY($2) AND read_at IS NULL', [businessId, [`chat_request:${r.id}`, `chat_request_overdue:${r.id}`]])).catch(e => console.error('[chat-requests] notifications:', e.message));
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
  for (const r of rows) emit('chat-request-closed', { ...shape(r), businessId: getBusinessId() });
  return rows.length;
}

/** Somebody already answered this customer: the request closes for everyone and its notifications count as read.
 *  Answered in Rarevo: that person takes the chat, as if they had pressed Accept. Requests made after `at` stay open. */
async function closeAnswered(waNumber, contactNumber, { userId = null, at = new Date() } = {}) {
  const businessId = getBusinessId();
  const { rows } = await pool.query(
    `UPDATE coexistence.chat_requests r SET status = CASE WHEN $3::bigint IS NULL THEN 'cancelled' ELSE 'accepted' END, accepted_by = $3, accepted_at = CASE WHEN $3::bigint IS NULL THEN NULL ELSE NOW() END, closed_at = NOW()
      WHERE wa_number = $1 AND contact_number = $2 AND status = 'pending' AND created_at <= $4::timestamptz + INTERVAL '2 seconds'
      RETURNING *, (SELECT COALESCE(u.display_name, u.username) FROM coexistence.forgecrm_users u WHERE u.id = $3) AS accepted_by_name`, [waNumber, contactNumber, userId, at]);
  if (!rows.length) return 0;
  if (userId) {
    await pool.query(`UPDATE coexistence.contacts SET assigned_user_id = COALESCE(assigned_user_id, $3), updated_at = NOW() WHERE wa_number = $1 AND contact_number = $2`, [waNumber, contactNumber, userId]);
    await pool.query(`UPDATE coexistence.leads SET assigned_user_id = $2, updated_at = NOW() WHERE phone = regexp_replace($1, '\\D', '', 'g') AND assigned_user_id IS NULL`, [contactNumber, userId]);
  }
  const keys = rows.flatMap(r => [`chat_request:${r.id}`, `chat_request_overdue:${r.id}`]);
  await require('../tenant').runAsPlatform(() => pool.query('UPDATE coexistence.notifications SET read_at = NOW() WHERE business_id = $1 AND dedupe_key = ANY($2) AND read_at IS NULL', [businessId, keys]));
  for (const r of rows) emit('chat-request-closed', { ...shape(r), businessId });
  return rows.length;
}

/** Until someone accepts, everyone who can reply in this business sees it, also people added later.
 *  candidate_user_ids only says who got the bell and the e-mail. */
async function listForUser(user, { status = 'pending', limit = 50 } = {}) {
  const { rows } = await pool.query(
    `SELECT r.*, COALESCE(u.display_name, u.username) AS accepted_by_name
       FROM coexistence.chat_requests r LEFT JOIN coexistence.forgecrm_users u ON u.id = r.accepted_by
      WHERE r.status = $1
      ORDER BY r.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT $2`,
    [status, Math.min(200, limit)]);
  return rows.map(shape);
}

// Every minute, per business:
//  1. announce requests held overnight once office hours open;
//  2. alert the business admins when a request waits longer than request_timeout_minutes.
async function sweep() {
  const businessId = getBusinessId();
  const OH = require('./officeHours');
  const { rows: biz } = await pool.query('SELECT office_hours, request_timeout_minutes FROM coexistence.businesses WHERE id = $1', [businessId]);
  if (!biz[0]) return { announced: 0, escalated: 0 };
  const hours = OH.normalize(biz[0].office_hours);
  let announced = 0, escalated = 0;
  if (OH.isOpen(hours)) {
    const { rows } = await pool.query(
      `UPDATE coexistence.chat_requests SET notified_at = NOW()
        WHERE status = 'pending' AND notified_at IS NULL RETURNING *`);
    for (const r of rows) { announce(businessId, shape(r), (r.candidate_user_ids || []).map(Number)); announced++; }
  }
  const mins = Number(biz[0].request_timeout_minutes);
  if (mins > 0) {
    const { rows } = await pool.query(
      `UPDATE coexistence.chat_requests SET escalated_at = NOW()
        WHERE status = 'pending' AND escalated_at IS NULL AND notified_at IS NOT NULL
          AND notified_at < NOW() - ($1::int * INTERVAL '1 minute') RETURNING *`, [mins]);
    for (const r0 of rows) {
      const r = shape(r0);
      const who = r.contactName ? `${r.contactName} (+${r.contactNumber})` : `+${r.contactNumber}`;
      await require('./notifications').notify({
        businessId, roles: ['business_admin', 'business_manager', 'supervisor'], kind: 'chat_request_overdue', severity: 'critical',
        title: `Nobody accepted ${who} in ${mins} min`,
        body: 'A customer is still waiting for a team member. Open the chat to take it or assign someone.',
        link: `chats/${r.waNumber}/${r.contactNumber}`, dedupeKey: `chat_request_overdue:${r.id}`,
      });
      emit('chat-request-overdue', { ...r, businessId });
      escalated++;
    }
  }
  return { announced, escalated };
}

module.exports = { sweep, openRequest, acceptRequest, cancelForConversation, closeAnswered, listForUser, eligibleUserIds };
