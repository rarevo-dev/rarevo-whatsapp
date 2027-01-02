// Central outbound orchestration. ALL message-sending paths funnel through here:
//   - Chat reply input  (routes/messages.js → POST /messages/send)
//   - Broadcast launch  (routes/broadcasts.js → /:id/send)
//   - Automation engine (engine/automationEngine.executeMessageNode)
//   - Template test     (routes/templates.js → /:id/test-send)
//
// Flow:
//   1. Insert optimistic chat_history row (status='sending', local message_id)
//   2. Enqueue BullMQ job (sendQueue.enqueueSend)
//   3. Worker calls Meta, then updates the row in place:
//        success → message_id = real wamid, status = 'sent'
//        failure → status = 'failed', error_message populated

const crypto = require('crypto');
const pool = require('../db');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { safeTz } = require('../util/timezone');
const { getAccountByPhoneNumber, getAccountWithToken, getSingleAccount } = require('../routes/whatsappAccounts');

function localMessageId() {
  // Distinct from Meta's wamid format so we can tell them apart in logs
  return `local-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
}


/**
 * Outgoing-message caps per business:
 *   businesses.daily_message_limit   (NULL = unlimited) — resets at midnight in the business timezone
 *   businesses.monthly_message_limit (NULL = unlimited) — resets on the 1st, business timezone
 * What counts: outgoing messages whose status is not 'failed' (sent, delivered, read and
 * still-pending 'sending' rows). Failed sends never count. Each message is one chat_history row,
 * so nothing is counted twice. Inbound messages are never limited.
 *
 * Returns { limit, used, reached, period, daily:{limit,used}, monthly:{limit,used} } where
 * limit/used/period describe the cap that is blocking (or, if none is, the daily cap).
 * Never throws on lookup problems (fails open).
 */
async function dailyLimitStatus() {
  const open = { limit: null, used: 0, reached: false, period: null,
    daily: { limit: null, used: 0 }, monthly: { limit: null, used: 0 } };
  try {
    const bid = getBusinessId();
    if (!bid) return open;
    const { rows } = await runAsPlatform(() => pool.query(
      `SELECT daily_message_limit AS dlim, monthly_message_limit AS mlim, timezone
         FROM coexistence.businesses WHERE id = $1`, [bid]));
    const dlim = rows[0]?.dlim || null;
    const mlim = rows[0]?.mlim || null;
    if (!dlim && !mlim) return open;
    const tz = safeTz(rows[0].timezone);
    const u = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE timestamp >= (date_trunc('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1))::int AS d,
         COUNT(*)::int AS m
       FROM coexistence.chat_history
      WHERE direction = 'outgoing' AND status <> 'failed'
        AND timestamp >= (date_trunc('month', NOW() AT TIME ZONE $1) AT TIME ZONE $1)`, [tz]);
    const dUsed = u.rows[0].d, mUsed = u.rows[0].m;
    const dReached = !!dlim && dUsed >= dlim;
    const mReached = !!mlim && mUsed >= mlim;
    const status = { daily: { limit: dlim, used: dUsed }, monthly: { limit: mlim, used: mUsed } };
    // Monthly is the stricter, longer-lasting block — report it first when both are hit.
    if (mReached) return { ...status, limit: mlim, used: mUsed, reached: true, period: 'monthly' };
    if (dReached) return { ...status, limit: dlim, used: dUsed, reached: true, period: 'daily' };
    return { ...status, limit: dlim || mlim, used: dlim ? dUsed : mUsed, reached: false, period: dlim ? 'daily' : 'monthly' };
  } catch (err) {
    console.error('[messageSender] limit check failed (allowing send):', err.message);
    return open;
  }
}

function limitMessage(st) {
  if (st.period === 'monthly') {
    return `Monthly message limit reached (${st.used}/${st.limit} this month). Sending resumes next month, or ask the admin to raise the limit.`;
  }
  return `Daily message limit reached (${st.used}/${st.limit} today). Sending resumes tomorrow, or ask the admin to raise the limit.`;
}

function limitCode(st) { return st.period === 'monthly' ? 'MONTHLY_LIMIT' : 'DAILY_LIMIT'; }

/**
 * Resolve credentials for a sender. Accepts either an explicit accountId or a
 * fromPhoneNumber. Returns { account, error } — never throws.
 */
async function resolveAccount({ accountId, fromPhoneNumber }) {
  try {
    let acc = null;
    if (accountId) acc = await getAccountWithToken(accountId);
    else if (fromPhoneNumber) acc = await getAccountByPhoneNumber(fromPhoneNumber);
    // Fallback to the business's default number ONLY when it is unambiguous: no sender was
    // specified, or a phone lookup missed while the business has exactly one number (e.g. its
    // display number isn't resolved from Meta yet). An unknown accountId, or a missed phone with
    // several numbers connected, is an error, so we never send from the wrong number.
    if (!acc && !accountId) {
      const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM coexistence.whatsapp_accounts');
      if (!fromPhoneNumber || rows[0].n === 1) acc = await getSingleAccount();
    }
    if (!acc) return { error: `No WhatsApp Business account registered for ${fromPhoneNumber || `id=${accountId}`}` };
    if (!acc.isActive) return { error: `WhatsApp Business account "${acc.displayName}" is inactive` };
    if (!acc.accessToken) return { error: 'Access token missing (re-enter in Settings)' };
    const lim = await dailyLimitStatus();
    if (lim.reached) return { error: limitMessage(lim), code: limitCode(lim) };
    return { account: acc };
  } catch (err) {
    return { error: err.message || 'Account lookup failed' };
  }
}

