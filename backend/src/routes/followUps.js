// Follow-up sequences API (inside a business).
//   GET/POST /follow-ups, GET/PUT/DELETE /follow-ups/:id          automations.view / automations.edit
//   GET  /follow-ups/:id/enrollments?status=                      automations.view
//   POST /follow-ups/:id/enroll { leadIds?: [], phones?: [] }     customers.edit
//   POST /follow-up-enrollments/:id/stop                          customers.edit
//   POST /follow-ups/run-now                                      automations.edit (process due steps immediately)
const express = require('express');
const pool = require('../db');
const { requireAction } = require('../middleware/access');
const F = require('../services/followUps');
const router = express.Router();
const bad = (s, m) => Object.assign(new Error(m), { status: s, expose: true });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.expose) return res.status(e.status).json({ error: e.message }); console.error('[follow-ups]', e.message); res.status(500).json({ error: 'Request failed' }); } };

function clean(b = {}) {
  const name = String(b.name || '').trim().slice(0, 120);
  if (!name) throw bad(400, 'Give the sequence a name');
  const steps = (Array.isArray(b.steps) ? b.steps : []).slice(0, 20).map((s, i) => {
    const st = { delayValue: Math.max(0, Number(s.delayValue) || 0), delayUnit: ['minutes', 'hours', 'days'].includes(s.delayUnit) ? s.delayUnit : 'hours',
      template: s.template ? String(s.template).trim().slice(0, 512) : null, language: s.language ? String(s.language).slice(0, 15) : null,
      text: s.text ? String(s.text).slice(0, 4096) : null, onlyIfStatus: Array.isArray(s.onlyIfStatus) ? s.onlyIfStatus.filter(x => ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].includes(x)) : [] };
    if (!st.template && !st.text) throw bad(400, `Step ${i + 1}: choose an approved template or write a text message`);
    if (st.delayUnit === 'minutes' && st.delayValue < 1 && i > 0) throw bad(400, `Step ${i + 1}: wait at least 1 minute`);
    return st;
  });
  if (!steps.length) throw bad(400, 'Add at least one step');
  const wh = b.workingHours || {};
  const hm = (v, d) => (/^\d{1,2}:\d{2}$/.test(String(v || '')) ? String(v) : d);
  return {
    name, active: b.active !== false, trigger: b.trigger === 'lead_created' ? 'lead_created' : 'manual',
    sources: (Array.isArray(b.triggerSources) ? b.triggerSources : String(b.triggerSources || '').split(',')).map(x => String(x).trim()).filter(Boolean).slice(0, 20),
    steps, stopOnReply: b.stopOnReply !== false,
    stopOnStatus: (Array.isArray(b.stopOnStatus) ? b.stopOnStatus : ['won', 'lost']).filter(x => ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].includes(x)),
    wh: { enabled: wh.enabled !== false, start: hm(wh.start, '09:00'), end: hm(wh.end, '19:00'), days: (Array.isArray(wh.days) && wh.days.length ? wh.days : [1, 2, 3, 4, 5, 6]).map(Number).filter(d => d >= 0 && d <= 6) },
  };
}
const view = (r) => ({ id: Number(r.id), name: r.name, active: r.active, trigger: r.trigger, triggerSources: r.trigger_sources, steps: r.steps, stopOnReply: r.stop_on_reply,
  stopOnStatus: r.stop_on_status, workingHours: r.working_hours, createdAt: r.created_at, updatedAt: r.updated_at,
  counts: r.counts || undefined });

