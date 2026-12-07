// Business-owned team management. Runs inside the selected business (tenantMiddleware),
// so everything is limited to that business. Business Admins (team.manage) manage their
// own employees; Super Admin can do the same in any business. Nobody here can touch a
// platform admin, and account-wide details (name, email, password) of a person who also
// works for another business can only be changed by the Super Admin.
//
//   GET    /business-team                       list (role, status, last login, workload)   team.view
//   POST   /business-team                       create employee or add existing account     team.manage
//   PUT    /business-team/:userId               role, permissions, title, name/email         team.manage
//   POST   /business-team/:userId/status        { active }                                   team.manage
//   POST   /business-team/:userId/reset-password  → one-time temporary password              team.manage
//   DELETE /business-team/:userId               remove from this business                    team.manage
//   GET    /business-team/:userId/activity      that member's audit trail here               team.view
//   GET    /business-team/invites               pending invitations                          team.manage
//   POST   /business-team/invites               create a one-time invite link                team.manage
//   DELETE /business-team/invites/:id           revoke                                       team.manage
//   GET    /business-audit-log                  this business's audit log                    audit.view
// Public (no login):  GET /invites/:token, POST /invites/:token/accept
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { requireAction } = require('../middleware/access');
const { runAsPlatform, runInBusiness } = require('../tenant');
const { passwordProblem } = require('../util/passwordPolicy');
const P = require('../permissions');

const router = express.Router();
const publicRouter = express.Router();
const MEMBER_ACCOUNT_ROLE = 'bda_sales';
const INVITE_DAYS = parseInt(process.env.INVITE_EXPIRY_DAYS || '7', 10);
const bad = (status, msg) => Object.assign(new Error(msg), { status, expose: true });
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
const isSuper = (req) => P.isAdmin(req.user);

function tempPassword(len = 14) {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#%';
  let out = '';
  for (let i = 0; i < len; i++) out += a[crypto.randomInt(a.length)];
  return out;
}

function roleSpec(body, fallbackRole) {
  const role = body.role ? String(body.role) : fallbackRole;
  if (!P.BUSINESS_ROLES.includes(role)) throw bad(400, `Unknown role "${role}". Use one of: ${P.BUSINESS_ROLES.join(', ')}`);
  let overrides = { grant: [], revoke: [] };
  if (Array.isArray(body.actions)) overrides = P.overridesFromActions(role, body.actions); // explicit checklist
  else if (body.grant !== undefined || body.revoke !== undefined) overrides = P.cleanOverrides(body);
  const customName = role === 'custom' ? String(body.customRoleName || '').trim().slice(0, 60) || 'Custom role' : null;
  return { role, overrides, customName };
}

async function audit(req, action, details = {}) {
  req.skipAutoAudit = true; // a readable entry replaces the generic one
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || null;
  await runAsPlatform(() => pool.query(
    `INSERT INTO coexistence.business_audit_log (business_id, user_id, action, details, actor_role, ip, method, path, status_code)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [req.business.id, req.user.id, action, JSON.stringify(details), isSuper(req) ? 'super_admin' : req.businessRole,
     ip, req.method, String(req.originalUrl || '').split('?')[0].slice(0, 300), 200]));
}

async function loadMembers(businessId, userId = null) {
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT u.id, u.email, u.display_name, u.is_active AS account_active, u.last_login_at, u.must_change_password, u.role AS account_role,
            m.role, m.permissions, m.is_active, m.title, m.custom_role_name, m.created_at AS joined_at,
            (SELECT COUNT(*)::int FROM coexistence.business_members o WHERE o.user_id = u.id AND o.business_id <> m.business_id) AS other_businesses,
            (SELECT COUNT(*)::int FROM coexistence.contacts c WHERE c.business_id = m.business_id AND c.assigned_user_id = u.id) AS assigned_contacts,
            (SELECT COUNT(*)::int FROM coexistence.deals d WHERE d.business_id = m.business_id AND d.assigned_user_id = u.id
                AND COALESCE(d.status, 'open') = 'open') AS open_deals,
            (SELECT MAX(a.created_at) FROM coexistence.business_audit_log a WHERE a.business_id = m.business_id AND a.user_id = u.id) AS last_action_at
       FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      WHERE m.business_id = $1 ${userId ? 'AND u.id = $2' : ''}
      ORDER BY m.is_active DESC, CASE m.role WHEN 'business_admin' THEN 0 ELSE 1 END, u.display_name`,
    userId ? [businessId, userId] : [businessId]));
  return rows.map(r => {
    const role = P.normalizeBusinessRole(r.role);
    const ov = P.cleanOverrides(r.permissions);
    return {
      id: Number(r.id), name: r.display_name, email: r.email, title: r.title,
      role, roleLabel: role === 'custom' ? (r.custom_role_name || 'Custom role') : P.BUSINESS_ROLE_PRESETS[role].label,
      customRoleName: r.custom_role_name, grant: ov.grant, revoke: ov.revoke,
      actions: [...P.effectiveBusinessActions(role, ov)],
      active: r.is_active && r.account_active, memberActive: r.is_active, accountActive: r.account_active,
      lastLoginAt: r.last_login_at, lastActionAt: r.last_action_at, joinedAt: r.joined_at,
      mustChangePassword: r.must_change_password, sharedAccount: r.other_businesses > 0,
      workload: { assignedContacts: r.assigned_contacts, openDeals: r.open_deals },
    };
  });
}

