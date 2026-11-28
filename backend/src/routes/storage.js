// Storage management API.
//   Business (inside a business context):   GET  /storage
//   Super Admin (platform level):            GET  /admin/storage
//                                            GET  /admin/business-cards
//                                            PUT  /businesses/:id/storage
//                                            POST /businesses/:id/storage/reconcile
//                                            POST /admin/storage/reconcile
const express = require('express');
const pool = require('../db');
const storage = require('../services/storage');
const { adminOnly, requireAction } = require('../middleware/access');
const { runAsPlatform } = require('../tenant');

const platformRouter = express.Router();   // mounted before tenantMiddleware
const router = express.Router();           // mounted after tenantMiddleware

async function audit(businessId, userId, action, details = {}) {
  try {
    await runAsPlatform(() => pool.query(
      `INSERT INTO coexistence.business_audit_log (business_id, user_id, action, details) VALUES ($1,$2,$3,$4)`,
      [businessId, userId || null, action, JSON.stringify(details)]));
  } catch (e) { console.error('[storage] audit failed:', e.message); }
}

// ── Business ──────────────────────────────────────────────────────────────
router.get('/storage', requireAction(['usage.view', 'settings.view', 'dashboard.view']), async (req, res) => {
  try {
    res.json(await storage.getDashboard(req.business.id));
  } catch (err) {
    console.error('[storage] dashboard error:', err.message);
    res.status(500).json({ error: 'Failed to load storage' });
  }
});

// ── Super Admin ───────────────────────────────────────────────────────────
platformRouter.get('/admin/storage', adminOnly, async (req, res) => {
  try { res.json(await storage.getPlatformOverview()); }
  catch (err) { console.error('[storage] overview error:', err.message); res.status(500).json({ error: 'Failed to load storage overview' }); }
});

platformRouter.put('/businesses/:id/storage', adminOnly, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    // Accept GB or MB; minimum 1 MB, maximum 100 TB.
    const bytes = req.body && req.body.limitMb != null ? Number(req.body.limitMb) * 1024 ** 2 : Number(req.body && req.body.limitGb) * storage.GB;
    if (!id || !Number.isFinite(bytes) || bytes < 1024 ** 2 - 1 || bytes > 100000 * storage.GB) {
      return res.status(400).json({ error: 'Enter a storage allocation between 1 MB and 100000 GB' });
    }
    let warn = null;
    if (Array.isArray(req.body.warnPcts)) {
      warn = req.body.warnPcts.map(Number).filter(n => Number.isInteger(n) && n > 0 && n < 100).sort((a, b) => a - b).slice(0, 3);
      if (!warn.length) warn = null;
    }
    const before = await storage.getUsage(id).catch(() => null);
    if (!before) return res.status(404).json({ error: 'Business not found' });
    const after = await storage.setLimit(id, bytes, warn);
    await audit(id, req.user && req.user.id, 'storage.limit_changed',
      { fromBytes: before.limitBytes, toBytes: after.limitBytes, warnPcts: after.warnPcts, usedBytes: after.usedBytes });
    res.json(after);
  } catch (err) {
    console.error('[storage] set limit error:', err.message);
    res.status(500).json({ error: 'Failed to change storage allocation' });
  }
});

platformRouter.post('/businesses/:id/storage/reconcile', adminOnly, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const report = await storage.reconcile(id);
    await audit(id, req.user && req.user.id, 'storage.reconciled', report);
    res.json(report);
  } catch (err) {
    console.error('[storage] reconcile error:', err.message);
    res.status(500).json({ error: 'Failed to reconcile storage' });
  }
});

platformRouter.post('/admin/storage/reconcile', adminOnly, async (req, res) => {
  try {
    const { rows } = await runAsPlatform(() => pool.query(`SELECT id FROM coexistence.businesses WHERE deleted_at IS NULL`));
    const reports = [];
    for (const r of rows) reports.push(await storage.reconcile(r.id));
    res.json({ reports });
  } catch (err) {
    console.error('[storage] reconcile-all error:', err.message);
    res.status(500).json({ error: 'Failed to reconcile storage' });
  }
});

