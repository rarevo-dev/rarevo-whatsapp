// Multi-business (multi-tenant) context.
//
// A "business" is one of the agency's clients. Every request/job/webhook that
// touches tenant data runs inside runInBusiness(id, fn). db.js reads the id
// from AsyncLocalStorage and, for every query made inside that context, switches
// the Postgres session to the RLS-restricted role `forgechat_tenant` with
// `app.business_id` set — so the database itself guarantees one business can
// never read or write another business's rows (see migration 058).
//
// Code running OUTSIDE a business context is "platform level" (auth, the
// businesses dashboard, webhook routing, schedulers). Keep it to that.

const { AsyncLocalStorage } = require('async_hooks');
const { normalizeBusinessRole, effectiveBusinessActions, ACTIONS } = require('./permissions');
const { capActions, routeAllowed } = require('./features');

const als = new AsyncLocalStorage();

function getBusinessId() {
  const s = als.getStore();
  return s ? s.businessId : null;
}

function normaliseId(id) {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Run fn with every DB call scoped to `businessId`. */
function runInBusiness(businessId, fn) {
  const id = normaliseId(businessId);
  if (!id) throw new Error(`runInBusiness: invalid business id "${businessId}"`);
  return als.run({ businessId: id }, fn);
}

/** Run fn at platform level even when called from inside a business context. */
function runAsPlatform(fn) {
  return als.exit(fn);
}

/**
 * Run fn once per active business, each inside its own context. Errors in one
 * business never stop the others. Used by schedulers.
 */
async function forEachActiveBusiness(fn, { onlyIfExists } = {}) {
  const pool = require('./db');
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT id FROM coexistence.businesses
      WHERE deleted_at IS NULL AND status IN ('onboarding','active')
        ${onlyIfExists ? `AND EXISTS (${onlyIfExists})` : ''} ORDER BY id`
  ));
  for (const { id } of rows) {
    try {
      await runInBusiness(id, () => fn(id));
    } catch (err) {
      console.error(`[tenant] job failed for business ${id}:`, err.message);
    }
  }
}

// Every successful write inside a business (POST/PUT/PATCH/DELETE) is recorded in
// business_audit_log with the acting user, their role there (or super_admin), IP,
// request and result. Bodies are NOT stored (they can hold passwords/tokens); only
// the names of the fields that were sent.
const SECRET_KEY = /pass|token|secret|key|otp|pin|authorization|cookie/i;
function auditWrites(req, res, pool) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
  const businessId = req.business && req.business.id;
  res.on('finish', () => {
    if (res.statusCode >= 400 || req.skipAutoAudit) return;
    const route = req.route && req.route.path ? (req.baseUrl || '') + req.route.path : String(req.originalUrl || req.path || '').split('?')[0];
    const fields = req.body && typeof req.body === 'object' ? Object.keys(req.body).filter(k => !SECRET_KEY.test(k)).slice(0, 30) : [];
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || null;
    runAsPlatform(() => pool.query(
      `INSERT INTO coexistence.business_audit_log (business_id, user_id, action, details, actor_role, ip, method, path, status_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [businessId, req.user && req.user.id || null, `${req.method} ${route}`.slice(0, 200),
       JSON.stringify({ params: req.params || {}, fields }),
       req.businessRole === 'platform_admin' ? 'super_admin' : (req.businessRole || null),
       ip, req.method, String(req.originalUrl || '').split('?')[0].slice(0, 300), res.statusCode]
    )).catch(e => console.error('[audit] write log failed:', e.message));
  });
}

/**
 * Express middleware (after authMiddleware): picks the business the caller is
 * working in from the X-Business-Id header (or ?businessId= for EventSource,
 * which cannot send headers), checks they may access it, then runs the rest of
 * the request inside that business context.
 */
function tenantMiddleware() {
  const pool = require('./db');
  return async (req, res, next) => {
    try {
      const id = normaliseId(req.headers['x-business-id'] || req.query.businessId);
      if (!id) {
        return res.status(400).json({ error: 'No business selected', code: 'BUSINESS_REQUIRED' });
      }
      const { rows } = await runAsPlatform(() => pool.query(
        `SELECT id, name, slug, status, features, category FROM coexistence.businesses WHERE id = $1 AND deleted_at IS NULL`, [id]
      ));
      const biz = rows[0];
      if (!biz || biz.status === 'archived') {
        return res.status(404).json({ error: 'Business not found', code: 'BUSINESS_NOT_FOUND' });
      }
      if (req.user?.role !== 'admin') {
        // Looked up on EVERY request (never cached in the token), so removing a member from a
        // business or changing their role/permissions takes effect on their very next call.
        const m = await runAsPlatform(() => pool.query(
          `SELECT role, permissions, is_active FROM coexistence.business_access WHERE business_id = $1 AND user_id = $2`,
          [id, req.user?.id]
        ));
        if (m.rows.length === 0) {
          return res.status(403).json({ error: 'You do not have access to this business', code: 'BUSINESS_FORBIDDEN' });
        }
        if (m.rows[0].is_active === false) {
          return res.status(403).json({ error: 'Your access to this business has been deactivated. Contact the business admin.', code: 'MEMBER_DEACTIVATED' });
        }
        req.businessRole = normalizeBusinessRole(m.rows[0].role);
        // Only the options approved for this business (features.js); read live, like the role above.
        const roleActions = effectiveBusinessActions(m.rows[0].role, m.rows[0].permissions);
        req.businessActions = capActions(roleActions, biz.features);
        // Whether they see every customer depends on their role, not on Chats being switched on.
        req.canSeeAll = roleActions.has('chats.assign');
        if (!routeAllowed(req.method, req.path, biz.features)) {
          return res.status(403).json({ error: 'This option is not switched on for your business. Ask your Rarevo admin.', code: 'OPTION_OFF' });
        }
      } else {
        req.businessRole = 'platform_admin';
        req.businessActions = new Set(ACTIONS); // platform admins hold every action in every business
      }
      req.business = biz;
      auditWrites(req, res, pool);
      als.run({ businessId: biz.id }, next);
    } catch (err) {
      console.error('[tenant] middleware error:', err.message);
      res.status(500).json({ error: 'Failed to resolve business' });
    }
  };
}

module.exports = {
  auditWrites,
  getBusinessId,
  runInBusiness,
  runAsPlatform,
  forEachActiveBusiness,
  tenantMiddleware,
};
