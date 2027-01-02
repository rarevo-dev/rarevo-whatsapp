// Home dashboard aggregations.
//
// One endpoint, role-scoped: admins get org-wide numbers +
// automation/broadcast/alert sections; BDA Sales users get the same shape but
// scoped to ONLY the contacts assigned to them (assigned_user_id), and without
// the admin-only sections (they can't reach those features anyway).
//
// Scoping trick: every contact/chat query carries a `/*SCOPE*/` marker.
// applyScope() strips it for admins, or replaces every occurrence with the
// matching `assigned_user_id` filter for non-admins (reusing a single bind
// param — Postgres allows the same $N placeholder to appear multiple times).
//
// All queries are read-only, parameterised, and hit existing indexes.

const { Router } = require('express');
const pool = require('../db');
const { endsTalk } = require('../services/teamChats');
const { requireAction, seesAllChats } = require('../middleware/access');
const { isAdmin } = require('../permissions');

const router = Router();

const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 };

// The tag category that defines a "lead" — drives the New Leads + Open
// Conversations KPIs. Configurable so each deployment can point at its own
// category name instead of being locked to the literal "Lead Source".

// Replace /*SCOPE*/ markers with the connected-account + per-user clauses.
//   kind 'contacts' → filters on the contacts alias `c`
//   kind 'chat'     → filters on the chat_history alias `ch` (and EXISTS
//                      against contacts for the per-user check)
// `wa` is the single connected WhatsApp number — this product handles exactly
// one account, so every aggregate is restricted to it; without it the
// dashboard would also count orphaned rows from a previously-connected number.
function applyScope(sql, params, { admin, uid, kind, wa }) {
  const out = [...params];
  let clause = '';

  // Connected-account filter (both roles). No account → show nothing.
  if (wa && wa.length) {
    out.push(wa);
    const wp = `$${out.length}::text[]`;
    clause += kind === 'contacts' ? ` AND c.wa_number = ANY(${wp})` : ` AND ch.wa_number = ANY(${wp})`;
  } else {
    clause += ' AND FALSE';
  }

  // Per-user visibility (non-admins see only their assigned contacts).
  if (!admin) {
    out.push(uid);
    const up = `$${out.length}`;
    clause += kind === 'contacts'
      ? ` AND c.assigned_user_id = ${up}`
      : ` AND EXISTS (SELECT 1 FROM coexistence.contacts sc
                       WHERE sc.wa_number = ch.wa_number
                         AND sc.contact_number = ch.contact_number
                         AND sc.assigned_user_id = ${up})`;
  }

  return { sql: sql.split('/*SCOPE*/').join(clause), params: out };
}

// All connected WhatsApp numbers of the current business (digits only). A business can have
// several numbers; the dashboard aggregates across all of them. Empty array when none.
async function getConnectedWa() {
  const { rows } = await pool.query(
    `SELECT display_phone_number AS wa FROM coexistence.whatsapp_accounts
      ORDER BY is_default DESC, id ASC`
  );
  return rows.map(r => String(r.wa || '').replace(/\D/g, '')).filter(Boolean);
}

