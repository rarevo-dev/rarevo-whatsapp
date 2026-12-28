// Health & Errors: one place that lists every problem the app already records, per business.
//
// Nothing new is logged here. Each category reads its own table:
//   number      whatsapp_accounts with a bad health status (expired token, Meta errors)
//   message     chat_history messages that Meta reported as failed
//   automation  automation_executions that ended in error
//   broadcast   broadcast_logs rows that failed
//   template    message_templates rejected / paused / disabled by Meta
//   agent       agent_runs that failed
// "Solved" is remembered in issue_resolutions (migration 065). Runs at PLATFORM level with an
// explicit business_id filter on every query.

const pool = require('../db');
const { runAsPlatform } = require('../tenant');

const WINDOW_DAYS = 30; // message-like problems older than this drop off the page

const CATEGORIES = [
  { key: 'number', label: 'WhatsApp number' },
  { key: 'message', label: 'Message sending' },
  { key: 'automation', label: 'Automations' },
  { key: 'broadcast', label: 'Broadcasts' },
  { key: 'template', label: 'Templates' },
  { key: 'agent', label: 'AI agents' },
  { key: 'follow_up', label: 'Follow-ups' },
  { key: 'system', label: 'App errors' },
];

// Each query returns: business_id, source_id, title, detail, at, ref
const SOURCES = {
  number: `
    SELECT business_id, id::text AS source_id,
           COALESCE(NULLIF(display_phone_number,''), display_name) AS title,
           COALESCE(CASE WHEN meta_status->>'level' IN ('partial','blocked') THEN CONCAT_WS('. ', meta_status->>'title', meta_status->'reasons'->0->>'title', meta_status->'reasons'->0->>'fix') END, last_error_message, health_status) AS detail,
           COALESCE(meta_checked_at, last_error_at, updated_at) AS at, health_status AS ref
      FROM coexistence.whatsapp_accounts
     WHERE (health_status NOT IN ('healthy','unknown') OR meta_status->>'level' IN ('partial','blocked')) AND business_id = ANY($1)`,
  message: `
    SELECT business_id, id::text AS source_id,
           'To +' || contact_number AS title,
           COALESCE(error_message, 'Message failed to send') AS detail,
           COALESCE(timestamp, created_at) AS at, wa_number AS ref
      FROM coexistence.chat_history
     WHERE status = 'failed' AND COALESCE(timestamp, created_at) > NOW() - INTERVAL '${WINDOW_DAYS} days'
       AND business_id = ANY($1)`,
  automation: `
    SELECT e.business_id, e.id::text AS source_id,
           COALESCE(c.name, 'Automation #' || e.automation_id) AS title,
           COALESCE(e.error_message, 'Automation stopped with an error') AS detail,
           COALESCE(e.completed_at, e.created_at) AS at, e.automation_id::text AS ref
      FROM coexistence.automation_executions e
      LEFT JOIN coexistence.chatbots c ON c.id = e.automation_id
     WHERE e.status IN ('error','failed') AND e.created_at > NOW() - INTERVAL '${WINDOW_DAYS} days'
       AND e.business_id = ANY($1)`,
  broadcast: `
    SELECT l.business_id, l.id::text AS source_id,
           'Broadcast #' || l.broadcast_id || ' → ' || l.sent_to AS title,
           COALESCE(l.error_message, 'Broadcast message failed') AS detail,
           l.sent_at AS at, l.broadcast_id::text AS ref
      FROM coexistence.broadcast_logs l
     WHERE upper(l.status) = 'FAILED' AND l.retried_at IS NULL AND l.sent_at > NOW() - INTERVAL '${WINDOW_DAYS} days'
       AND l.business_id = ANY($1)`,
  template: `
    SELECT business_id, id::text AS source_id, name || ' (' || language || ')' AS title,
           status || COALESCE(': ' || rejection_reason, '') AS detail,
           COALESCE(updated_at, created_at) AS at, status AS ref
      FROM coexistence.message_templates
     WHERE status IN ('REJECTED','PAUSED','DISABLED') AND business_id = ANY($1)`,
  agent: `
    SELECT r.business_id, r.id::text AS source_id,
           COALESCE(a.name, 'Agent #' || r.agent_id) || ' → +' || r.contact_number AS title,
           COALESCE(r.error_message, 'AI agent run failed') AS detail,
           COALESCE(r.ended_at, r.started_at) AS at, r.agent_id::text AS ref
      FROM coexistence.agent_runs r
      LEFT JOIN coexistence.agents a ON a.id = r.agent_id
     WHERE r.status = 'failed' AND r.started_at > NOW() - INTERVAL '${WINDOW_DAYS} days'
       AND r.business_id = ANY($1)`,
  follow_up: `
    SELECT e.business_id, e.id::text AS source_id,
           s.name || ' → +' || e.phone AS title,
           COALESCE(e.history -> -1 ->> 'error', e.stop_reason, 'Follow-up could not be sent') AS detail,
           e.updated_at AS at, e.sequence_id::text AS ref
      FROM coexistence.follow_up_enrollments e JOIN coexistence.follow_up_sequences s ON s.id = e.sequence_id
     WHERE e.status = 'failed' AND e.updated_at > NOW() - INTERVAL '${WINDOW_DAYS} days' AND e.business_id = ANY($1)`,
  // A new occurrence after "solved" changes source_id (id:count), so it shows as open again.
  system: `
    SELECT business_id, id::text || ':' || count::text AS source_id,
           initcap(replace(source, '_', ' ')) || CASE WHEN count > 1 THEN ' (×' || count || ')' ELSE '' END AS title,
           message AS detail, last_at AS at, source AS ref
      FROM coexistence.system_error_logs
     WHERE last_at > NOW() - INTERVAL '${WINDOW_DAYS} days' AND business_id = ANY($1)`,
};