// Business cards for the Super Admin dashboard: search, filter, sort, paginate.
const SORTS = {
  name: 'b.name ASC', newest: 'b.created_at DESC', oldest: 'b.created_at ASC',
  storage: 'used DESC', storage_pct: 'pct DESC', customers: 'customers DESC', employees: 'employees DESC',
};
platformRouter.get('/admin/business-cards', adminOnly, async (req, res) => {
  try {
    const q = String(req.query.search || '').trim();
    const status = String(req.query.status || 'all');
    const storageFilter = String(req.query.storage || 'all'); // all | warning | full
    const sort = SORTS[req.query.sort] ? req.query.sort : 'name';
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 12));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const params = [];
    const where = ['b.deleted_at IS NULL'];
    if (q) { params.push(`%${q}%`); where.push(`(b.name ILIKE $${params.length} OR b.slug ILIKE $${params.length} OR b.industry ILIKE $${params.length} OR adm.email ILIKE $${params.length} OR CAST(b.id AS TEXT) = $${params.length + 1})`); params.push(q); }
    if (['active', 'paused', 'onboarding', 'archived'].includes(status)) { params.push(status); where.push(`b.status = $${params.length}`); }
    const base = `
      FROM coexistence.businesses b
      LEFT JOIN LATERAL (
        SELECT u.id, COALESCE(u.display_name, u.username) AS name, u.email
          FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
         WHERE m.business_id = b.id AND m.role IN ('business_admin','business_manager','manager')
         ORDER BY CASE m.role WHEN 'business_admin' THEN 0 ELSE 1 END, m.user_id LIMIT 1) adm ON TRUE
      LEFT JOIN LATERAL (SELECT COUNT(*)::int AS n FROM coexistence.business_members m WHERE m.business_id = b.id) emp ON TRUE
      LEFT JOIN LATERAL (SELECT COUNT(*)::int AS n FROM coexistence.contacts c WHERE c.business_id = b.id) cus ON TRUE
      LEFT JOIN LATERAL (SELECT COUNT(DISTINCT (ch.wa_number, ch.contact_number))::int AS n FROM coexistence.chat_history ch WHERE ch.business_id = b.id) conv ON TRUE
      LEFT JOIN LATERAL (SELECT COUNT(*)::int AS n,
                                COUNT(*) FILTER (WHERE wa.health_status NOT IN ('healthy','unknown'))::int AS bad
                           FROM coexistence.whatsapp_accounts wa WHERE wa.business_id = b.id AND wa.is_active) wa ON TRUE
      LEFT JOIN LATERAL (SELECT COALESCE(SUM(size_bytes),0)::bigint AS used FROM coexistence.storage_files f WHERE f.business_id = b.id) st ON TRUE
      WHERE ${where.join(' AND ')}`;
    const pctExpr = `CASE WHEN b.storage_limit_bytes > 0 THEN st.used * 100.0 / b.storage_limit_bytes ELSE 0 END`;
    const storageWhere = storageFilter === 'full' ? `AND ${pctExpr} >= 100`
      : storageFilter === 'warning' ? `AND ${pctExpr} >= COALESCE(b.storage_warn_pcts[1], 80)` : '';
    const result = await runAsPlatform(async () => {
      const { rows: [c] } = await pool.query(`SELECT COUNT(*)::int AS n ${base} ${storageWhere}`, params);
      const { rows } = await pool.query(
        `SELECT b.id, b.name, b.slug, b.logo_url, b.industry, b.status, b.created_at, b.storage_limit_bytes, b.storage_warn_pcts,
                adm.name AS admin_name, adm.email AS admin_email,
                emp.n AS employees, cus.n AS customers, conv.n AS conversations,
                wa.n AS whatsapp_numbers, wa.bad AS whatsapp_problems,
                st.used, ${pctExpr} AS pct
           ${base} ${storageWhere}
          ORDER BY ${SORTS[sort]}, b.id
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params);
      return { total: c.n, rows };
    });
    res.json({
      total: result.total, page, pageSize, pages: Math.max(1, Math.ceil(result.total / pageSize)),
      cards: result.rows.map(r => ({
        id: Number(r.id), name: r.name, slug: r.slug, logoUrl: r.logo_url, category: r.industry, status: r.status, createdAt: r.created_at,
        admin: r.admin_name ? { name: r.admin_name, email: r.admin_email } : null,
        employees: r.employees, customers: r.customers, conversations: r.conversations,
        whatsapp: { numbers: r.whatsapp_numbers, problems: r.whatsapp_problems,
          status: r.whatsapp_numbers === 0 ? 'not_connected' : r.whatsapp_problems > 0 ? 'error' : 'connected' },
        ...{ storage: (() => { const s = { limitBytes: Number(r.storage_limit_bytes), usedBytes: Number(r.used) };
          const pct = s.limitBytes ? Math.round((s.usedBytes / s.limitBytes) * 1000) / 10 : 0;
          return { ...s, remainingBytes: Math.max(0, s.limitBytes - s.usedBytes), pct, level: storage.level(pct, r.storage_warn_pcts) }; })() },
      })),
    });
  } catch (err) {
    console.error('[storage] business cards error:', err.message);
    res.status(500).json({ error: 'Failed to load businesses' });
  }
});

module.exports = { router, platformRouter };
