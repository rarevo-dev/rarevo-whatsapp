const express = require('express');
const router = express.Router();
const pool = require('../db');
const { requirePermission, requireAction } = require('../middleware/access');

/**
 * Automations are linear keyword→message flows: one Keyword Trigger followed by
 * a straight chain of Send Message nodes. This collapses any saved config to
 * that shape:
 *   - keep the (single) trigger node as-is,
 *   - keep message nodes only, in graph order (DFS from the trigger; any
 *     unreachable messages appended so nothing is silently lost),
 *   - drop every other node type (condition/delay/action/handoff/ai/api/subflow),
 *   - rebuild edges as a single linear chain (trigger → msg → msg → …).
 * Idempotent and safe to run on every save and as a one-time migration.
 */
function sanitizeToLinear(config) {
  if (!config || typeof config !== 'object') return config;
  const nodes = Array.isArray(config.nodes) ? config.nodes : [];
  const edges = Array.isArray(config.edges) ? config.edges : [];
  if (nodes.length === 0) return config;

  const trigger = nodes.find(n => n && n.type === 'trigger') || null;
  const nodeById = new Map(nodes.filter(n => n && n.id != null).map(n => [n.id, n]));
  const adj = {};
  for (const e of edges) {
    if (e && e.from != null) (adj[e.from] = adj[e.from] || []).push(e.to);
  }

  const orderedMessages = [];
  const visited = new Set();
  const dfs = (id) => {
    if (id == null || visited.has(id)) return;
    visited.add(id);
    const n = nodeById.get(id);
    if (n && n.type === 'message') orderedMessages.push(n);
    for (const to of (adj[id] || [])) dfs(to);
  };
  dfs(trigger ? trigger.id : (nodes[0] && nodes[0].id));
  // Append any message nodes not reachable from the trigger (preserve them).
  for (const n of nodes) {
    if (n && n.type === 'message' && !visited.has(n.id)) orderedMessages.push(n);
  }

  const keepNodes = [];
  if (trigger) keepNodes.push(trigger);
  keepNodes.push(...orderedMessages);

  const newEdges = [];
  for (let i = 0; i < keepNodes.length - 1; i++) {
    newEdges.push({ from: keepNodes[i].id, to: keepNodes[i + 1].id, fromHandle: 'default' });
  }

  return { ...config, nodes: keepNodes, edges: newEdges };
}

// Keep chatbots.trigger_type in step with the trigger node shown in the builder.
function triggerKindOf(config) {
  const t = config && Array.isArray(config.nodes) ? config.nodes.find(n => n && n.type === 'trigger') : null;
  return t ? (t.triggerKind || 'keyword') : null;
}

// Full workflows are kept as built (conditions, delays, actions, API, handoff, AI, sub-flows).
// sanitizeToLinear() above is no longer applied on save; it stays only for the old migration script.
const { validateWorkflow } = require('../engine/extraNodes');
function cleanConfig(config) {
  if (!config || typeof config !== 'object') return { nodes: [], edges: [] };
  const nodes = (Array.isArray(config.nodes) ? config.nodes : []).filter(n => n && n.id != null).slice(0, 300);
  const ids = new Set(nodes.map(n => n.id));
  const edges = (Array.isArray(config.edges) ? config.edges : []).filter(e => e && ids.has(e.from) && ids.has(e.to)).slice(0, 600);
  return { ...config, nodes, edges };
}
async function otherAutomationIds() {
  const { rows } = await pool.query(`SELECT id FROM coexistence.chatbots`);
  return rows.map(r => String(r.id));
}
async function saveVersion(automationId, config, userId, note) {
  const { rows } = await pool.query(
    `UPDATE coexistence.chatbots SET version = COALESCE(version, 0) + 1 WHERE id = $1 RETURNING version`, [automationId]);
  if (!rows[0]) return null;
  await pool.query(`INSERT INTO coexistence.automation_versions (automation_id, version, config, note, saved_by) VALUES ($1,$2,$3,$4,(SELECT id FROM coexistence.forgecrm_users WHERE id = $5))
                    ON CONFLICT (automation_id, version) DO NOTHING`, [automationId, rows[0].version, JSON.stringify(config), note || null, userId || null]);
  return rows[0].version;
}