/** A short, practical fix for a problem. Matches Meta error codes where we can. */
function suggestion(source, detail = '', ref = '') {
  const d = String(detail || '');
  const code = (d.match(/\[(\d{2,7})\]/) || d.match(/\b(\d{3,7})\b/) || [])[1];
  const byCode = {
    190: 'The access token expired or was revoked. Open Businesses → Connect WhatsApp → "Update token" and paste a permanent System User token (or reconnect with Facebook).',
    131047: 'More than 24 hours since the customer last messaged. Free-text replies are blocked: send an approved template instead.',
    131026: 'The number can\'t receive this message (not on WhatsApp, old app version, or hasn\'t accepted the new Terms). Check the number; nothing to fix on your side.',
    131049: 'Meta limited marketing messages to this customer (per-user marketing limit). Try later, or send a Utility template if the message is transactional.',
    131050: 'The customer stopped marketing messages from your business. Don\'t send them marketing templates.',
    131056: 'Too many messages to the same customer too quickly. Slow down and try again in a few minutes.',
    130429: 'Throughput limit reached. Send broadcasts more slowly or in smaller batches.',
    131048: 'Meta spam rate limit: too many people blocked or reported your messages. Pause broadcasts and improve message quality.',
    132000: 'The number of template variables doesn\'t match the template. Check the variables mapped in the automation/broadcast.',
    132001: 'Template doesn\'t exist in this language on Meta (or isn\'t approved yet). Use "Refresh All from Meta" and pick an approved template.',
    132005: 'Template text is too long after filling the variables. Shorten the variable values.',
    132007: 'Template content breaks Meta policy. Edit the template and resubmit.',
    132012: 'Variable format doesn\'t match the template (e.g. text vs. media header). Fix the variables / header media.',
    132015: 'Template is paused for low quality. Improve the content, then unpause it in WhatsApp Manager.',
    132016: 'Template disabled for low quality. Create a new template with better content.',
    133010: 'Phone number isn\'t registered with the Cloud API. Register it (Meta → WhatsApp → API Setup) or reconnect with Facebook.',
    131031: 'The WhatsApp Business Account is locked or restricted. Check Business Support Home in Meta.',
    131042: 'Payment problem on the WhatsApp Business Account. Add or fix the payment method in Meta Business Settings.',
    131000: 'Meta had a temporary problem. Retry; if it keeps happening, check Meta\'s status page.',
    100: 'Meta rejected a parameter. Open the record to see Meta\'s message; often a wrong ID, template name or variable.',
    368: 'The account is temporarily blocked for policy violations. Check Business Support Home in Meta.',
    80007: 'Rate limit on the WhatsApp Business Account. Wait and retry later.',
  };
  if (code && byCode[code]) return byCode[code];
  if (/token|OAuthException|session has expired|validating access token/i.test(d)) return byCode[190];
  if (/24.?hour|re-?engagement/i.test(d)) return byCode[131047];
  switch (source) {
    case 'number':
      return ref === 'invalid_token' ? byCode[190]
        : 'Meta refused a request for this number. Click "Update token" in Connect WhatsApp and run "Test connection" to see Meta\'s exact reason.';
    case 'template':
      if (/PAUSED/.test(d)) return byCode[132015];
      if (/DISABLED/.test(d)) return byCode[132016];
      return 'Meta rejected the template. Fix the content (no promotions in Utility, clear variable samples, no vague text) and submit again, or duplicate it with a new name.';
    case 'automation':
      return 'Open the automation\'s Executions tab to see which step failed. Common causes: number not connected, template not approved, or a 24-hour window problem.';
    case 'follow_up':
      return 'Open Follow-ups → the sequence → Enrolments to see the reason. Usually the step needs an approved template because the customer has not written in 24 hours.';
    case 'system':
      return ref === 'email' ? 'Check the SMTP settings (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM) and send a test e-mail from your profile.'
        : ref === 'webhook' ? 'A message from Meta could not be processed. If it repeats, check the WhatsApp number connection and the server logs at that time.'
        : 'An unexpected server error. If it keeps happening, send this message and time to your developer.';
    case 'broadcast':
      return 'Check the template is approved and the recipient numbers include the country code (e.g. 91…).';
    case 'agent':
      return 'Check the AI model and its API key in Settings → AI Models, and the agent\'s tools.';
    default:
      return 'Open the record for details. Retry once; if it keeps failing, check the WhatsApp number\'s status.';
  }
}

