// Centralised health-state writer for whatsapp_accounts. Called from the send
// queue worker (on Meta API failures) and from templates.submit. Lets the UI
// show a "Token expired, update now" banner instead of letting failures pile
// up silently.

const pool = require('../db');

/**
 * Classify an error from Meta and persist it on the account row.
 * @param {number|string} accountId
 * @param {'healthy'|'invalid_token'|'rate_limited'|'unknown_error'} status
 * @param {string} [message]
 */
async function markAccountHealth(accountId, status, message = null) {
  // null = the error was about one request (bad template edit, wrong variables, recipient
  // problem), not about the number itself: leave the number's health unchanged.
  if (!accountId || !status) return;
  try {
    if (status === 'healthy') {
      await pool.query(
        `UPDATE coexistence.whatsapp_accounts
            SET health_status = 'healthy',
                last_success_at = NOW(),
                last_error_message = NULL
          WHERE id = $1`,
        [accountId]
      );
    } else {
      const { rows: prev } = await pool.query(`SELECT business_id, health_status, display_phone_number, display_name FROM coexistence.whatsapp_accounts WHERE id = $1`, [accountId]);
      await pool.query(
        `UPDATE coexistence.whatsapp_accounts
            SET health_status = $1,
                last_error_at = NOW(),
                last_error_message = $2
          WHERE id = $3`,
        [status, (message || '').slice(0, 500), accountId]
      );
      // First time the number turns bad: tell the business's admins and the platform admins.
      const p0 = prev[0];
      if (p0 && p0.health_status !== status && p0.business_id) {
        const label = p0.display_phone_number || p0.display_name || `#${accountId}`;
        require('./notifications').notify({ businessId: Number(p0.business_id), roles: require('./notifications').ADMIN_ROLES, superAdmins: true, kind: 'whatsapp',
          severity: status === 'invalid_token' ? 'critical' : 'warning',
          title: status === 'invalid_token' ? `WhatsApp number ${label} is disconnected (token expired)` : `WhatsApp number ${label} has a problem`,
          body: `${(message || status).slice(0, 300)}${status === 'invalid_token' ? '\nMessages cannot be sent until the token is updated (Businesses → Connect WhatsApp).' : ''}`,
          link: 'admin-settings', dedupeKey: `wa:${accountId}:${status}:${new Date().toISOString().slice(0, 10)}` }).catch(() => {});
      }
    }
  } catch (err) {
    console.error('[accountHealth] update failed:', err.message);
  }
}

/**
 * Classify a thrown error from metaSend/metaTemplates into a health status.
 */
function classifyMetaError(err) {
  if (!err) return 'unknown_error';
  const code = Number(err.metaError?.code);
  if (err.status === 401 || code === 190) return 'invalid_token';
  if (err.status === 429 || [4, 80007, 130429, 131056].includes(code)) return 'rate_limited';
  // Problems with the NUMBER / account itself → mark it.
  if ([131031, 131042, 133010, 368, 10, 200, 3].includes(code)) return 'unknown_error';
  // Problems with ONE request (invalid parameter, template content/variables, the recipient,
  // 24-hour window…) → not the number's fault; don't turn it red.
  if (code === 100 || (code >= 131000 && code < 134000) || (err.status >= 400 && err.status < 500)) return null;
  // Network errors, Meta 5xx, unknown → mark so it's visible.
  return 'unknown_error';
}

module.exports = { markAccountHealth, classifyMetaError };