// GET /chatbots — list all
router.get('/chatbots', requireAction(['automations.view', 'campaigns.view']), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, description, status, trigger_type, config, created_at, updated_at
       FROM coexistence.chatbots
       ORDER BY updated_at DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error('[chatbots] list error:', err.message);
    res.status(500).json({ error: 'Failed to fetch chatbots' });
  }
});

// ─── Tracking / stats ────────────────────────────────────────────────
const clampDays = (v, d = 7) => Math.min(365, Math.max(1, parseInt(v, 10) || d));

// Per-automation counters for the given window. Message status comes from
// chat_history (kept up to date by Meta's status webhooks), joined on the
// wamid each automation step recorded. Button taps = customer replies whose
// quoted message (context id) is a message this automation sent.
async function automationStats(days, automationId = null) {
  const params = [days];
  let filter = '';
  if (automationId) { params.push(automationId); filter = `AND e.automation_id = $2`; }
  const { rows } = await pool.query(
    `WITH ex AS (
       SELECT e.* FROM coexistence.automation_executions e
        WHERE e.created_at > NOW() - ($1::int * INTERVAL '1 day') ${filter}
     ), msgs AS (
       SELECT ex.automation_id, s.wa_message_id, COALESCE(ch.status, s.wa_message_status, s.status) AS st
         FROM ex JOIN coexistence.automation_execution_steps s ON s.execution_id = ex.id
         LEFT JOIN coexistence.chat_history ch ON ch.message_id = s.wa_message_id
        WHERE s.node_type = 'message'
     ), delays AS (
       SELECT ex.automation_id,
              EXTRACT(EPOCH FROM (MIN(rep.sent_at) - inc.created_at)) AS sec
         FROM ex
         JOIN coexistence.chat_history inc ON inc.message_id = ex.trigger_data->>'message_id'
         JOIN coexistence.automation_execution_steps s ON s.execution_id = ex.id AND s.node_type = 'message'
         JOIN coexistence.chat_history rep ON rep.message_id = s.wa_message_id AND rep.sent_at IS NOT NULL
        GROUP BY ex.id, ex.automation_id, inc.created_at
     ), taps AS (
       SELECT m.automation_id, COUNT(*)::int AS n
         FROM msgs m JOIN coexistence.chat_history r
           ON r.context_message_id = m.wa_message_id AND r.direction = 'incoming'
        WHERE m.wa_message_id IS NOT NULL
        GROUP BY m.automation_id
     )
     SELECT a.automation_id,
            a.runs, a.contacts, a.success, a.errors, a.paused, a.from_ads, a.last_run,
            COALESCE(mm.sent,0) AS sent, COALESCE(mm.delivered,0) AS delivered,
            COALESCE(mm.read,0) AS read, COALESCE(mm.failed,0) AS failed,
            COALESCE(t.n,0) AS button_taps,
            (SELECT ROUND(AVG(sec)::numeric, 1)::float FROM delays d WHERE d.automation_id = a.automation_id) AS avg_reply_sec,
            (SELECT ROUND(MAX(sec)::numeric, 1)::float FROM delays d WHERE d.automation_id = a.automation_id) AS max_reply_sec
       FROM (SELECT automation_id,
                    COUNT(*)::int AS runs,
                    COUNT(DISTINCT contact_number)::int AS contacts,
                    COUNT(*) FILTER (WHERE status='success')::int AS success,
                    COUNT(*) FILTER (WHERE status='error')::int AS errors,
                    COUNT(*) FILTER (WHERE status='paused')::int AS paused,
                    COUNT(*) FILTER (WHERE trigger_type='ad')::int AS from_ads,
                    MAX(created_at) AS last_run
               FROM ex GROUP BY automation_id) a
       LEFT JOIN (SELECT automation_id,
                    COUNT(*) FILTER (WHERE st IN ('sent','delivered','read','played'))::int AS sent,
                    COUNT(*) FILTER (WHERE st IN ('delivered','read','played'))::int AS delivered,
                    COUNT(*) FILTER (WHERE st IN ('read','played'))::int AS read,
                    COUNT(*) FILTER (WHERE st IN ('failed','error'))::int AS failed
               FROM msgs GROUP BY automation_id) mm ON mm.automation_id = a.automation_id
       LEFT JOIN taps t ON t.automation_id = a.automation_id`, params);
  return rows;
}

