const { Router } = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const pool = require('./db');
const { effectivePages } = require('./permissions');
const { passwordProblem, isKnownDefaultPassword } = require('./util/passwordPolicy');

// Build the full session for a user: identity + role + the resolved page list
// + the WhatsApp numbers they're assigned to. The frontend uses `pages` to
// gate nav/routes and `role` to decide admin-only UI.
async function loadUserSession(userId) {
  const { rows } = await pool.query(
    `SELECT id, username, email, display_name, role, permissions, is_active, last_login_at, must_change_password, is_staff
       FROM coexistence.forgecrm_users WHERE id = $1`,
    [userId]
  );
  const u = rows[0];
  if (!u) return null;
  const { rows: waRows } = await pool.query(
    `SELECT wa_number FROM coexistence.user_wa_assignments WHERE user_id = $1`,
    [userId]
  );
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    displayName: u.display_name,
    role: u.role, isStaff: !!u.is_staff,
    isActive: u.is_active,
    mustChangePassword: !!u.must_change_password,
    permissions: u.permissions || null,
    pages: Array.from(effectivePages({ role: u.role, permissions: u.permissions })),
    assignedWaNumbers: waRows.map(r => r.wa_number),
  };
}

// JWT_SECRET is guaranteed present + strong by util/instanceSecrets, which runs
// first in index.js (resolves from env, else a persisted file, else generates
// one). The fallback below only matters for non-standard entry points.
const DEV_FALLBACK_SECRET = 'forgecrm-dev-secret-change-me';
const JWT_SECRET = process.env.JWT_SECRET || DEV_FALLBACK_SECRET;
if (process.env.NODE_ENV === 'production' && JWT_SECRET === DEV_FALLBACK_SECRET) {
  // Anyone who knows this public string could forge an admin session. Refuse to start.
  throw new Error('JWT_SECRET is not set. Refusing to start in production with the built-in development secret.');
}
const COOKIE_NAME = 'forgecrm_token';
const TOKEN_EXPIRY = '24h';

const router = Router();

// Brute-force protection: count only FAILED attempts, per IP + email, 10 per 15 minutes.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email || '').trim().toLowerCase().slice(0, 100)}`,
  handler: (req, res) => res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' }),
});

// Ensure tables exist on startup
async function ensureTables() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS coexistence.forgecrm_users (
        id         BIGSERIAL PRIMARY KEY,
        username   TEXT NOT NULL UNIQUE,
        email      TEXT NOT NULL UNIQUE,
        password   TEXT NOT NULL,
        display_name TEXT,
        role       TEXT NOT NULL DEFAULT 'viewer',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Optional pre-seeded platform admin. NOTHING is created unless BOTH DEFAULT_ADMIN_EMAIL and
    // DEFAULT_ADMIN_PASSWORD are set in the environment — there is no built-in password any more.
    // With neither set, the first-run setup wizard creates the admin in the browser.
    // The password is never overwritten afterwards, so changing it in the app sticks.
    {
      const defEmail = (process.env.DEFAULT_ADMIN_EMAIL || '').trim().toLowerCase();
      const defPass = process.env.DEFAULT_ADMIN_PASSWORD || '';
      if (defEmail && defPass) {
        const problem = passwordProblem(defPass, { email: defEmail });
        if (problem) {
          console.error(`[auth] DEFAULT_ADMIN_PASSWORD rejected (${problem}) — default admin NOT created.`);
        } else {
          const { rowCount } = await client.query('SELECT 1 FROM coexistence.forgecrm_users WHERE email = $1', [defEmail]);
          if (rowCount === 0) {
            const hash = await bcrypt.hash(defPass, 10);
            await client.query(
              `INSERT INTO coexistence.forgecrm_users (username, email, password, display_name, role)
               VALUES ($1, $1, $2, 'Rarevo Admin', 'admin') ON CONFLICT DO NOTHING`, [defEmail, hash]);
            console.log(`[auth] Default admin '${defEmail}' created from environment.`);
          }
        }
      }
    }

    // First admin: when the users table is empty, only seed non-interactively if
    // ADMIN_PASSWORD is provided (headless/CI installs). Otherwise leave the
    // table empty so the first-run UI setup wizard (GET /auth/status ->
    // setupRequired, POST /auth/setup) creates the admin in the browser. No
    // password is ever generated or written to disk.
    const { rows } = await client.query('SELECT COUNT(*) FROM coexistence.forgecrm_users');
    if (parseInt(rows[0].count, 10) === 0) {
      if (process.env.ADMIN_PASSWORD && passwordProblem(process.env.ADMIN_PASSWORD, { email: process.env.ADMIN_EMAIL || '' })) {
        console.error(`[auth] ADMIN_PASSWORD rejected (${passwordProblem(process.env.ADMIN_PASSWORD, { email: process.env.ADMIN_EMAIL || '' })}) — admin NOT seeded; the setup wizard will be shown.`);
      } else if (process.env.ADMIN_PASSWORD) {
        const adminEmail = (process.env.ADMIN_EMAIL || 'admin@rarevo.local').trim().toLowerCase();
        const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
        await client.query(
          `INSERT INTO coexistence.forgecrm_users (username, email, password, display_name, role)
           VALUES ('admin', $1, $2, 'Admin', 'admin')`,
          [adminEmail, hash]
        );
        console.log(`[auth] Seeded admin '${adminEmail}' from ADMIN_PASSWORD.`);
      } else {
        console.log('[auth] No users yet — the first-run setup wizard will create the admin account in the UI.');
      }
    }
  } finally {
    client.release();
  }
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, displayName: user.display_name, role: user.role, tv: user.token_version || 0 },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