/**
 * Insert an optimistic chat_history row that the UI shows as "sending…".
 * Returns the local message_id used so caller can correlate later updates.
 */
async function insertPendingRow({ account, toNumber, messageType, messageBody, mediaUrl = null, mediaMime = null, templateMeta = null, contextMessageId = null, sentByUserId = null }) {
  // Hard gate for every message (covers broadcast loops that resolve the account once).
  const lim = await dailyLimitStatus();
  if (lim.reached) { const e = new Error(limitMessage(lim)); e.code = limitCode(lim); throw e; }
  // Sent by a person, not by an automation: a waiting flow stops and the customer no longer counts as waiting.
  if (sentByUserId) {
    await require('./teamChats').teamAnswered(account.displayPhoneNumber.replace(/\D/g, ''), String(toNumber).replace(/\D/g, ''), { userId: Number(sentByUserId) })
      .catch(e => console.error('[messageSender] team answered:', e.message));
  }
  const messageId = localMessageId();
  await pool.query(
    `INSERT INTO coexistence.chat_history
       (message_id, phone_number_id, wa_number, contact_number, to_number,
        direction, message_type, message_body, raw_payload,
        media_url, media_mime_type, status, timestamp, template_meta, context_message_id, sent_by_user_id)
     VALUES ($1,$2,$3,$4,$5,'outgoing',$6,$7,$8,$9,$10,'sending',NOW(),$11,$12,$13)`,
    [
      messageId,
      account.phoneNumberId,
      account.displayPhoneNumber.replace(/\D/g, ''),
      String(toNumber).replace(/\D/g, ''),
      String(toNumber).replace(/\D/g, ''),
      messageType,
      messageBody || null,
      JSON.stringify({ origin: 'outbound', queued_at: new Date().toISOString() }),
      mediaUrl,
      mediaMime,
      templateMeta ? JSON.stringify(templateMeta) : null,
      contextMessageId || null,
      sentByUserId ? Number(sentByUserId) : null,
    ]
  );
  return messageId;
}

/**
 * Mark a previously-inserted row as accepted by Meta, swapping in the real wamid.
 */
async function markSent(localId, wamid) {
  // local_message_id keeps the optimistic id so an automation step logged
  // under it can always be linked to the real wamid, whichever lands first.
  await pool.query(
    `UPDATE coexistence.chat_history
        SET message_id = $1, status = 'sent', error_message = NULL, local_message_id = $2, sent_at = NOW()
      WHERE message_id = $2`,
    [wamid, localId]
  );
  await linkStepsToWamid(localId);
}

// Point automation steps logged under a local id at the real wamid, so delivery,
// read, failed receipts and button taps reach the step (Executions status
// filter + automation stats). Safe to call from either side, any number of times.
async function linkStepsToWamid(localId) {
  if (!localId) return;
  await pool.query(
    `UPDATE coexistence.automation_execution_steps s
        SET wa_message_id = ch.message_id,
            wa_message_status = CASE WHEN ch.status IN ('failed') THEN 'failed' ELSE 'sent' END
       FROM coexistence.chat_history ch
      WHERE ch.local_message_id = $1 AND s.wa_message_id = $1`,
    [localId]
  ).catch(() => {});
  // Rejected by Meta before the step was written: copy the failed status.
  await pool.query(
    `UPDATE coexistence.automation_execution_steps s SET wa_message_status = 'failed'
       FROM coexistence.chat_history ch
      WHERE ch.message_id = $1 AND ch.status = 'failed' AND s.wa_message_id = $1`,
    [localId]
  ).catch(() => {});
}

/**
 * Mark a row as failed (Meta rejected, network error, etc).
 */
async function markFailed(localId, errorMessage) {
  await pool.query(
    `UPDATE coexistence.chat_history
        SET status = 'failed', error_message = $1, failed_at = NOW()
      WHERE message_id = $2`,
    [(errorMessage || 'send failed').slice(0, 500), localId]
  );
  await pool.query(
    `UPDATE coexistence.automation_execution_steps SET wa_message_status = 'failed' WHERE wa_message_id = $1`,
    [localId]
  ).catch(() => {});
}

/**
 * Return seconds-since the last incoming message from `contactNumber` to
 * `accountPhoneNumberId`. Returns null if no inbound message exists.
 * Meta's "customer service window" is 24h = 86400s.
 */
async function secondsSinceLastIncoming({ accountPhoneNumberId, contactNumber }) {
  const norm = String(contactNumber).replace(/\D/g, '');
  const { rows } = await pool.query(
    `SELECT EXTRACT(EPOCH FROM (NOW() - MAX(timestamp))) AS seconds
       FROM coexistence.chat_history
      WHERE phone_number_id = $1
        AND contact_number = $2
        AND direction = 'incoming'`,
    [accountPhoneNumberId, norm]
  );
  const s = rows[0]?.seconds;
  return s != null ? Math.floor(s) : null;
}

module.exports = {
  linkStepsToWamid,
  dailyLimitStatus,
  resolveAccount,
  insertPendingRow,
  markSent,
  markFailed,
  secondsSinceLastIncoming,
  localMessageId,
};