// GET /chatbot-stats?days=7 — counters for every automation (list page).
router.get('/chatbot-stats', requireAction(['automations.view', 'campaigns.view']), async (req, res) => {
  try {
    const days = clampDays(req.query.days, 7);
    const rows = await automationStats(days);
    res.json({ days, stats: Object.fromEntries(rows.map(r => [r.automation_id, r])) });
  } catch (err) {
    console.error('[chatbots] stats error:', err.message);
    res.status(500).json({ error: 'Failed to load automation stats' });
  }
});

// GET /chatbots/:id/stats?days=30 — totals + per-day series + top messages for one automation.
router.get('/chatbots/:id/stats', requireAction(['automations.view', 'campaigns.view']), async (req, res) => {
  try {
    const days = clampDays(req.query.days, 30);
    const [totals] = await automationStats(days, req.params.id);
    const { rows: daily } = await pool.query(
      `SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS runs, COUNT(DISTINCT contact_number)::int AS contacts,
              COUNT(*) FILTER (WHERE status='error')::int AS errors
         FROM coexistence.automation_executions
        WHERE automation_id = $1 AND created_at > NOW() - ($2::int * INTERVAL '1 day')
        GROUP BY 1 ORDER BY 1`, [req.params.id, days]);
    const { rows: incoming } = await pool.query(
      `SELECT COALESCE(NULLIF(trim(ch.message_body), ''), '(no text)') AS text, COUNT(*)::int AS n
         FROM coexistence.automation_executions e
         LEFT JOIN coexistence.chat_history ch ON ch.message_id = e.trigger_data->>'message_id'
        WHERE e.automation_id = $1 AND e.created_at > NOW() - ($2::int * INTERVAL '1 day')
        GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, [req.params.id, days]);
    res.json({ days, totals: totals || { runs: 0, contacts: 0, success: 0, errors: 0, paused: 0, from_ads: 0, sent: 0, delivered: 0, read: 0, failed: 0, button_taps: 0 }, daily, top_messages: incoming });
  } catch (err) {
    console.error('[chatbots] stats error:', err.message);
    res.status(500).json({ error: 'Failed to load automation stats' });
  }
});

// GET /automation-activity?limit=50&filter=all|replied|no_match|other
// Every incoming customer message and what happened: which automation replied,
// the reply's status (sent / delivered / read / failed) and the delays.
router.get('/automation-activity', requireAction(['automations.view', 'campaigns.view']), async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const filter = String(req.query.filter || 'all');
    const where = filter === 'replied' ? `AND inc.auto_outcome = 'replied'`
      : filter === 'no_match' ? `AND inc.auto_outcome = 'no_match'`
      : filter === 'other' ? `AND inc.auto_outcome NOT IN ('replied','no_match')` : '';
    const { rows } = await pool.query(
      `SELECT inc.message_id, inc.wa_number, inc.contact_number, COALESCE(c.name, c.profile_name) AS contact_name,
              inc.message_body, inc.message_type, inc.created_at AS received_at,
              inc.auto_outcome AS outcome, inc.auto_processed_at AS processed_at,
              cb.id AS automation_id, cb.name AS automation_name, e.status AS run_status, e.error_message AS run_error,
              rep.message_id AS reply_id, rep.message_body AS reply_body, rep.status AS reply_status,
              rep.sent_at, rep.delivered_at, rep.read_at, rep.failed_at, rep.error_message AS reply_error,
              ROUND(EXTRACT(EPOCH FROM (COALESCE(e.started_at, inc.auto_processed_at) - inc.created_at))::numeric, 2)::float AS processing_sec,
              ROUND(EXTRACT(EPOCH FROM (rep.sent_at - inc.created_at))::numeric, 2)::float AS reply_sec
         FROM coexistence.chat_history inc
         LEFT JOIN coexistence.contacts c ON c.wa_number = inc.wa_number AND c.contact_number = inc.contact_number
         LEFT JOIN coexistence.chatbots cb ON cb.id = inc.auto_automation_id
         LEFT JOIN coexistence.automation_executions e ON e.id = inc.auto_execution_id
         LEFT JOIN LATERAL (
           SELECT ch.* FROM coexistence.automation_execution_steps s
             JOIN coexistence.chat_history ch ON ch.message_id = s.wa_message_id
            WHERE s.execution_id = e.id AND s.node_type = 'message'
            ORDER BY s.id LIMIT 1) rep ON TRUE
        WHERE inc.direction = 'incoming' AND inc.auto_outcome IS NOT NULL ${where}
        ORDER BY inc.created_at DESC
        LIMIT ${limit}`);
    const { rows: [counts] } = await pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE auto_outcome = 'replied')::int AS replied,
              COUNT(*) FILTER (WHERE auto_outcome = 'no_match')::int AS no_match,
              COUNT(*) FILTER (WHERE auto_outcome NOT IN ('replied','no_match'))::int AS other
         FROM coexistence.chat_history
        WHERE direction = 'incoming' AND auto_outcome IS NOT NULL AND created_at > NOW() - INTERVAL '1 day'`);
    res.json({ counts_24h: counts, rows });
  } catch (err) {
    console.error('[chatbots] activity error:', err.message);
    res.status(500).json({ error: 'Failed to load activity' });
  }
});