async function authMiddleware(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
  // Legacy tokens (issued by the single-user build) carry no role. Force a
  // clean re-login so every session has a role for permission checks.
  if (!payload.role) {
    res.clearCookie(COOKIE_NAME);
    return res.status(401).json({ error: 'Session expired, please sign in again' });
  }
  try {
    // Re-check the live account on every request so a deactivated or demoted
    // user loses access immediately, instead of keeping their old privileges
    // until the 24h token expires. The fresh role also overrides any stale role
    // embedded in the JWT (an admin who demotes a user takes effect at once).
    const { rows } = await pool.query(
      'SELECT role, is_active, token_version FROM coexistence.forgecrm_users WHERE id = $1',
      [payload.id]
    );
    const u = rows[0];
    if (!u) {
      res.clearCookie(COOKIE_NAME);
      return res.status(401).json({ error: 'User not found' });
    }
    if (u.is_active === false) {
      res.clearCookie(COOKIE_NAME);
      return res.status(403).json({ error: 'Account disabled' });
    }
    // Password change/reset, deactivation, role change or access removal bump token_version,
    // which logs the user out of every device immediately.
    if ((payload.tv || 0) !== (u.token_version || 0)) {
      res.clearCookie(COOKIE_NAME);
      return res.status(401).json({ error: 'Session expired, please sign in again' });
    }
    req.user = { ...payload, role: u.role };
    next();
  } catch (err) {
    console.error('[auth] authMiddleware account check failed:', err.message);
    res.status(500).json({ error: 'Authentication check failed' });
  }
}

// GET /api/auth/business/:slug — public: name and logo for a business's own login page. Nothing else.
const openBusinessBySlug = async (slug) => (await pool.query(
  `SELECT id, name, slug, logo_url FROM coexistence.businesses WHERE slug = $1 AND deleted_at IS NULL AND status <> 'archived'`,
  [String(slug || '').trim().toLowerCase().slice(0, 100)])).rows[0] || null;
const businessPageLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: 'Too many requests. Try again in a few minutes.' }) });
router.get('/auth/business/:slug', businessPageLimiter, async (req, res) => {
  try {
    let b = await openBusinessBySlug(req.params.slug);
    if (!b && req.query.name === '1') { // typed on the login page: the full name, and only when one business has it
      const { rows } = await pool.query(`SELECT name, slug, logo_url FROM coexistence.businesses WHERE lower(name) = lower($1) AND deleted_at IS NULL AND status <> 'archived' LIMIT 2`, [String(req.params.slug).trim().slice(0, 200)]);
      if (rows.length === 1) b = rows[0];
    }
    if (!b) return res.status(404).json({ error: req.query.name === '1' ? 'No business with this name. Type the full name, or use the login link your admin gave you.' : 'This login link is not valid' });
    res.json({ name: b.name, slug: b.slug, logoUrl: b.logo_url || null });
  } catch (err) {
    console.error('[auth] business page error:', err.message);
    res.status(500).json({ error: 'Could not open the login page' });
  }
});

// POST /api/auth/login { email, password, as, business? }. `email` is their email or their login ID. `as` is the category the person picked: admin | team |
// business | support (services/loginTypes.js). `business` is the slug of the business they picked. An ID of another
// category or another business is refused, and the answer never says where that ID would work.
router.post('/auth/login', authLimiter, async (req, res) => {
  const { email, password, business, as } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }
  const { TYPES, loginsOf, mayUse } = require('./services/loginTypes');
  if (!Object.hasOwn(TYPES, String(as))) return res.status(400).json({ error: 'Choose how you sign in first' });
  try {
    // `email` holds what the person typed: their email, or their login ID such as "jeevan".
    const typed = email.trim().toLowerCase();
    const { rows } = await pool.query(
      'SELECT * FROM coexistence.forgecrm_users WHERE lower(email) = $1 OR lower(username) = $1', [typed]);
    const byEmail = rows.filter(u => String(u.email || '').toLowerCase() === typed);
    const user = byEmail.length === 1 ? byEmail[0] : rows.length === 1 ? rows[0] : null; // never guess between two people
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (user.is_active === false) {
      return res.status(403).json({ error: 'Account is disabled. Contact an administrator.' });
    }
    const { rows: mine } = user.role === 'admin' ? { rows: [] } : await pool.query(
      `SELECT b.id, b.slug, b.name, m.role, m.permissions FROM coexistence.business_members m JOIN coexistence.businesses b ON b.id = m.business_id
        WHERE m.user_id = $1 AND m.is_active IS NOT FALSE AND b.deleted_at IS NULL AND b.status <> 'archived' ORDER BY b.name LIMIT 50`, [user.id]);
    const logins = loginsOf(user, mine);
    let slug = String(business || '').trim().toLowerCase();
    if (!slug && (as === 'business' || as === 'support')) {
      // They did not name their business: it is the one they belong to. With several, they choose.
      const own = logins.filter(l => l.type === as);
      if (own.length > 1) return res.status(409).json({ code: 'CHOOSE_BUSINESS', error: 'Choose your business.', businesses: own.map(l => ({ slug: l.slug, name: l.name })) });
      slug = own[0]?.slug || '';
      if (!slug) return res.status(403).json({ code: 'WRONG_LOGIN', error: `Wrong login. This ID is not a ${TYPES[as]} login.` });
    }
    if (!mayUse(logins, as, slug)) {
      return res.status(403).json({ code: 'WRONG_LOGIN', error: slug ? `Wrong login. This ID is not a ${TYPES[as]} login of this business.` : `Wrong login. This ID is not a ${TYPES[as]} login.` });
    }
    const chosen = slug ? mine.find(b => b.slug === slug) : null;
    const businessId = chosen ? Number(chosen.id) : null;
    // This account still uses a password we ship or document → nag until it is changed.
    if (isKnownDefaultPassword(password) && !user.must_change_password) {
      await pool.query(`UPDATE coexistence.forgecrm_users SET must_change_password = TRUE WHERE id = $1`, [user.id]).catch(() => {});
      console.warn(`[auth] '${user.email}' signed in with a known default password — change it now.`);
    }
    const token = signToken(user);
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000,
    });
    // Best-effort: stamp last_login_at; don't fail login if this errors.
    pool.query(`UPDATE coexistence.forgecrm_users SET last_login_at = NOW() WHERE id = $1`, [user.id]).catch(() => {});
    const session = await loadUserSession(user.id);
    res.json({ user: session, businessId, slug: chosen?.slug || null });
  } catch (err) {
    console.error('[auth] login error:', err.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

// GET /api/auth/me
router.get('/auth/me', authMiddleware, async (req, res) => {
  try {
    const session = await loadUserSession(req.user.id);
    if (!session) {
      res.clearCookie(COOKIE_NAME);
      return res.status(401).json({ error: 'User not found' });
    }
    if (session.isActive === false) {
      res.clearCookie(COOKIE_NAME);
      return res.status(403).json({ error: 'Account disabled' });
    }
    res.json({ user: session });
  } catch (err) {
    console.error('[auth] me error:', err.message);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// POST /api/auth/logout
router.post('/auth/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

// GET /api/auth/status — public. Tells the frontend whether to show the
// first-run setup wizard (no users yet) instead of the login screen.
router.get('/auth/status', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM coexistence.forgecrm_users');
    res.json({ setupRequired: rows[0].n === 0 });
  } catch (err) {
    // DB not ready / not migrated yet — let the UI retry.
    res.status(503).json({ error: 'Service starting' });
  }
});

// POST /api/auth/setup — public, ONE-TIME. Creates the first admin only while
// the users table is empty, then issues the auth cookie. Returns 409 once an
// account exists. A transaction-scoped advisory lock serializes concurrent
// setup attempts so exactly one admin is created.
router.post('/auth/setup', authLimiter, async (req, res) => {
  const { email, password, displayName } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const problem = passwordProblem(password, { email });
  if (problem) return res.status(400).json({ error: problem });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(947218531)');
    const { rows: cnt } = await client.query('SELECT COUNT(*)::int AS n FROM coexistence.forgecrm_users');
    if (cnt[0].n > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Setup already completed' });
    }
    const hash = await bcrypt.hash(password, 10);
    const { rows: ins } = await client.query(
      `INSERT INTO coexistence.forgecrm_users (username, email, password, display_name, role)
       VALUES ('admin', $1, $2, $3, 'admin')
       RETURNING id, username, display_name, role`,
      [email.trim().toLowerCase(), hash, (displayName || 'Admin').trim()]
    );
    await client.query('COMMIT');
    const token = signToken(ins[0]);
    res.cookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000,
    });
    const session = await loadUserSession(ins[0].id);
    res.status(201).json({ user: session });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    if (err && err.code === '23505') {
      // Unique violation (email/username) — treat as already set up.
      return res.status(409).json({ error: 'Setup already completed' });
    }
    console.error('[auth] setup error:', err.message);
    res.status(500).json({ error: 'Setup failed' });
  } finally {
    client.release();
  }
});

// POST /api/auth/change-password — self-service. Requires the current password, applies the password
// policy, signs the user out of every OTHER device (token_version bump) and keeps this session alive.
router.post('/auth/change-password', authMiddleware, authLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Current and new password are required' });
    const { rows } = await pool.query('SELECT * FROM coexistence.forgecrm_users WHERE id = $1', [req.user.id]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(String(currentPassword), user.password))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    if (String(currentPassword) === String(newPassword)) return res.status(400).json({ error: 'New password must be different from the current one' });
    const problem = passwordProblem(newPassword, { email: user.email });
    if (problem) return res.status(400).json({ error: problem });
    const hash = await bcrypt.hash(String(newPassword), 10);
    const upd = await pool.query(
      `UPDATE coexistence.forgecrm_users
          SET password = $1, token_version = token_version + 1, password_changed_at = NOW(),
              must_change_password = FALSE, updated_at = NOW()
        WHERE id = $2 RETURNING id, username, display_name, role, token_version`, [hash, user.id]);
    res.cookie(COOKIE_NAME, signToken(upd.rows[0]), {
      httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 24 * 60 * 60 * 1000,
    });
    require('./middleware/access').auditLog({ actor: req.user, action: 'user.password_changed', targetType: 'user', targetId: user.id, payload: { self: true } });
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth] change-password error:', err.message);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

module.exports = { router, authMiddleware, ensureTables, COOKIE_NAME };
