// Health & Errors page API (platform level — mounted before the tenant middleware).
//   GET  /health/overview                         all businesses the caller may see, with counts
//   GET  /health/businesses/:id/issues            one business's problems (?source=&status=open|solved|all)
//   POST /health/businesses/:id/issues/resolve    mark one problem solved / reopen it
// Platform admins see every business. Members see businesses where their role has errors.view;
// marking solved needs errors.resolve.
const { Router } = require('express');
const pool = require('../db');
const { isAdmin, effectiveBusinessActions } = require('../permissions');
const { capActions } = require('../features');
const { CATEGORIES, overview, listIssues, setSolved, activity } = require('../services/healthIssues');

const router = Router();

async function allowedBusinesses(req, action) {
  if (isAdmin(req.user)) {
    const { rows } = await pool.query(
      `SELECT id, name, status FROM coexistence.businesses WHERE deleted_at IS NULL AND status <> 'archived' ORDER BY name`);
    return rows;
  }
  const { rows } = await pool.query(
    `SELECT b.id, b.name, b.status, b.features, m.role, m.permissions
       FROM coexistence.business_access m JOIN coexistence.businesses b ON b.id = m.business_id
      WHERE m.user_id = $1 AND m.is_active AND b.deleted_at IS NULL AND b.status <> 'archived' ORDER BY b.name`, [req.user.id]);
  return rows.filter(r => capActions(effectiveBusinessActions(r.role, r.permissions), r.features).has(action));
}

router.get('/health/overview', async (req, res) => {
  try {
    const bizs = await allowedBusinesses(req, 'errors.view');
    const stats = await overview(bizs.map(b => Number(b.id)));
    const byId = new Map(stats.map(s => [s.businessId, s]));
    const { rows: nums } = await pool.query(
      `SELECT business_id, display_phone_number, CASE WHEN meta_status->>'level' IN ('partial','blocked') AND COALESCE(health_status,'unknown') IN ('healthy','unknown') THEN 'unknown_error' ELSE health_status END AS health_status FROM coexistence.whatsapp_accounts WHERE business_id = ANY($1)`,
      [bizs.map(b => Number(b.id))]);
    const businesses = bizs.map(b => {
      const s = byId.get(Number(b.id)) || { open: 0, solved: 0, categories: {}, lastAt: null };
      const numbers = nums.filter(n => Number(n.business_id) === Number(b.id))
        .map(n => ({ number: n.display_phone_number, health: n.health_status || 'unknown' }));
      return { id: Number(b.id), name: b.name, status: b.status, numbers, ...s,
        state: s.open > 0 ? 'error' : numbers.length === 0 ? 'setup' : 'ok' };
    });
    res.json({
      categories: CATEGORIES,
      totals: {
        businesses: businesses.length,
        ok: businesses.filter(b => b.state === 'ok').length,
        withErrors: businesses.filter(b => b.state === 'error').length,
        needSetup: businesses.filter(b => b.state === 'setup').length,
        open: businesses.reduce((n, b) => n + b.open, 0),
        solved: businesses.reduce((n, b) => n + b.solved, 0),
      },
      businesses,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[health] overview error:', err.message);
    res.status(500).json({ error: 'Failed to load health overview' });
  }
});

async function checkBusiness(req, res, action) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: 'Invalid business id' }); return null; }
  const list = await allowedBusinesses(req, action);
  const b = list.find(x => Number(x.id) === id);
  if (!b) { res.status(403).json({ error: 'You do not have access to this business\'s errors' }); return null; }
  return b;
}

router.get('/health/businesses/:id/issues', async (req, res) => {
  try {
    const b = await checkBusiness(req, res, 'errors.view'); if (!b) return;
    const status = ['open', 'solved', 'all'].includes(req.query.status) ? req.query.status : 'open';
    const items = await listIssues(Number(b.id), { source: req.query.source, status, limit: Number(req.query.limit) || 200, q: req.query.q });
    res.json({ business: { id: Number(b.id), name: b.name }, categories: CATEGORIES, items });
  } catch (err) {
    console.error('[health] issues error:', err.message);
    res.status(500).json({ error: 'Failed to load errors' });
  }
});

// Full activity log of one business (messages, automations, broadcasts, templates, AI agents,
// numbers, Meta webhooks, team actions), each with status ok / pending / error.
router.get('/health/businesses/:id/activity', async (req, res) => {
  try {
    const b = await checkBusiness(req, res, 'errors.view'); if (!b) return;
    const state = ['ok', 'pending', 'error', 'all'].includes(req.query.state) ? req.query.state : 'all';
    const data = await activity(Number(b.id), {
      source: req.query.source, state, days: req.query.days, q: req.query.q, limit: req.query.limit,
    });
    res.json({ business: { id: Number(b.id), name: b.name }, ...data });
  } catch (err) {
    console.error('[health] activity error:', err.message);
    res.status(500).json({ error: 'Failed to load activity' });
  }
});

router.post('/health/businesses/:id/issues/resolve', async (req, res) => {
  try {
    const b = await checkBusiness(req, res, 'errors.resolve'); if (!b) return;
    const { source, sourceId, solved = true, note } = req.body || {};
    if (!source || sourceId == null) return res.status(400).json({ error: 'source and sourceId are required' });
    await setSolved(Number(b.id), String(source), String(sourceId), !!solved, req.user.id, note ? String(note).slice(0, 500) : null);
    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[health] resolve error:', err.message);
    res.status(500).json({ error: 'Failed to update' });
  }
});

// Errors that happened outside any business (start-up, schedulers, platform pages). Platform admins only.
router.get('/health/platform-errors', async (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Platform admins only' });
  try {
    const { rows } = await pool.query(`SELECT id, source, message, count, first_at, last_at FROM coexistence.system_error_logs WHERE business_id IS NULL ORDER BY last_at DESC LIMIT 200`);
    res.json({ items: rows.map(r => ({ ...r, id: Number(r.id) })) });
  } catch (err) { console.error('[health] platform errors:', err.message); res.status(500).json({ error: 'Failed to load errors' }); }
});
router.delete('/health/platform-errors/:id', async (req, res) => {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Platform admins only' });
  await pool.query(`DELETE FROM coexistence.system_error_logs WHERE id = $1 AND business_id IS NULL`, [Number(req.params.id)]).catch(() => {});
  res.json({ ok: true });
});

module.exports = { router };