// Guards shared by every change to an existing member.
async function targetMember(req) {
  const userId = parseInt(req.params.userId, 10);
  if (!userId) throw bad(400, 'Invalid member');
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT u.id, u.role AS account_role, m.role, m.is_active,
            (SELECT COUNT(*)::int FROM coexistence.business_members o WHERE o.user_id = u.id AND o.business_id <> $1) AS other_businesses
       FROM coexistence.forgecrm_users u JOIN coexistence.business_members m ON m.user_id = u.id AND m.business_id = $1
      WHERE u.id = $2`, [req.business.id, userId]));
  const t = rows[0];
  if (!t) throw bad(404, 'This person is not a member of this business');
  if (t.account_role === 'admin') throw bad(403, 'Platform admins are managed by the Super Admin only');
  return { ...t, id: userId, role: P.normalizeBusinessRole(t.role) };
}

// A business must always keep at least one active Business Admin (unless a Super Admin acts).
async function assertKeepsAnAdmin(req, target, { newRole, newActive, removing }) {
  if (target.role !== 'business_admin' || !target.is_active) return;
  const losing = removing || newActive === false || (newRole && newRole !== 'business_admin');
  if (!losing) return;
  const { rows: [c] } = await runAsPlatform(() => pool.query(
    `SELECT COUNT(*)::int AS n FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      WHERE m.business_id = $1 AND m.role = 'business_admin' AND m.is_active AND u.is_active AND m.user_id <> $2`,
    [req.business.id, target.id]));
  if (c.n === 0 && !isSuper(req)) throw bad(409, 'This is the only active Business Admin. Make someone else Business Admin first.');
}

// ── Team size limit (businesses.max_team_members, set by the platform admin) ──
// Seats used = active members of this business (platform admins excluded) + pending invites.
async function seatInfo(businessId, db = pool) {
  const { rows: [r] } = await runAsPlatform(() => db.query(
    `SELECT b.max_team_members AS lim,
            (SELECT COUNT(*)::int FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
              WHERE m.business_id = b.id AND m.is_active AND u.role <> 'admin') AS members,
            (SELECT COUNT(*)::int FROM coexistence.business_invites i
              WHERE i.business_id = b.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > NOW()) AS invites
       FROM coexistence.businesses b WHERE b.id = $1`, [businessId]));
  if (!r) return { limit: null, used: 0, members: 0, invites: 0, available: null };
  const used = r.members + r.invites;
  return { limit: r.lim, used, members: r.members, invites: r.invites, available: r.lim == null ? null : Math.max(0, r.lim - used) };
}

async function assertSeatAvailable(businessId, { excludeInvite = false } = {}) {
  const s = await seatInfo(businessId);
  if (s.limit == null) return;
  const used = excludeInvite ? s.used - 1 : s.used;
  if (used >= s.limit) {
    throw bad(409, `Team limit reached: this business can have at most ${s.limit} team member${s.limit === 1 ? '' : 's'} ` +
      `(${s.members} active${s.invites ? ` + ${s.invites} pending invite${s.invites === 1 ? '' : 's'}` : ''}). ` +
      'Deactivate or remove someone, cancel an invite, or ask the platform admin to raise the limit.');
  }
}

function noSelf(req, target, what) {
  if (Number(req.user.id) === Number(target.id) && !isSuper(req)) throw bad(403, `You cannot ${what} yourself. Ask another Business Admin.`);
}

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (err) {
    if (err.expose) return res.status(err.status || 400).json({ error: err.message });
    if (err.code === '23505') return res.status(409).json({ error: 'That email is already in use' });
    console.error('[business-team]', err.message);
    res.status(500).json({ error: 'Team request failed' });
  }
};

// ── List / create ─────────────────────────────────────────────────────────
router.get('/business-team', requireAction(['team.view', 'team.manage']), wrap(async (req, res) => {
  res.json({ members: await loadMembers(req.business.id), catalog: P.permissionCatalog(), seats: await seatInfo(req.business.id) });
}));

router.post('/business-team', requireAction('team.manage'), wrap(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  if (!name) throw bad(400, 'Name is required');
  if (!emailOk(email)) throw bad(400, 'Enter a valid email');
  const spec = roleSpec(b, P.DEFAULT_BUSINESS_ROLE);
  let password = b.password ? String(b.password) : null;
  if (password) { const pb = passwordProblem(password, { email }); if (pb) throw bad(400, pb); }
  await assertSeatAvailable(req.business.id);

  const result = await runAsPlatform(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: ex } = await client.query(`SELECT id, role FROM coexistence.forgecrm_users WHERE lower(email) = $1 OR lower(username) = $1`, [email]);
      let userId; let created = false; let temp = null;
      if (ex[0]) {
        if (ex[0].role === 'admin') throw bad(409, 'That email belongs to a platform admin');
        userId = Number(ex[0].id);
        const { rows: mem } = await client.query(`SELECT 1 FROM coexistence.business_members WHERE business_id = $1 AND user_id = $2`, [req.business.id, userId]);
        if (mem.length) throw bad(409, 'This person is already in this business');
      } else {
        if (!password) { temp = tempPassword(); password = temp; }
        const hash = await bcrypt.hash(password, 10);
        const { rows } = await client.query(
          `INSERT INTO coexistence.forgecrm_users (username, email, password, display_name, role, created_by, must_change_password)
           VALUES ($1,$1,$2,$3,$4,$5,TRUE) RETURNING id`, [email, hash, name, MEMBER_ACCOUNT_ROLE, req.user.id]);
        userId = Number(rows[0].id); created = true;
      }
      await client.query(
        `INSERT INTO coexistence.business_members (business_id, user_id, role, permissions, title, custom_role_name, added_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [req.business.id, userId, spec.role, JSON.stringify(spec.overrides), String(b.title || '').trim().slice(0, 80) || null, spec.customName, req.user.id]);
      await client.query('COMMIT');
      return { userId, created, temp };
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  });
  await audit(req, result.created ? 'team.member_created' : 'team.member_added_existing',
    { userId: result.userId, email, role: spec.role, customRoleName: spec.customName, grant: spec.overrides.grant, revoke: spec.overrides.revoke });
  const [member] = await loadMembers(req.business.id, result.userId);
  res.status(201).json({ member, existingAccount: !result.created, temporaryPassword: result.temp || undefined });
}));