// pct change vs previous period; null when there's no baseline to compare to.
function pct(cur, prev) {
  if (!prev || prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

const LEAD_AT = 'COALESCE(l.enquiry_at, l.created_at)';
const LEAD_STAGES = [['new', 'New', '#2563eb'], ['contacted', 'Contacted', '#0891b2'], ['qualified', 'Interested', '#7c3aed'], ['proposal', 'Quote sent', '#d97706'], ['won', 'Won', '#16a34a'], ['lost', 'Lost', '#6b7280']];
// Per customer in the last $1 days: first and last message from them, last one to them.
const CONVERSATIONS = `
  SELECT ch.wa_number, ch.contact_number,
         min(ch.timestamp) FILTER (WHERE ch.direction = 'incoming' AND ch.message_type NOT IN ('status','reaction')) AS first_in,
         max(ch.timestamp) FILTER (WHERE ch.direction = 'incoming' AND ch.message_type NOT IN ('status','reaction')) AS last_in,
         max(ch.timestamp) FILTER (WHERE ch.direction = 'outgoing' AND COALESCE(ch.status, '') <> 'failed' AND ch.message_type NOT IN ('status','reaction')) AS last_out,
         (array_agg(ch.message_body ORDER BY ch.timestamp DESC, ch.id DESC) FILTER (WHERE ch.direction = 'incoming' AND ch.message_type NOT IN ('status','reaction')))[1] AS last_text
    FROM coexistence.chat_history ch
   WHERE ch.timestamp >= NOW() - ($1 * INTERVAL '1 day') /*SCOPE*/
   GROUP BY ch.wa_number, ch.contact_number`;

router.get('/dashboard', requireAction('dashboard.view'), async (req, res) => {
  try {
    const admin = seesAllChats(req);
    const uid = req.user.id;
    const range = RANGE_DAYS[req.query.range] ? req.query.range : '7d';
    const days = RANGE_DAYS[range];
    const connectedWa = await getConnectedWa();

    // Helper: run a scoped query (restricted to the connected account).
    const q = async (sql, params, kind) => {
      const built = applyScope(sql, params, { admin, uid, kind, wa: connectedWa });
      const { rows } = await pool.query(built.sql, built.params);
      return rows;
    };

    // ── Contacts (totals + new this/prev period) ──────────────────────
    const [contactRow] = await q(
      `SELECT
         count(*)::int AS total,
         count(*) FILTER (WHERE c.created_at >= NOW() - ($1 * INTERVAL '1 day'))::int AS new_in_range,
         count(*) FILTER (WHERE c.created_at >= NOW() - ($1 * INTERVAL '1 day') * 2
                            AND c.created_at <  NOW() - ($1 * INTERVAL '1 day'))::int AS prev_new
       FROM coexistence.contacts c
       WHERE TRUE /*SCOPE*/`,
      [days], 'contacts'
    );

    // ── New leads: the same list the Leads page shows, by enquiry date ──
    const leadScope = admin ? '' : 'AND l.assigned_user_id = $2';
    const { rows: [leadRow] } = await pool.query(
      `SELECT count(*) FILTER (WHERE ${LEAD_AT} >= NOW() - ($1 * INTERVAL '1 day'))::int AS new_in_range,
              count(*) FILTER (WHERE ${LEAD_AT} >= NOW() - ($1 * INTERVAL '1 day') * 2 AND ${LEAD_AT} < NOW() - ($1 * INTERVAL '1 day'))::int AS prev_new
         FROM coexistence.leads l WHERE TRUE ${leadScope}`, admin ? [days] : [days, uid]);

    // ── Messages + active conversations (this/prev period) ────────────
    const [msgRow] = await q(
      `SELECT
         count(DISTINCT (ch.wa_number, ch.contact_number))
           FILTER (WHERE ch.timestamp >= NOW() - ($1 * INTERVAL '1 day'))::int AS active_convos,
         count(*) FILTER (WHERE ch.direction='outgoing' AND COALESCE(ch.status, '') <> 'failed'
                            AND ch.timestamp >= NOW() - ($1 * INTERVAL '1 day'))::int AS sent,
         count(*) FILTER (WHERE ch.direction='incoming'
                            AND ch.timestamp >= NOW() - ($1 * INTERVAL '1 day'))::int AS received,
         count(*) FILTER (WHERE ch.direction='outgoing' AND COALESCE(ch.status, '') <> 'failed'
                            AND ch.timestamp >= NOW() - ($1 * INTERVAL '1 day') * 2
                            AND ch.timestamp <  NOW() - ($1 * INTERVAL '1 day'))::int AS prev_sent
       FROM coexistence.chat_history ch
       WHERE TRUE /*SCOPE*/`,
      [days], 'chat'
    );

    // ── Replies: customers who wrote, who got an answer after that, and who still waits ──
    const [respRow] = await q(
      `WITH conv AS (${CONVERSATIONS})
       SELECT count(*) FILTER (WHERE first_in IS NOT NULL)::int AS inbound_convos,
              count(*) FILTER (WHERE last_out > first_in)::int AS replied_convos,
              count(*) FILTER (WHERE last_in IS NOT NULL AND (last_out IS NULL OR last_in > last_out) AND NOT ${endsTalk('last_text')}
                AND NOT EXISTS (SELECT 1 FROM coexistence.contacts h WHERE h.wa_number = conv.wa_number AND h.contact_number = conv.contact_number AND h.handled_at >= conv.last_in))::int AS waiting
         FROM conv`,
      [days], 'chat'
    );
    const openRow = { open_convos: respRow.waiting };

    // ── Lead stages: the status set on the Leads page ──────────────────
    const { rows: stageRows } = await pool.query(
      `SELECT l.status, count(*)::int AS count FROM coexistence.leads l ${admin ? '' : 'WHERE l.assigned_user_id = $1'} GROUP BY 1`, admin ? [] : [uid]);
    const byStage = new Map(stageRows.map(r => [r.status, r.count]));
    const stages = LEAD_STAGES.map(([key, name, color]) => ({ name, color, count: byStage.get(key) || 0 }));
    const total = stages.reduce((n, r) => n + r.count, 0);
    const funnel = { stages: total ? stages : [], total };

    // ── Tag distribution (top 8 across visible contacts) ──────────────
    const tagDistribution = await q(
      `SELECT t->>'name' AS name,
              COALESCE(t->>'color', '#dc2626') AS color,
              count(DISTINCT c.id)::int AS count
       FROM coexistence.contacts c,
            jsonb_array_elements(COALESCE(c.tags, '[]'::jsonb)) t
       WHERE TRUE /*SCOPE*/
       GROUP BY 1, 2
       ORDER BY count DESC
       LIMIT 8`,
      [], 'contacts'
    );

    // People with at least one tag. One person can have several, so the tag counts add up to more.
    const [taggedRow] = await q(
      `SELECT count(*)::int AS n FROM coexistence.contacts c
        WHERE jsonb_typeof(c.tags) = 'array' AND jsonb_array_length(c.tags) > 0 /*SCOPE*/`, [], 'contacts');

    // ── Build KPI tiles (5 common + 1 role-specific) ──────────────────
    const responseRate = respRow.inbound_convos > 0
      ? Math.round((respRow.replied_convos / respRow.inbound_convos) * 100)
      : 0;

    const kpis = [
      {
        key: 'contacts', label: 'Total Contacts', value: contactRow.total, unit: '',
        delta: pct(contactRow.new_in_range, contactRow.prev_new),
        sub: `+${contactRow.new_in_range} new`,
        tooltip: admin
          ? 'All contacts captured. Change compares new contacts this period vs the previous one.'
          : 'Contacts assigned to you. Change compares new ones this period vs the previous one.',
      },
      {
        key: 'newLeads', label: 'New Leads', value: leadRow.new_in_range, unit: '',
        delta: pct(leadRow.new_in_range, leadRow.prev_new), sub: `in last ${days}d`,
        tooltip: 'Leads whose enquiry date is in this period (see the Leads page).',
      },
      {
        key: 'open', label: 'Waiting for a reply', value: openRow.open_convos, unit: '',
        delta: null, sub: `wrote in last ${days}d`,
        tooltip: 'Customers whose last message in this period has no answer yet.',
      },
      {
        key: 'sent', label: 'Messages Sent', value: msgRow.sent, unit: '',
        delta: pct(msgRow.sent, msgRow.prev_sent), sub: `${msgRow.received} received`,
        tooltip: 'WhatsApp messages sent in the period, without failed ones. Change compares vs the previous period.',
      },
      {
        key: 'response', label: 'Response Rate', value: responseRate, unit: '%',
        delta: null, sub: `${respRow.replied_convos}/${respRow.inbound_convos} replied`,
        tooltip: 'Of the customers who wrote in this period, how many got an answer afterwards. Automatic replies count.',
      },
    ];

    // Admin/BDA sections + 6th KPI
    let automations = null, broadcasts = null;
    const alerts = [];

    if (admin) {
      const [autoCounts] = (await pool.query(
        `SELECT count(*) FILTER (WHERE status='active')::int AS active,
                count(*)::int AS total
         FROM coexistence.chatbots`
      )).rows;
      const [runRow] = (await pool.query(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status='success')::int AS success,
                count(*) FILTER (WHERE status='error')::int AS error,
                count(*) FILTER (WHERE status='paused')::int AS paused
         FROM coexistence.automation_executions
         WHERE started_at >= NOW() - ($1 * INTERVAL '1 day')`,
        [days]
      )).rows;
      automations = {
        active: autoCounts.active, total: autoCounts.total,
        runs: runRow,
        successRate: runRow.total > 0 ? Math.round((runRow.success / runRow.total) * 100) : null,
      };
      kpis.push({
        key: 'automations', label: 'Active Automations', value: autoCounts.active, unit: '',
        delta: null, sub: `of ${autoCounts.total} total`,
        tooltip: 'Automation flows currently enabled (status = active).',
      });

      // Broadcasts summary + recent
      const [bcSummary] = (await pool.query(
        `SELECT count(*)::int AS campaigns
         FROM coexistence.broadcasts
         WHERE status <> 'DRAFT' AND created_at >= NOW() - ($1 * INTERVAL '1 day')`,
        [days]
      )).rows;
      const recent = (await pool.query(
        `SELECT b.id, b.name, b.message_type AS "messageType", b.status,
                b.created_at AS "createdAt",
                COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(b.recipient_numbers) = 'array' THEN b.recipient_numbers END), 0)::int AS recipients,
                count(*) FILTER (WHERE l.action='BROADCAST' AND l.retried_at IS NULL AND lower(l.status) IN ('sent','delivered','read'))::int AS sent,
                count(*) FILTER (WHERE l.action='BROADCAST' AND l.retried_at IS NULL AND lower(l.status)='failed')::int AS failed
         FROM coexistence.broadcasts b
         LEFT JOIN coexistence.broadcast_logs l ON l.broadcast_id = b.id
         GROUP BY b.id
         ORDER BY b.created_at DESC
         LIMIT 5`
      )).rows;
      broadcasts = { campaigns: bcSummary.campaigns, recent };

      // Alerts (admin operational health)
      const [tpl] = (await pool.query(
        `SELECT count(*) FILTER (WHERE status='REJECTED')::int AS rejected,
                count(*) FILTER (WHERE status='PAUSED')::int AS paused,
                count(*) FILTER (WHERE status='SUBMITTED')::int AS pending,
                count(*) FILTER (WHERE quality_score='RED')::int AS low_quality
         FROM coexistence.message_templates`
      )).rows;
      if (tpl.rejected > 0) alerts.push({ level: 'warn', label: 'Templates rejected', count: tpl.rejected, page: 'template-builder' });
      if (tpl.paused > 0) alerts.push({ level: 'warn', label: 'Templates paused', count: tpl.paused, page: 'template-builder' });
      if (tpl.low_quality > 0) alerts.push({ level: 'warn', label: 'Low-quality templates', count: tpl.low_quality, page: 'template-builder' });
      if (tpl.pending > 0) alerts.push({ level: 'info', label: 'Templates pending review', count: tpl.pending, page: 'template-builder' });
      if (runRow.error > 0) alerts.push({ level: 'warn', label: 'Failed automation runs', count: runRow.error, page: 'chatbot-builder' });
      const [waba] = (await pool.query(
        `SELECT count(*) FILTER (WHERE NOT is_active)::int AS inactive FROM coexistence.whatsapp_accounts`
      )).rows;
      if (waba.inactive > 0) alerts.push({ level: 'warn', label: 'Inactive WhatsApp accounts', count: waba.inactive, page: 'admin-settings' });
    } else {
      // BDA 6th KPI: their active conversations
      kpis.push({
        key: 'convos', label: 'Active Conversations', value: msgRow.active_convos, unit: '',
        delta: null, sub: `${msgRow.received} received`,
        tooltip: 'Your customer threads with at least one message in the period.',
      });
      if (openRow.open_convos > 0) {
        alerts.push({ level: 'warn', label: 'Conversations awaiting your reply', count: openRow.open_convos, page: 'chats' });
      }
    }

    res.json({
      range,
      scope: admin ? 'admin' : 'bda',
      generatedAt: new Date().toISOString(),
      kpis,
      funnel,
      tagDistribution,
      taggedPeople: taggedRow.n,
      automations,
      broadcasts,
      alerts,
    });
  } catch (err) {
    console.error('[dashboard] error:', err.message);
    res.status(500).json({ error: 'Failed to load dashboard' });
  }
});

// ── KPI drill-down: the list of items behind a KPI number ──────────────
// GET /api/dashboard/details?metric=<kpi key>&range=7d|30d|90d
// Returns { metric, title, count, items:[{primary, secondary, meta}] },
// role-scoped exactly like the main dashboard. `items` is a uniform shape so
// the frontend modal can render any metric with one list component.
router.get('/dashboard/details', requireAction('dashboard.view'), async (req, res) => {
  try {
    const admin = seesAllChats(req);
    const uid = req.user.id;
    const range = RANGE_DAYS[req.query.range] ? req.query.range : '7d';
    const days = RANGE_DAYS[range];
    const metric = String(req.query.metric || '');
    const LIMIT = 300;

    const connectedWa = await getConnectedWa();
    const q = async (sql, params, kind) => {
      const built = applyScope(sql, params, { admin, uid, kind, wa: connectedWa });
      const { rows } = await pool.query(built.sql, built.params);
      return rows;
    };
    // Reusable display-name expression for a contacts alias.
    const nameExpr = (a) => `COALESCE(NULLIF(${a}.name,''), NULLIF(${a}.profile_name,''), ${a}.contact_number)`;

    let title;
    let items = [];

    switch (metric) {
      case 'contacts': {
        title = 'All contacts';
        items = await q(
          `SELECT ${nameExpr('c')} AS primary, c.contact_number AS secondary,
                  to_char(c.created_at, 'DD Mon YYYY') AS meta
             FROM coexistence.contacts c
            WHERE TRUE /*SCOPE*/
            ORDER BY c.created_at DESC LIMIT ${LIMIT}`,
          [], 'contacts'
        );
        break;
      }
      case 'newLeads': {
        title = `New leads · last ${days}d`;
        ({ rows: items } = await pool.query(
          `SELECT COALESCE(NULLIF(l.name,''), l.phone) AS primary, l.phone AS secondary, to_char(${LEAD_AT}, 'DD Mon YYYY') AS meta
             FROM coexistence.leads l WHERE ${LEAD_AT} >= NOW() - ($1 * INTERVAL '1 day') ${admin ? '' : 'AND l.assigned_user_id = $2'}
            ORDER BY ${LEAD_AT} DESC LIMIT ${LIMIT}`, admin ? [days] : [days, uid]));
        break;
      }
      case 'open': {
        title = `Waiting for a reply · last ${days}d`;
        items = await q(
          `WITH conv AS (${CONVERSATIONS})
           SELECT ${nameExpr('c')} AS primary, conv.contact_number AS secondary, to_char(conv.last_in, 'DD Mon, HH24:MI') AS meta
             FROM conv LEFT JOIN coexistence.contacts c ON c.wa_number = conv.wa_number AND c.contact_number = conv.contact_number
            WHERE conv.last_in IS NOT NULL AND (conv.last_out IS NULL OR conv.last_in > conv.last_out)
            ORDER BY conv.last_in DESC LIMIT ${LIMIT}`,
          [days], 'chat'
        );
        break;
      }
      case 'sent': {
        title = `Messages sent · last ${days}d`;
        items = await q(
          `SELECT ${nameExpr('c')} AS primary,
                  LEFT(COALESCE(NULLIF(ch.message_body,''), '[' || ch.message_type || ']'), 64) AS secondary,
                  to_char(ch.timestamp, 'DD Mon, HH24:MI') AS meta
             FROM coexistence.chat_history ch
             LEFT JOIN coexistence.contacts c
               ON c.wa_number = ch.wa_number AND c.contact_number = ch.contact_number
            WHERE ch.direction='outgoing' AND COALESCE(ch.status, '') <> 'failed'
              AND ch.timestamp >= NOW() - ($1 * INTERVAL '1 day') /*SCOPE*/
            ORDER BY ch.timestamp DESC LIMIT ${LIMIT}`,
          [days], 'chat'
        );
        break;
      }
      case 'response': {
        title = `Inbound conversations · last ${days}d`;
        items = await q(
          `WITH conv AS (${CONVERSATIONS})
           SELECT ${nameExpr('c')} AS primary, conv.contact_number AS secondary,
                  CASE WHEN conv.last_out > conv.first_in THEN 'Replied' ELSE 'No reply' END AS meta
             FROM conv LEFT JOIN coexistence.contacts c ON c.wa_number = conv.wa_number AND c.contact_number = conv.contact_number
            WHERE conv.first_in IS NOT NULL
            ORDER BY (conv.last_out > conv.first_in) ASC NULLS FIRST, conv.last_in DESC LIMIT ${LIMIT}`,
          [days], 'chat'
        );
        break;
      }
      case 'convos': {
        title = `Active conversations · last ${days}d`;
        items = await q(
          `SELECT ${nameExpr('c')} AS primary, ch.contact_number AS secondary,
                  to_char(max(ch.timestamp), 'DD Mon, HH24:MI') AS meta
             FROM coexistence.chat_history ch
             LEFT JOIN coexistence.contacts c
               ON c.wa_number = ch.wa_number AND c.contact_number = ch.contact_number
            WHERE ch.timestamp >= NOW() - ($1 * INTERVAL '1 day') /*SCOPE*/
            GROUP BY ch.wa_number, ch.contact_number, c.name, c.profile_name
            ORDER BY max(ch.timestamp) DESC LIMIT ${LIMIT}`,
          [days], 'chat'
        );
        break;
      }
      case 'automations': {
        title = 'Active automations';
        if (admin) {
          items = (await pool.query(
            `SELECT name AS primary, ('trigger: ' || trigger_type) AS secondary, status AS meta
               FROM coexistence.chatbots
              WHERE status='active'
              ORDER BY updated_at DESC LIMIT ${LIMIT}`
          )).rows;
        }
        break;
      }
      default:
        return res.status(400).json({ error: 'Unknown metric' });
    }

    res.json({ metric, title, count: items.length, items });
  } catch (err) {
    console.error('[dashboard/details] error:', err.message);
    res.status(500).json({ error: 'Failed to load details' });
  }
});

module.exports = { router };