// GET /ad-stats?days=30 — customers who came from Meta Click-to-WhatsApp ads, per ad.
router.get('/ad-stats', requireAction(['automations.view', 'campaigns.view']), async (req, res) => {
  try {
    const days = clampDays(req.query.days, 30);
    const { rows: ads } = await pool.query(
      `SELECT COALESCE(source_id, '—') AS ad_id, MAX(headline) AS headline, MAX(source_url) AS url,
              COUNT(*)::int AS messages, COUNT(DISTINCT contact_number)::int AS contacts, MAX(created_at) AS last_at
         FROM coexistence.ad_referrals
        WHERE created_at > NOW() - ($1::int * INTERVAL '1 day')
        GROUP BY 1 ORDER BY contacts DESC LIMIT 50`, [days]);
    const { rows: [tot] } = await pool.query(
      `SELECT COUNT(*)::int AS messages, COUNT(DISTINCT contact_number)::int AS contacts
         FROM coexistence.ad_referrals WHERE created_at > NOW() - ($1::int * INTERVAL '1 day')`, [days]);
    // Which automations are set up for each ad (Meta ad trigger with that ad ID).
    const { rows: bots } = await pool.query(`SELECT id, name, status, config FROM coexistence.chatbots ORDER BY id`);
    const byAd = {};
    for (const b of bots) {
      const nodes = (b.config && Array.isArray(b.config.nodes)) ? b.config.nodes : [];
      for (const n of nodes) {
        if (n.type !== 'trigger' || n.triggerKind !== 'adClick') continue;
        for (const id of String(n.adIds || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean)) {
          (byAd[id] = byAd[id] || []).push({ id: Number(b.id), name: b.name, status: b.status });
        }
      }
    }
    const { rows: cats } = await pool.query(
      `SELECT a.ad_id, t.id, t.name, t.color, c.name AS category_name FROM coexistence.ad_categories a
         JOIN coexistence.tags t ON t.id = a.tag_id LEFT JOIN coexistence.categories c ON c.id = t.category_id`);
    const catByAd = Object.fromEntries(cats.map(c => [c.ad_id, { id: c.id, name: c.name, color: c.color, categoryName: c.category_name }]));
    res.json({ days, totals: tot, ads: ads.map(a => ({ ...a, automations: byAd[a.ad_id] || [], category: catByAd[a.ad_id] || null })) });
  } catch (err) {
    console.error('[chatbots] ad stats error:', err.message);
    res.status(500).json({ error: 'Failed to load ad stats' });
  }
});