async function resolvedSet(businessIds) {
  const { rows } = await pool.query(
    'SELECT business_id, source, source_id FROM coexistence.issue_resolutions WHERE business_id = ANY($1)', [businessIds]);
  return new Set(rows.map(r => `${r.business_id}:${r.source}:${r.source_id}`));
}

async function fetchIssues(businessIds, sources = Object.keys(SOURCES)) {
  return runAsPlatform(async () => {
    const out = [];
    for (const s of sources) {
      try {
        const { rows } = await pool.query(SOURCES[s], [businessIds]);
        rows.forEach(r => out.push({ ...r, source: s }));
      } catch (err) {
        // One missing table/column must never break the whole page.
        console.warn(`[health] ${s} query failed:`, err.message);
      }
    }
    return out;
  });
}

/** Overview: one entry per business with open/solved counts per category. */
async function overview(businessIds) {
  if (!businessIds.length) return [];
  const [issues, solved] = await Promise.all([fetchIssues(businessIds), runAsPlatform(() => resolvedSet(businessIds))]);
  const by = new Map(businessIds.map(id => [Number(id), {
    businessId: Number(id), open: 0, solved: 0, lastAt: null,
    categories: Object.fromEntries(CATEGORIES.map(c => [c.key, { open: 0, solved: 0 }])),
  }]));
  for (const i of issues) {
    const b = by.get(Number(i.business_id)); if (!b) continue;
    const isSolved = solved.has(`${i.business_id}:${i.source}:${i.source_id}`);
    b.categories[i.source][isSolved ? 'solved' : 'open']++;
    b[isSolved ? 'solved' : 'open']++;
    if (!isSolved && i.at && (!b.lastAt || new Date(i.at) > new Date(b.lastAt))) b.lastAt = i.at;
  }
  return [...by.values()];
}