// ── Edit ──────────────────────────────────────────────────────────────────
router.put('/business-team/:userId', requireAction('team.manage'), wrap(async (req, res) => {
  const t = await targetMember(req);
  const b = req.body || {};
  const changes = {};
  const roleChange = b.role !== undefined || Array.isArray(b.actions) || b.grant !== undefined || b.revoke !== undefined || b.customRoleName !== undefined;
  if (roleChange) {
    const spec = roleSpec(b, t.role);
    if (spec.role !== t.role) noSelf(req, t, 'change the role of');
    await assertKeepsAnAdmin(req, t, { newRole: spec.role });
    await runAsPlatform(() => pool.query(
      `UPDATE coexistence.business_members SET role = $3, permissions = $4, custom_role_name = $5, updated_at = NOW()
        WHERE business_id = $1 AND user_id = $2`, [req.business.id, t.id, spec.role, JSON.stringify(spec.overrides), spec.customName]));
    Object.assign(changes, { role: { from: t.role, to: spec.role }, grant: spec.overrides.grant, revoke: spec.overrides.revoke });
  }
  if (b.title !== undefined) {
    await runAsPlatform(() => pool.query(`UPDATE coexistence.business_members SET title = $3, updated_at = NOW() WHERE business_id = $1 AND user_id = $2`,
      [req.business.id, t.id, String(b.title || '').trim().slice(0, 80) || null]));
    changes.title = true;
  }
  if (b.name !== undefined || b.email !== undefined) {
    if (t.other_businesses > 0 && !isSuper(req)) throw bad(403, 'This person also works for another business, so only the Super Admin can change their name or email.');
    const sets = []; const vals = [t.id];
    if (b.name !== undefined) { const n = String(b.name).trim(); if (!n) throw bad(400, 'Name is required'); vals.push(n); sets.push(`display_name = $${vals.length}`); }
    if (b.email !== undefined) { const e = String(b.email).trim().toLowerCase(); if (!emailOk(e)) throw bad(400, 'Enter a valid email'); vals.push(e); sets.push(`email = $${vals.length}`, `username = $${vals.length}`); }
    await runAsPlatform(() => pool.query(`UPDATE coexistence.forgecrm_users SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals));
    changes.account = Object.keys(b).filter(k => k === 'name' || k === 'email');
  }
  await audit(req, 'team.member_updated', { userId: t.id, ...changes });
  const [member] = await loadMembers(req.business.id, t.id);
  res.json({ member });
}));

router.post('/business-team/:userId/status', requireAction('team.manage'), wrap(async (req, res) => {
  const t = await targetMember(req);
  const active = !!(req.body && req.body.active);
  if (active && !t.is_active) await assertSeatAvailable(req.business.id);
  if (!active) { noSelf(req, t, 'deactivate'); await assertKeepsAnAdmin(req, t, { newActive: false }); }
  await runAsPlatform(() => pool.query(
    `UPDATE coexistence.business_members SET is_active = $3, updated_at = NOW() WHERE business_id = $1 AND user_id = $2`, [req.business.id, t.id, active]));
  await audit(req, active ? 'team.member_activated' : 'team.member_deactivated', { userId: t.id });
  const [member] = await loadMembers(req.business.id, t.id);
  res.json({ member });
}));

router.post('/business-team/:userId/reset-password', requireAction('team.manage'), wrap(async (req, res) => {
  const t = await targetMember(req);
  noSelf(req, t, 'reset the password of');
  if (t.other_businesses > 0 && !isSuper(req)) throw bad(403, 'This person also works for another business, so only the Super Admin can reset their password.');
  const temp = tempPassword();
  await runAsPlatform(async () => pool.query(
    `UPDATE coexistence.forgecrm_users
        SET password = $2, must_change_password = TRUE, password_changed_at = NOW(), token_version = token_version + 1, updated_at = NOW()
      WHERE id = $1`, [t.id, await bcrypt.hash(temp, 10)]));
  await audit(req, 'team.password_reset', { userId: t.id }); // the password itself is never logged
  res.json({ temporaryPassword: temp, note: 'Share it privately. They must choose a new password at first login; their other sessions were signed out.' });
}));

router.delete('/business-team/:userId', requireAction('team.manage'), wrap(async (req, res) => {
  const t = await targetMember(req);
  noSelf(req, t, 'remove');
  await assertKeepsAnAdmin(req, t, { removing: true });
  await runAsPlatform(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`DELETE FROM coexistence.business_members WHERE business_id = $1 AND user_id = $2`, [req.business.id, t.id]);
      // Their work in this business becomes unassigned (the records stay).
      await client.query(`UPDATE coexistence.contacts SET assigned_user_id = NULL WHERE business_id = $1 AND assigned_user_id = $2`, [req.business.id, t.id]);
      await client.query(`UPDATE coexistence.deals SET assigned_user_id = NULL WHERE business_id = $1 AND assigned_user_id = $2`, [req.business.id, t.id]);
      await client.query(`UPDATE coexistence.forgecrm_users SET token_version = token_version + 1 WHERE id = $1`, [t.id]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  });
  await audit(req, 'team.member_removed', { userId: t.id, role: t.role });
  res.json({ ok: true });
}));

router.get('/business-team/:userId/activity', requireAction(['team.view', 'team.manage', 'audit.view']), wrap(async (req, res) => {
  const userId = parseInt(req.params.userId, 10);
  const { rows } = await pool.query(
    `SELECT id, action, details, actor_role, ip, method, path, status_code, created_at
       FROM coexistence.business_audit_log WHERE business_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 200`, [req.business.id, userId]);
  res.json({ activity: rows });
}));

// ── Invitations ───────────────────────────────────────────────────────────
router.get('/business-team/invites', requireAction('team.manage'), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, email, name, role, custom_role_name, title, expires_at, accepted_at, revoked_at, created_at
       FROM coexistence.business_invites WHERE business_id = $1 ORDER BY created_at DESC LIMIT 100`, [req.business.id]);
  res.json({ invites: rows.map(r => ({ ...r, state: r.revoked_at ? 'revoked' : r.accepted_at ? 'accepted' : new Date(r.expires_at) < new Date() ? 'expired' : 'pending' })) });
}));

router.post('/business-team/invites', requireAction('team.manage'), wrap(async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  if (!emailOk(email)) throw bad(400, 'Enter a valid email');
  const spec = roleSpec(b, P.DEFAULT_BUSINESS_ROLE);
  const { rows: ex } = await runAsPlatform(() => pool.query(
    `SELECT u.role, (SELECT 1 FROM coexistence.business_members m WHERE m.user_id = u.id AND m.business_id = $2) AS member
       FROM coexistence.forgecrm_users u WHERE lower(u.email) = $1`, [email, req.business.id]));
  if (ex[0] && ex[0].role === 'admin') throw bad(409, 'That email belongs to a platform admin');
  if (ex[0] && ex[0].member) throw bad(409, 'This person is already in this business');
  await assertSeatAvailable(req.business.id);
  const token = crypto.randomBytes(24).toString('base64url');
  const { rows } = await pool.query(
    `INSERT INTO coexistence.business_invites (business_id, email, name, role, permissions, custom_role_name, title, token_hash, invited_by, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, NOW() + ($10::int * INTERVAL '1 day')) RETURNING id, expires_at`,
    [req.business.id, email, String(b.name || '').trim() || null, spec.role, JSON.stringify(spec.overrides), spec.customName,
     String(b.title || '').trim() || null, sha(token), req.user.id, INVITE_DAYS]);
  await audit(req, 'team.invite_created', { inviteId: rows[0].id, email, role: spec.role });
  const origin = (process.env.APP_URL || req.headers.origin || '').replace(/\/$/, '');
  res.status(201).json({ id: rows[0].id, expiresAt: rows[0].expires_at, link: `${origin}/#/invite/${token}`, token });
}));

router.delete('/business-team/invites/:id', requireAction('team.manage'), wrap(async (req, res) => {
  const { rowCount } = await pool.query(
    `UPDATE coexistence.business_invites SET revoked_at = NOW() WHERE id = $1 AND business_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL`,
    [parseInt(req.params.id, 10), req.business.id]);
  if (!rowCount) throw bad(404, 'Invite not found or already used');
  await audit(req, 'team.invite_revoked', { inviteId: Number(req.params.id) });
  res.json({ ok: true });
}));

// ── Audit log of this business ───────────────────────────────────────────
router.get('/business-audit-log', requireAction('audit.view'), wrap(async (req, res) => {
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const params = [req.business.id];
  const where = ['a.business_id = $1'];
  if (req.query.userId) { params.push(parseInt(req.query.userId, 10)); where.push(`a.user_id = $${params.length}`); }
  if (req.query.q) { params.push(`%${req.query.q}%`); where.push(`a.action ILIKE $${params.length}`); }
  if (req.query.before) { params.push(req.query.before); where.push(`a.created_at < $${params.length}`); }
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT a.id, a.action, a.details, a.actor_role, a.ip, a.method, a.path, a.status_code, a.created_at,
            a.user_id, COALESCE(u.display_name, u.email) AS user_name, u.email AS user_email
       FROM coexistence.business_audit_log a LEFT JOIN coexistence.forgecrm_users u ON u.id = a.user_id
      WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit}`, params));
  res.json({ entries: rows });
}));

// ── Public: accept an invitation ─────────────────────────────────────────
async function findInvite(token) {
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT i.*, b.name AS business_name, b.deleted_at, b.status AS business_status
       FROM coexistence.business_invites i JOIN coexistence.businesses b ON b.id = i.business_id
      WHERE i.token_hash = $1`, [sha(token)]));
  const i = rows[0];
  if (!i || i.revoked_at || i.deleted_at || i.business_status === 'archived') throw bad(404, 'This invitation link is not valid');
  if (i.accepted_at) throw bad(410, 'This invitation was already used. Sign in instead.');
  if (new Date(i.expires_at) < new Date()) throw bad(410, 'This invitation has expired. Ask the business admin for a new one.');
  return i;
}