// PUT /ad-category { adId, tagId|null } — category given to everyone who comes from this ad.
// Also tags the customers who already came from it.
router.put('/ad-category', requireAction(['automations.edit', 'campaigns.create', 'settings.edit']), async (req, res) => {
  try {
    const adId = String(req.body?.adId || '').trim();
    const tagId = req.body?.tagId ? String(req.body.tagId) : null;
    if (!/^[\w-]{1,64}$/.test(adId)) return res.status(400).json({ error: 'Invalid ad ID' });
    if (!tagId) {
      // Remembered as "No category", so the ad is not sorted automatically again.
      await pool.query(`INSERT INTO coexistence.ad_categories (ad_id, tag_id) VALUES ($1, '')
        ON CONFLICT (business_id, ad_id) DO UPDATE SET tag_id = '', auto = FALSE, updated_at = NOW()`, [adId]);
      return res.json({ ok: true, category: null, tagged: 0 });
    }
    const { rows: t } = await pool.query('SELECT id, name, color, category_id FROM coexistence.tags WHERE id = $1', [tagId]);
    if (!t[0]) return res.status(404).json({ error: 'Category not found' });
    await pool.query(
      `INSERT INTO coexistence.ad_categories (ad_id, tag_id) VALUES ($1,$2)
       ON CONFLICT (business_id, ad_id) DO UPDATE SET tag_id = EXCLUDED.tag_id, auto = FALSE, updated_at = NOW()`, [adId, tagId]);
    const { rows: people } = await pool.query(
      'SELECT DISTINCT wa_number, contact_number FROM coexistence.ad_referrals WHERE source_id = $1', [adId]);
    const CT = require('../services/contactTags');
    let tagged = 0;
    for (const p of people) { if ((await CT.applyTag(pool, p.wa_number, p.contact_number, t[0])).changed) tagged++; }
    res.json({ ok: true, category: { id: t[0].id, name: t[0].name, color: t[0].color }, tagged });
  } catch (err) {
    console.error('[chatbots] ad-category error:', err.message);
    res.status(500).json({ error: 'Failed to save the ad category' });
  }
});

// GET /chatbots/:id — single chatbot
router.get('/chatbots/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, description, status, trigger_type, config, created_at, updated_at
       FROM coexistence.chatbots WHERE id = $1`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Chatbot not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[chatbots] get error:', err.message);
    res.status(500).json({ error: 'Failed to fetch chatbot' });
  }
});

// POST /chatbots — create
router.post('/chatbots', requireAction(['automations.edit']), async (req, res) => {
  try {
    const { name, description, status, trigger_type, config } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const { rows } = await pool.query(
      `INSERT INTO coexistence.chatbots (name, description, status, trigger_type, config)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [name.trim(), description || null, status === 'active' ? 'draft' : (status || 'draft'), trigger_type || triggerKindOf(config) || 'keyword', JSON.stringify(cleanConfig(config))]
    );
    const created = rows[0];
    const check = validateWorkflow(created.config, { automationId: created.id, otherIds: await otherAutomationIds() });
    if (status === 'active' && !check.errors.length) {
      const { rows: a } = await pool.query(`UPDATE coexistence.chatbots SET status = 'active' WHERE id = $1 RETURNING status`, [created.id]);
      created.status = a[0].status;
    }
    await pool.query(`INSERT INTO coexistence.automation_versions (automation_id, version, config, note, saved_by) VALUES ($1,1,$2,'Created',(SELECT id FROM coexistence.forgecrm_users WHERE id = $3)) ON CONFLICT DO NOTHING`,
      [created.id, JSON.stringify(created.config), req.user && req.user.id]);
    res.status(201).json({ ...created, validation: check });
  } catch (err) {
    console.error('[chatbots] create error:', err.message, err.sql || '');
    res.status(500).json({ error: 'Failed to create chatbot' });
  }
});