/** Detail list for one business (optionally one category), newest first, with suggestions. */
async function listIssues(businessId, { source, status = 'open', limit = 200, q = '' } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  const sources = source && SOURCES[source] ? [source] : Object.keys(SOURCES);
  const [issues, solved] = await Promise.all([fetchIssues([businessId], sources), runAsPlatform(() => resolvedSet([businessId]))]);
  return issues
    .map(i => {
      const isSolved = solved.has(`${i.business_id}:${i.source}:${i.source_id}`);
      return {
        source: i.source, sourceId: i.source_id, title: i.title, detail: i.detail, at: i.at, ref: i.ref,
        solved: isSolved, suggestion: suggestion(i.source, i.detail, i.ref),
      };
    })
    .filter(i => status === 'all' || (status === 'solved' ? i.solved : !i.solved))
    .filter(i => !needle || `${i.title} ${i.detail}`.toLowerCase().includes(needle))
    .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
    .slice(0, Math.min(1000, Math.max(1, limit)));
}

async function setSolved(businessId, source, sourceId, solved, userId, note) {
  if (!SOURCES[source]) throw Object.assign(new Error('Unknown category'), { status: 400 });
  return runAsPlatform(() => solved
    ? pool.query(
      `INSERT INTO coexistence.issue_resolutions (business_id, source, source_id, resolved_by, note)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (business_id, source, source_id) DO UPDATE SET resolved_by=$4, note=$5, resolved_at=NOW()`,
      [businessId, source, String(sourceId), userId || null, note || null])
    : pool.query('DELETE FROM coexistence.issue_resolutions WHERE business_id=$1 AND source=$2 AND source_id=$3',
      [businessId, source, String(sourceId)]));
}

module.exports = { CATEGORIES, overview, listIssues, setSolved, suggestion };