router.get('/follow-ups', requireAction(['automations.view', 'customers.view']), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT s.*, (SELECT json_object_agg(status, n) FROM (SELECT status, COUNT(*)::int n FROM coexistence.follow_up_enrollments e WHERE e.sequence_id = s.id GROUP BY status) x) AS counts
       FROM coexistence.follow_up_sequences s ORDER BY s.created_at DESC`);
  res.json({ sequences: rows.map(view) });
}));
router.post('/follow-ups', requireAction('automations.edit'), wrap(async (req, res) => {
  const c = clean(req.body);
  const { rows } = await pool.query(
    `INSERT INTO coexistence.follow_up_sequences (name, active, trigger, trigger_sources, steps, stop_on_reply, stop_on_status, working_hours, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,(SELECT id FROM coexistence.forgecrm_users WHERE id = $9)) RETURNING *`, [c.name, c.active, c.trigger, c.sources, JSON.stringify(c.steps), c.stopOnReply, c.stopOnStatus, JSON.stringify(c.wh), req.user.id]);
  res.status(201).json({ sequence: view(rows[0]) });
}));
router.put('/follow-ups/:id', requireAction('automations.edit'), wrap(async (req, res) => {
  const c = clean(req.body);
  const { rows } = await pool.query(
    `UPDATE coexistence.follow_up_sequences SET name=$2, active=$3, trigger=$4, trigger_sources=$5, steps=$6, stop_on_reply=$7, stop_on_status=$8, working_hours=$9, updated_at=NOW()
      WHERE id=$1 RETURNING *`, [Number(req.params.id), c.name, c.active, c.trigger, c.sources, JSON.stringify(c.steps), c.stopOnReply, c.stopOnStatus, JSON.stringify(c.wh)]);
  if (!rows[0]) throw bad(404, 'Sequence not found');
  res.json({ sequence: view(rows[0]) });
}));
router.delete('/follow-ups/:id', requireAction('automations.edit'), wrap(async (req, res) => {
  const { rowCount } = await pool.query(`DELETE FROM coexistence.follow_up_sequences WHERE id=$1`, [Number(req.params.id)]);
  if (!rowCount) throw bad(404, 'Sequence not found');
  res.json({ ok: true });
}));
router.get('/follow-ups/:id/enrollments', requireAction(['automations.view', 'customers.view']), wrap(async (req, res) => {
  const p = [Number(req.params.id)]; let w = '';
  if (['active', 'completed', 'stopped', 'failed'].includes(req.query.status)) { p.push(req.query.status); w = 'AND e.status = $2'; }
  const { rows } = await pool.query(
    `SELECT e.id, e.lead_id, e.phone, e.name, e.step_index, e.next_run_at, e.status, e.stop_reason, e.history, e.created_at, e.updated_at
       FROM coexistence.follow_up_enrollments e WHERE e.sequence_id = $1 ${w} ORDER BY e.created_at DESC LIMIT 500`, p);
  res.json({ enrollments: rows });
}));
router.post('/follow-ups/:id/enroll', requireAction('customers.edit'), wrap(async (req, res) => {
  const { rows: s } = await pool.query(`SELECT * FROM coexistence.follow_up_sequences WHERE id=$1`, [Number(req.params.id)]);
  if (!s[0]) throw bad(404, 'Sequence not found');
  const leadIds = (req.body.leadIds || []).map(Number).filter(Boolean).slice(0, 1000);
  const phones = (req.body.phones || []).map(String).slice(0, 1000);
  const client = await pool.connect(); const results = [];
  try {
    if (leadIds.length) {
      const { rows: leads } = await client.query(`SELECT id, phone, name FROM coexistence.leads WHERE id = ANY($1::bigint[])`, [leadIds]);
      for (const l of leads) results.push({ leadId: Number(l.id), ...(await F.enroll(client, { sequence: s[0], leadId: l.id, phone: l.phone, name: l.name, by: req.user.id })) });
    }
    for (const ph of phones) results.push({ phone: ph, ...(await F.enroll(client, { sequence: s[0], phone: ph, by: req.user.id })) });
  } finally { client.release(); }
  res.json({ enrolled: results.filter(r => r.ok).length, skipped: results.filter(r => !r.ok), results });
}));
router.post('/follow-up-enrollments/:id/stop', requireAction('customers.edit'), wrap(async (req, res) => {
  const { rowCount } = await pool.query(`UPDATE coexistence.follow_up_enrollments SET status='stopped', stop_reason='stopped by user #' || $2, next_run_at=NULL, updated_at=NOW() WHERE id=$1 AND status='active'`,
    [Number(req.params.id), String(req.user.id)]);
  if (!rowCount) throw bad(404, 'Not active');
  res.json({ ok: true });
}));
router.post('/follow-ups/run-now', requireAction('automations.edit'), wrap(async (req, res) => {
  res.json(await F.runDue());
}));
module.exports = { router };