// PUT /chatbots/:id — update
router.put('/chatbots/:id', requireAction(['automations.edit']), async (req, res) => {
  try {
    const { name, description, status, trigger_type } = req.body;
    const config = req.body.config ? cleanConfig(req.body.config) : null;
    if (name !== undefined && !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    // Switching on (or saving while on) requires a valid workflow.
    let check = null;
    const { rows: cur } = await pool.query(`SELECT status, config FROM coexistence.chatbots WHERE id = $1`, [req.params.id]);
    if (!cur[0]) return res.status(404).json({ error: 'Chatbot not found' });
    const willBeActive = status ? status === 'active' : cur[0].status === 'active';
    check = validateWorkflow(config || cur[0].config, { automationId: req.params.id, otherIds: await otherAutomationIds() });
    if (willBeActive && check.errors.length) {
      return res.status(400).json({ error: `Fix these before switching it on: ${check.errors.map(e => e.message).join(' ')}`, code: 'WORKFLOW_INVALID', validation: check });
    }
    const { rows } = await pool.query(
      `UPDATE coexistence.chatbots SET
        name = COALESCE($1, name),
        description = $2,
        status = COALESCE($3, status),
        trigger_type = COALESCE($4, trigger_type),
        config = COALESCE($5, config),
        updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [name ? name.trim() : null, description, status, trigger_type || triggerKindOf(config), config ? JSON.stringify(config) : null, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Chatbot not found' });
    let version = rows[0].version;
    if (config && JSON.stringify(config) !== JSON.stringify(cur[0].config)) version = await saveVersion(rows[0].id, config, req.user && req.user.id, req.body.versionNote);
    res.json({ ...rows[0], version, validation: check });
  } catch (err) {
    console.error('[chatbots] update error:', err.message);
    res.status(500).json({ error: 'Failed to update chatbot' });
  }
});

// POST /chatbots/:id/duplicate — clone an automation. The copy is always
// created DISABLED ('inactive') so it can't fire until reviewed/enabled.
router.post('/chatbots/:id/duplicate', requireAction(['automations.edit']), async (req, res) => {
  try {
    const { rows: src } = await pool.query(
      'SELECT name, description, trigger_type, config FROM coexistence.chatbots WHERE id = $1',
      [req.params.id]
    );
    if (src.length === 0) return res.status(404).json({ error: 'Chatbot not found' });
    const c = src[0];
    const { rows } = await pool.query(
      `INSERT INTO coexistence.chatbots (name, description, status, trigger_type, config)
       VALUES ($1,$2,'inactive',$3,$4)
       RETURNING id, name, description, status, trigger_type, config, created_at, updated_at`,
      [`${c.name} (copy)`, c.description, c.trigger_type, JSON.stringify(c.config || {})]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('[chatbots] duplicate error:', err.message);
    res.status(500).json({ error: 'Failed to duplicate chatbot' });
  }
});

// GET /chatbots/:id/export — portable automation file (id/timestamps stripped).
router.get('/chatbots/:id/export', requireAction(['automations.view']), async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT name, description, trigger_type, config FROM coexistence.chatbots WHERE id = $1',
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Chatbot not found' });
    const c = rows[0];
    res.json({
      type: 'forgechat.automation',
      version: 1,
      automation: { name: c.name, description: c.description, trigger_type: c.trigger_type, config: c.config || {} },
    });
  } catch (err) {
    console.error('[chatbots] export error:', err.message);
    res.status(500).json({ error: 'Failed to export chatbot' });
  }
});

// POST /chatbots/import — create a new automation from an export file. Always
// lands DISABLED ('inactive') so it can't fire until reviewed/enabled.
router.post('/chatbots/import', requireAction(['automations.edit']), async (req, res) => {
  try {
    const payload = req.body || {};
    if (payload.type !== 'forgechat.automation' || !payload.automation || !payload.automation.name) {
      return res.status(400).json({ error: 'That file is not a Rarevo automation export.' });
    }
    const a = payload.automation;
    const { rows } = await pool.query(
      `INSERT INTO coexistence.chatbots (name, description, status, trigger_type, config)
       VALUES ($1,$2,'inactive',$3,$4)
       RETURNING id, name, description, status, trigger_type, config, created_at, updated_at`,
      [`${String(a.name).trim()} (imported)`.slice(0, 200), a.description || null, a.trigger_type || 'keyword', JSON.stringify(cleanConfig(a.config))]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('[chatbots] import error:', err.message);
    res.status(500).json({ error: 'Failed to import chatbot' });
  }
});

// DELETE /chatbots/:id
router.delete('/chatbots/:id', requireAction(['automations.edit']), async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      'DELETE FROM coexistence.chatbots WHERE id = $1', [req.params.id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Chatbot not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[chatbots] delete error:', err.message);
    res.status(500).json({ error: 'Failed to delete chatbot' });
  }
});

// GET /chatbots/:id/executions — paginated list of executions for an automation
router.get('/chatbots/:id/executions', async (req, res) => {
  try {
    const automationId = req.params.id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    // Filters
    const statusFilter = req.query.status;
    const startDate = req.query.startDate;
    const endDate = req.query.endDate;
    const messageStatus = req.query.messageStatus;

    let whereClause = 'WHERE e.automation_id = $1';
    const params = [automationId];
    let paramIdx = 2;

    if (statusFilter && statusFilter !== 'all') {
      whereClause += ` AND e.status = $${paramIdx}`;
      params.push(statusFilter);
      paramIdx++;
    }

    if (startDate) {
      whereClause += ` AND e.started_at >= $${paramIdx}`;
      params.push(new Date(startDate).toISOString());
      paramIdx++;
    }

    if (endDate) {
      whereClause += ` AND e.started_at <= $${paramIdx}`;
      params.push(new Date(endDate).toISOString());
      paramIdx++;
    }

    // Message status filter — find executions where any step has the given wa_message_status
    let joinClause = '';
    if (messageStatus && messageStatus !== 'all') {
      joinClause = `JOIN coexistence.automation_execution_steps s ON s.execution_id = e.id AND s.wa_message_status = $${paramIdx}`;
      params.push(messageStatus);
      paramIdx++;
    }

    const countQuery = messageStatus && messageStatus !== 'all'
      ? `SELECT COUNT(DISTINCT e.id) FROM coexistence.automation_executions e ${joinClause} ${whereClause}`
      : `SELECT COUNT(*) FROM coexistence.automation_executions e ${whereClause}`;

    const countResult = await pool.query(countQuery, params);
    const total = parseInt(countResult.rows[0].count, 10);

    const dataQuery = messageStatus && messageStatus !== 'all'
      ? `SELECT DISTINCT e.id, e.automation_id, e.status, e.trigger_type, e.trigger_data, e.contact_number,
              e.started_at, e.completed_at, e.error_message, e.created_at
       FROM coexistence.automation_executions e
       ${joinClause}
       ${whereClause}
       ORDER BY e.started_at DESC
       LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`
      : `SELECT e.id, e.automation_id, e.status, e.trigger_type, e.trigger_data, e.contact_number,
              e.started_at, e.completed_at, e.error_message, e.created_at
       FROM coexistence.automation_executions e
       ${whereClause}
       ORDER BY e.started_at DESC
       LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`;

    const { rows } = await pool.query(dataQuery, [...params, limit, offset]);

    res.json({
      executions: rows,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    console.error('[chatbots] GET /chatbots/:id/executions error:', err.message);
    res.status(500).json({ error: 'Failed to fetch executions' });
  }
});

// GET /executions/:id — single execution with all steps
router.get('/executions/:id', async (req, res) => {
  try {
    const { rows: execRows } = await pool.query(
      `SELECT id, automation_id, status, trigger_type, trigger_data, contact_number,
              started_at, completed_at, error_message, created_at
       FROM coexistence.automation_executions
       WHERE id = $1`,
      [req.params.id]
    );
    if (execRows.length === 0) return res.status(404).json({ error: 'Execution not found' });

    const { rows: stepRows } = await pool.query(
      `SELECT id, execution_id, node_id, node_type, node_name, input_data, output_data,
              status, started_at, completed_at, error_message, wa_message_id, wa_message_status, created_at
       FROM coexistence.automation_execution_steps
       WHERE execution_id = $1
       ORDER BY started_at ASC`,
      [req.params.id]
    );

    res.json({ ...execRows[0], steps: stepRows });
  } catch (err) {
    console.error('[chatbots] GET /executions/:id error:', err.message);
    res.status(500).json({ error: 'Failed to fetch execution' });
  }
});

// POST /executions/:id/cancel — stop a non-terminal execution. A cancelled
// 'paused' execution will no longer resume when the customer replies (the
// webhook resume only claims rows WHERE status='paused').
// Validation without saving (builder "Check" button).
router.post('/chatbots/validate', requireAction(['automations.view', 'automations.edit']), async (req, res) => {
  try { res.json(validateWorkflow(cleanConfig(req.body && req.body.config), { automationId: req.body && req.body.id, otherIds: await otherAutomationIds() })); }
  catch (err) { res.status(500).json({ error: 'Validation failed' }); }
});

// Versions
router.get('/chatbots/:id/versions', requireAction(['automations.view']), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT v.version, v.note, v.created_at, u.display_name AS saved_by_name, jsonb_array_length(COALESCE(v.config->'nodes','[]'::jsonb)) AS blocks
         FROM coexistence.automation_versions v LEFT JOIN coexistence.forgecrm_users u ON u.id = v.saved_by
        WHERE v.automation_id = $1 ORDER BY v.version DESC LIMIT 100`, [req.params.id]);
    res.json({ versions: rows });
  } catch (err) { res.status(500).json({ error: 'Failed to load versions' }); }
});
router.get('/chatbots/:id/versions/:version', requireAction(['automations.view']), async (req, res) => {
  const { rows } = await pool.query(`SELECT version, config, note, created_at FROM coexistence.automation_versions WHERE automation_id = $1 AND version = $2`, [req.params.id, Number(req.params.version)]);
  if (!rows[0]) return res.status(404).json({ error: 'Version not found' });
  res.json(rows[0]);
});
router.post('/chatbots/:id/versions/:version/restore', requireAction(['automations.edit']), async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT config FROM coexistence.automation_versions WHERE automation_id = $1 AND version = $2`, [req.params.id, Number(req.params.version)]);
    if (!rows[0]) return res.status(404).json({ error: 'Version not found' });
    const { rows: cur } = await pool.query(`SELECT status FROM coexistence.chatbots WHERE id = $1`, [req.params.id]);
    const check = validateWorkflow(rows[0].config, { automationId: req.params.id, otherIds: await otherAutomationIds() });
    if (cur[0] && cur[0].status === 'active' && check.errors.length) return res.status(400).json({ error: 'That version has problems; switch the automation off before restoring it.', validation: check });
    await pool.query(`UPDATE coexistence.chatbots SET config = $2, updated_at = NOW() WHERE id = $1`, [req.params.id, JSON.stringify(rows[0].config)]);
    const version = await saveVersion(req.params.id, rows[0].config, req.user && req.user.id, `Restored from version ${req.params.version}`);
    res.json({ ok: true, version, validation: check });
  } catch (err) { console.error('[chatbots] restore:', err.message); res.status(500).json({ error: 'Failed to restore' }); }
});

// Retry a failed run from the block that failed.
router.post('/executions/:id/retry', requireAction(['automations.toggle', 'automations.edit']), async (req, res) => {
  try {
    const run = await require('../engine/automationEngine').retryExecution(req.params.id);
    const { rows } = await pool.query(`SELECT id, status, error_message FROM coexistence.automation_executions WHERE id = $1`, [run.id]);
    res.json({ execution: rows[0] });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[chatbots] retry:', err.message); res.status(500).json({ error: 'Retry failed' });
  }
});

router.post('/executions/:id/cancel', requireAction(['automations.toggle', 'automations.edit']), async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE coexistence.automation_executions
          SET status = 'cancelled',
              completed_at = NOW(),
              error_message = COALESCE(error_message, 'Cancelled by user')
        WHERE id = $1 AND status IN ('running', 'paused', 'queued')
        RETURNING *`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(409).json({ error: 'Execution is already finished — nothing to stop.' });
    }
    res.json(rows[0]);
  } catch (err) {
    console.error('[chatbots] cancel execution error:', err.message);
    res.status(500).json({ error: 'Failed to cancel execution' });
  }
});

module.exports = { router, sanitizeToLinear };