publicRouter.get('/invites/:token', wrap(async (req, res) => {
  const i = await findInvite(req.params.token);
  const { rows } = await runAsPlatform(() => pool.query(`SELECT 1 FROM coexistence.forgecrm_users WHERE lower(email) = $1`, [i.email]));
  res.json({ businessName: i.business_name, email: i.email, name: i.name, role: P.normalizeBusinessRole(i.role),
    roleLabel: i.role === 'custom' ? (i.custom_role_name || 'Custom role') : P.BUSINESS_ROLE_PRESETS[P.normalizeBusinessRole(i.role)].label,
    existingAccount: rows.length > 0, expiresAt: i.expires_at });
}));

publicRouter.post('/invites/:token/accept', wrap(async (req, res) => {
  const i = await findInvite(req.params.token);
  const b = req.body || {};
  // The invite already holds a seat; only refuse if the limit was lowered since it was sent.
  await assertSeatAvailable(i.business_id, { excludeInvite: true });
  const userId = await runAsPlatform(async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Lock the invite so it can only be used once even if clicked twice.
      const { rows: lock } = await client.query(`SELECT accepted_at FROM coexistence.business_invites WHERE id = $1 FOR UPDATE`, [i.id]);
      if (lock[0].accepted_at) throw bad(410, 'This invitation was already used. Sign in instead.');
      const { rows: ex } = await client.query(`SELECT id, role, password FROM coexistence.forgecrm_users WHERE lower(email) = $1`, [i.email]);
      let uid;
      if (ex[0]) {
        if (ex[0].role === 'admin') throw bad(409, 'That email belongs to a platform admin');
        // Existing account: prove it is theirs with their current password.
        if (!b.password || !(await bcrypt.compare(String(b.password), ex[0].password))) throw bad(401, 'Enter the password of your existing account to join this business');
        uid = Number(ex[0].id);
      } else {
        const name = String(b.name || i.name || '').trim();
        if (!name) throw bad(400, 'Name is required');
        const pb = passwordProblem(b.password, { email: i.email });
        if (pb) throw bad(400, pb);
        const { rows } = await client.query(
          `INSERT INTO coexistence.forgecrm_users (username, email, password, display_name, role, created_by, must_change_password, password_changed_at)
           VALUES ($1,$1,$2,$3,$4,$5,FALSE,NOW()) RETURNING id`, [i.email, await bcrypt.hash(String(b.password), 10), name, MEMBER_ACCOUNT_ROLE, i.invited_by]);
        uid = Number(rows[0].id);
      }
      await client.query(
        `INSERT INTO coexistence.business_members (business_id, user_id, role, permissions, title, custom_role_name, added_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (business_id, user_id) DO NOTHING`,
        [i.business_id, uid, i.role, JSON.stringify(i.permissions || {}), i.title, i.custom_role_name, i.invited_by]);
      await client.query(`UPDATE coexistence.business_invites SET accepted_at = NOW(), accepted_user_id = $2 WHERE id = $1`, [i.id, uid]);
      await client.query(
        `INSERT INTO coexistence.business_audit_log (business_id, user_id, action, details, actor_role, ip)
         VALUES ($1,$2,'team.invite_accepted',$3,$4,$5)`,
        [i.business_id, uid, JSON.stringify({ inviteId: Number(i.id), email: i.email, role: i.role }), i.role,
         (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || null]);
      await client.query('COMMIT');
      return uid;
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  });
  res.json({ ok: true, userId, businessId: Number(i.business_id), businessName: i.business_name, email: i.email });
}));

module.exports = { router, publicRouter, tempPassword };