// ── Activity log: EVERYTHING that happened in a business, each with a status ─────────────
// status: ok (green) | pending (amber) | error (red). Read live from existing tables.
const ACTIVITY_SOURCES = {
  message: `
    SELECT id::text AS id, COALESCE(timestamp, created_at) AS at,
           CASE WHEN direction = 'incoming' THEN 'Received from +' || contact_number ELSE 'Sent to +' || contact_number END AS title,
           CONCAT_WS(' · ', NULLIF(message_type,'text'), LEFT(COALESCE(message_body,''), 160), error_message) AS detail,
           CASE WHEN status = 'failed' THEN 'error'
                WHEN direction = 'outgoing' AND status IN ('sending','pending','queued') THEN 'pending' ELSE 'ok' END AS state,
           CASE WHEN direction = 'incoming' THEN 'received' ELSE COALESCE(status,'sent') END AS label,
           wa_number AS ref
      FROM coexistence.chat_history
     WHERE business_id = $1 AND COALESCE(timestamp, created_at) > NOW() - ($2::text || ' days')::interval
     ORDER BY COALESCE(timestamp, created_at) DESC LIMIT $3`,
  automation: `
    SELECT e.id::text AS id, e.created_at AS at,
           COALESCE(c.name, 'Automation #' || e.automation_id) || ' → +' || COALESCE(e.contact_number, '?') AS title,
           CONCAT_WS(' · ', e.error_message, CASE WHEN e.completed_at IS NOT NULL
             THEN 'took ' || ROUND(EXTRACT(EPOCH FROM (e.completed_at - e.created_at))::numeric, 1) || 's' END) AS detail,
           CASE WHEN e.status IN ('error','failed') THEN 'error'
                WHEN e.status IN ('success','completed','done') THEN 'ok' ELSE 'pending' END AS state,
           e.status AS label, e.automation_id::text AS ref
      FROM coexistence.automation_executions e LEFT JOIN coexistence.chatbots c ON c.id = e.automation_id
     WHERE e.business_id = $1 AND e.created_at > NOW() - ($2::text || ' days')::interval
     ORDER BY e.created_at DESC LIMIT $3`,
  broadcast: `
    SELECT id::text AS id, sent_at AS at,
           'Broadcast #' || broadcast_id || ' → ' || sent_to || CASE WHEN action = 'TEST' THEN ' (test)' ELSE '' END AS title,
           error_message AS detail,
           CASE WHEN upper(status) = 'FAILED' THEN 'error' WHEN upper(status) = 'PENDING' THEN 'pending' ELSE 'ok' END AS state,
           lower(status) AS label, broadcast_id::text AS ref
      FROM coexistence.broadcast_logs
     WHERE business_id = $1 AND sent_at > NOW() - ($2::text || ' days')::interval
     ORDER BY sent_at DESC LIMIT $3`,
  template: `
    SELECT id::text AS id, COALESCE(updated_at, created_at) AS at,
           name || ' (' || language || ') · ' || initcap(category) AS title,
           CONCAT_WS(' · ', rejection_reason, CASE WHEN previous_category IS NOT NULL AND previous_category <> category
             THEN 'Meta changed category from ' || initcap(previous_category) END) AS detail,
           CASE WHEN status = 'APPROVED' THEN 'ok' WHEN status IN ('REJECTED','PAUSED','DISABLED') THEN 'error' ELSE 'pending' END AS state,
           lower(status) AS label, status AS ref
      FROM coexistence.message_templates
     WHERE business_id = $1 AND $2::text IS NOT NULL
     ORDER BY COALESCE(updated_at, created_at) DESC LIMIT $3`,
  agent: `
    SELECT r.id::text AS id, r.started_at AS at,
           COALESCE(a.name, 'Agent #' || r.agent_id) || ' → +' || r.contact_number AS title,
           CONCAT_WS(' · ', r.error_message, LEFT(r.final_reply, 160),
             CASE WHEN r.total_input_tokens IS NOT NULL THEN (COALESCE(r.total_input_tokens,0) + COALESCE(r.total_output_tokens,0)) || ' tokens' END) AS detail,
           CASE WHEN r.status = 'failed' THEN 'error' WHEN r.status = 'completed' THEN 'ok' ELSE 'pending' END AS state,
           r.status AS label, r.agent_id::text AS ref
      FROM coexistence.agent_runs r LEFT JOIN coexistence.agents a ON a.id = r.agent_id
     WHERE r.business_id = $1 AND r.started_at > NOW() - ($2::text || ' days')::interval
     ORDER BY r.started_at DESC LIMIT $3`,
  number: `
    SELECT id::text AS id, GREATEST(COALESCE(last_success_at, 'epoch'), COALESCE(last_error_at, 'epoch'), COALESCE(updated_at, created_at)) AS at,
           '+' || COALESCE(NULLIF(display_phone_number,''), phone_number_id) || ' · ' || COALESCE(display_name,'') AS title,
           CONCAT_WS(' · ', CASE WHEN is_default THEN 'default number' END, CASE WHEN NOT is_active THEN 'inactive' END,
             CASE WHEN last_success_at IS NOT NULL THEN 'last OK ' || to_char(last_success_at, 'DD Mon HH24:MI') END,
             CASE WHEN health_status NOT IN ('healthy','unknown') THEN last_error_message END) AS detail,
           CASE WHEN meta_status->>'level' IN ('partial','blocked') THEN 'error' WHEN health_status = 'healthy' THEN 'ok' WHEN health_status = 'unknown' OR health_status IS NULL THEN 'pending' ELSE 'error' END AS state,
           COALESCE(health_status,'unknown') AS label, phone_number_id AS ref
      FROM coexistence.whatsapp_accounts
     WHERE business_id = $1 AND $2::text IS NOT NULL ORDER BY id LIMIT $3`,
  webhook: `
    SELECT w.id::text AS id, w.received_at AS at,
           'From Meta: ' || COALESCE(w.payload_kind, 'event') AS title,
           CONCAT_WS(' · ', w.records_extracted || ' record(s)', CASE WHEN w.processing_ms IS NOT NULL THEN w.processing_ms || ' ms' END, w.processing_error) AS detail,
           CASE WHEN w.processing_status = 'error' THEN 'error' WHEN w.processing_status IN ('received','partial') THEN 'pending' ELSE 'ok' END AS state,
           w.processing_status AS label, w.phone_number_id AS ref
      FROM coexistence.webhook_events w
     WHERE w.phone_number_id IN (SELECT phone_number_id FROM coexistence.whatsapp_accounts WHERE business_id = $1)
       AND w.received_at > NOW() - ($2::text || ' days')::interval
     ORDER BY w.received_at DESC LIMIT $3`,
  audit: `
    SELECT l.id::text AS id, l.created_at AS at,
           replace(initcap(replace(l.action, '.', ' ')), '_', ' ') AS title,
           CONCAT_WS(' · ', 'by ' || COALESCE(u.display_name, u.email, 'system'),
             NULLIF(LEFT(l.details::text, 200), '{}')) AS detail,
           'ok' AS state, 'done' AS label, l.action AS ref
      FROM coexistence.business_audit_log l LEFT JOIN coexistence.forgecrm_users u ON u.id = l.user_id
     WHERE l.business_id = $1 AND l.created_at > NOW() - ($2::text || ' days')::interval
     ORDER BY l.created_at DESC LIMIT $3`,
};
const ACTIVITY_CATEGORIES = [
  { key: 'message', label: 'Messages' }, { key: 'automation', label: 'Automations' },
  { key: 'broadcast', label: 'Broadcasts' }, { key: 'template', label: 'Templates' },
  { key: 'agent', label: 'AI agents' }, { key: 'number', label: 'WhatsApp numbers' },
  { key: 'webhook', label: 'Meta webhooks' }, { key: 'audit', label: 'Team actions' },
];

/** Everything in one business: { counts: {source:{ok,pending,error}}, items: [...] }. */
async function activity(businessId, { source, state = 'all', days = 7, q = '', limit = 300 } = {}) {
  const d = String(Math.min(90, Math.max(1, Number(days) || 7)));
  const per = 500;
  const sources = source && ACTIVITY_SOURCES[source] ? [source] : Object.keys(ACTIVITY_SOURCES);
  const rows = await runAsPlatform(async () => {
    const out = [];
    for (const s of Object.keys(ACTIVITY_SOURCES)) {
      try {
        const { rows } = await pool.query(ACTIVITY_SOURCES[s], [businessId, d, per]);
        rows.forEach(r => out.push({ ...r, source: s }));
      } catch (err) { console.warn(`[activity] ${s} query failed:`, err.message); }
    }
    return out;
  });
  const counts = Object.fromEntries(ACTIVITY_CATEGORIES.map(c => [c.key, { ok: 0, pending: 0, error: 0 }]));
  rows.forEach(r => { if (counts[r.source]?.[r.state] != null) counts[r.source][r.state]++; });
  const needle = String(q || '').trim().toLowerCase();
  const items = rows
    .filter(r => sources.includes(r.source))
    .filter(r => state === 'all' || r.state === state)
    .filter(r => !needle || `${r.title} ${r.detail || ''} ${r.label}`.toLowerCase().includes(needle))
    .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
    .slice(0, Math.min(1000, Math.max(1, Number(limit) || 300)))
    .map(r => ({ source: r.source, id: r.id, at: r.at, title: r.title, detail: r.detail || '', state: r.state, label: r.label, ref: r.ref,
      suggestion: r.state === 'error' ? suggestion(r.source === 'webhook' || r.source === 'audit' ? 'other' : r.source, r.detail, r.label) : null }));
  return { days: Number(d), categories: ACTIVITY_CATEGORIES, counts, items };
}

module.exports.activity = activity;
module.exports.ACTIVITY_CATEGORIES = ACTIVITY_CATEGORIES;
