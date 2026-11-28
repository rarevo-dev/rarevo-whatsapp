// Phase 2 end-to-end: Business Admin + business team, through the REAL tenantMiddleware
// (business context, membership checks, deactivation, automatic write audit) on Postgres.
const path = require('path');
const { EventEmitter } = require('events');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key';
process.env.NODE_ENV = 'test';
const Module = require('module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return origResolve.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return path.join(__dirname, 'stub.js'); throw e; } };
const R = (p) => require(path.join(B, 'src', p));

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

(async () => {
  const pool = R('db.js');
  const { runMigrations } = R('db/migrate.js');
  const { tenantMiddleware, runAsPlatform } = R('tenant.js');
  const bcrypt = require('bcryptjs');
  const team = R('routes/businessTeam.js');
  const tenant = tenantMiddleware();
  await runMigrations(pool);
  const { rows: [mg] } = await pool.query(`SELECT COUNT(*)::int n FROM coexistence.schema_migrations`);
  check('Migrations incl. 068 business team apply', mg.n >= 69, `${mg.n} applied`);

  const pw = await bcrypt.hash('x');
  await pool.query(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES
    (1,'super','super@rarevo.in',$1,'admin','Super Admin'), (10,'ravi','ravi@shared.in',$1,'bda_sales','Ravi (A+B)')
    ON CONFLICT (id) DO NOTHING`, [pw]);
  await pool.query(`SELECT setval('coexistence.forgecrm_users_id_seq', 100)`);
  await pool.query(`INSERT INTO coexistence.businesses (id, name, slug, status) VALUES (1,'Shop A','shop-a','active'),(2,'Shop B','shop-b','active')
    ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, status=EXCLUDED.status`);
  await pool.query(`SELECT setval('coexistence.businesses_id_seq', 10)`);
  await pool.query(`INSERT INTO coexistence.business_members (business_id, user_id, role) VALUES (1,10,'support_agent'),(2,10,'support_agent')`);

  const users = { super: { id: 1, role: 'admin' } };
  const asUser = (id) => ({ id, role: 'bda_sales' });

  // One request through tenantMiddleware → route, with a response that emits 'finish' like Express.
  async function api(user, bizId, method, routePath, extra = {}) {
    const req = { user, method: method.toUpperCase(), headers: { 'x-business-id': String(bizId), 'x-forwarded-for': '203.0.113.9' },
      originalUrl: '/api' + (extra.url || routePath), query: {}, params: {}, body: {}, ...extra };
    const res = new EventEmitter();
    let done; res.__finished = new Promise(r => { done = r; });
    Object.assign(res, { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; done(); setImmediate(() => this.emit('finish')); return this; }, set() { return this; }, setHeader() {} });
    await new Promise((resolve) => {
      res.__finished.then(resolve);
      tenant(req, res, () => team.router.call(method, routePath, req, res).then(resolve, resolve));
    });
    await new Promise(r => setTimeout(r, 60)); // let the audit 'finish' handler write
    return res;
  }
  const memberOf = async (bizId, userId) => (await pool.query(`SELECT * FROM coexistence.business_members WHERE business_id=$1 AND user_id=$2`, [bizId, userId])).rows[0];

  // 1. Super Admin switches into Shop A (no separate login) and creates its Business Admin
  let r = await api(users.super, 1, 'post', '/business-team', { body: { name: 'Asha', email: 'asha@shop-a.in', role: 'business_admin', title: 'Owner' } });
  const ashaId = r.body.member && r.body.member.id;
  check('Super Admin creates Shop A Business Admin from inside the business (temp password returned once)', r.statusCode === 201 && r.body.member.role === 'business_admin' && /^.{14}$/.test(r.body.temporaryPassword || ''), r.body.error || '');
  const temp = r.body.temporaryPassword;
  const { rows: [au] } = await pool.query(`SELECT password, must_change_password FROM coexistence.forgecrm_users WHERE id=$1`, [ashaId]);
  check('Password stored hashed, must change at first login', au.password !== temp && await bcrypt.compare(temp, au.password) && au.must_change_password);
  const { rows: [sa] } = await pool.query(`SELECT actor_role, ip, action, details FROM coexistence.business_audit_log WHERE business_id=1 AND action='team.member_created'`);
  check('Audit: Super Admin action inside the business recorded as super_admin with IP', sa && sa.actor_role === 'super_admin' && sa.ip === '203.0.113.9' && !JSON.stringify(sa.details).includes(temp));

  const asha = asUser(ashaId);
  // 2. Business Admin builds the team
  r = await api(asha, 1, 'post', '/business-team', { body: { name: 'Sam', email: 'sam@shop-a.in', role: 'sales_agent', password: 'Sunflower#2026' } });
  const samId = r.body.member && r.body.member.id;
  check('Business Admin adds a Sales Agent (own password)', r.statusCode === 201 && r.body.member.role === 'sales_agent' && !r.body.temporaryPassword, r.body.error || '');
  r = await api(asha, 1, 'post', '/business-team', { body: { name: 'Kiran', email: 'kiran@shop-a.in', role: 'custom', customRoleName: 'Accounts', actions: ['reports.view', 'reports.export', 'customers.view'] } });
  const kiranId = r.body.member && r.body.member.id;
  check('Custom role "Accounts" with exactly the ticked permissions', r.statusCode === 201 && r.body.member.roleLabel === 'Accounts' && r.body.member.actions.sort().join() === 'customers.view,reports.export,reports.view', JSON.stringify(r.body.member && r.body.member.actions));
  r = await api(asha, 1, 'post', '/business-team', { body: { name: 'Mona', email: 'mona@shop-a.in', role: 'business_manager' } });
  const monaId = r.body.member.id;
  r = await api(asha, 1, 'post', '/business-team', { body: { name: 'X', email: 'super@rarevo.in' } });
  check('Cannot add a platform admin account', r.statusCode === 409);
  r = await api(asha, 1, 'post', '/business-team', { body: { name: 'Sam2', email: 'sam@shop-a.in' } });
  check('Cannot add the same person twice', r.statusCode === 409);
  r = await api(asha, 1, 'post', '/business-team', { body: { name: 'Bad', email: 'bad@x.in', role: 'god_mode' } });
  check('Unknown role rejected', r.statusCode === 400);

  // 3. Workload + list
  await pool.query(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, profile_name, assigned_user_id) VALUES (1,'919','91981','C1',$1),(1,'919','91982','C2',$1)`, [samId]);
  r = await api(asha, 1, 'get', '/business-team');
  const sam = r.body.members.find(m => m.id === samId);
  check('Team list: role, active, workload (assigned customers)', r.statusCode === 200 && r.body.members.length === 5 && sam.workload.assignedContacts === 2 && sam.active, `${r.body.members.length} members`);
  check('Team list shows only Shop A members', r.body.members.every(m => [ashaId, samId, kiranId, monaId, 10].includes(m.id)));

  // 4. Edit role/title, deactivate, reactivate
  r = await api(asha, 1, 'put', '/business-team/:userId', { params: { userId: String(samId) }, body: { role: 'support_agent', title: 'Night shift' } });
  check('Change role + title', r.statusCode === 200 && r.body.member.role === 'support_agent' && r.body.member.title === 'Night shift');
  r = await api(asha, 1, 'post', '/business-team/:userId/status', { params: { userId: String(samId) }, body: { active: false } });
  check('Deactivate member', r.statusCode === 200 && r.body.member.active === false);
  r = await api(asUser(samId), 1, 'get', '/business-team');
  check('Deactivated member is blocked from the business (403 MEMBER_DEACTIVATED)', r.statusCode === 403 && r.body.code === 'MEMBER_DEACTIVATED');
  await api(asha, 1, 'post', '/business-team/:userId/status', { params: { userId: String(samId) }, body: { active: true } });
  r = await api(asUser(samId), 1, 'get', '/business-team');
  check('Reactivated; Support Agent still cannot open team management (403)', r.statusCode === 403 && r.body.code === 'PERMISSION_DENIED');

  // 5. Password reset
  const { rows: [tv0] } = await pool.query(`SELECT token_version FROM coexistence.forgecrm_users WHERE id=$1`, [samId]);
  r = await api(asha, 1, 'post', '/business-team/:userId/reset-password', { params: { userId: String(samId) } });
  const { rows: [after] } = await pool.query(`SELECT password, token_version, must_change_password FROM coexistence.forgecrm_users WHERE id=$1`, [samId]);
  check('Reset password: new temp works, old fails, sessions signed out, must change', r.statusCode === 200 && await bcrypt.compare(r.body.temporaryPassword, after.password) && !(await bcrypt.compare('Sunflower#2026', after.password)) && after.token_version === tv0.token_version + 1 && after.must_change_password);
  const { rows: rlog } = await pool.query(`SELECT details FROM coexistence.business_audit_log WHERE action='team.password_reset'`);
  check('Reset is audited without the password', rlog.length === 1 && !JSON.stringify(rlog[0].details).includes(r.body.temporaryPassword));

  // 6. Safety rules
  r = await api(asha, 1, 'post', '/business-team/:userId/status', { params: { userId: String(ashaId) }, body: { active: false } });
  check('Business Admin cannot deactivate themselves', r.statusCode === 403);
  r = await api(asha, 1, 'put', '/business-team/:userId', { params: { userId: String(ashaId) }, body: { role: 'analyst' } });
  check('Business Admin cannot demote themselves', r.statusCode === 403);
  r = await api(users.super, 1, 'post', '/business-team/:userId/status', { params: { userId: String(ashaId) }, body: { active: false } });
  check('Super Admin may still deactivate the only Business Admin (override)', r.statusCode === 200);
  await api(users.super, 1, 'post', '/business-team/:userId/status', { params: { userId: String(ashaId) }, body: { active: true } });
  r = await api(asUser(monaId), 1, 'post', '/business-team', { body: { name: 'Z', email: 'z@shop-a.in' } });
  const r2 = await api(asUser(monaId), 1, 'get', '/business-team');
  check('Business Manager can view the team but not change it', r.statusCode === 403 && r2.statusCode === 200);
  r = await api(asha, 1, 'put', '/business-team/:userId', { params: { userId: '10' }, body: { email: 'hacked@x.in' } });
  const r3 = await api(asha, 1, 'post', '/business-team/:userId/reset-password', { params: { userId: '10' } });
  check('Person shared with another business: Business Admin cannot change their email or reset password', r.statusCode === 403 && r3.statusCode === 403);
  r = await api(asha, 1, 'put', '/business-team/:userId', { params: { userId: '10' }, body: { role: 'analyst' } });
  check('…but can change their role in Shop A only', r.statusCode === 200 && (await memberOf(2, 10)).role === 'support_agent');
  r = await api(asha, 1, 'put', '/business-team/:userId', { params: { userId: '1' }, body: { role: 'analyst' } });
  check('Cannot touch the platform admin', r.statusCode === 404 || r.statusCode === 403);

  // 7. Cross-business isolation
  r = await api(asha, 2, 'get', '/business-team');
  check('Shop A admin cannot open Shop B (403 BUSINESS_FORBIDDEN)', r.statusCode === 403 && r.body.code === 'BUSINESS_FORBIDDEN');
  const { rows: [bAdmin] } = await pool.query(`INSERT INTO coexistence.forgecrm_users (username, email, password, role, display_name) VALUES ('bob@b.in','bob@b.in',$1,'bda_sales','Bob') RETURNING id`, [pw]);
  await pool.query(`INSERT INTO coexistence.business_members (business_id, user_id, role) VALUES (2,$1,'business_admin')`, [bAdmin.id]);
  r = await api(asha, 1, 'post', '/business-team/:userId/status', { params: { userId: String(bAdmin.id) }, body: { active: false } });
  check('Shop A admin cannot act on a Shop B-only person via Shop A (404)', r.statusCode === 404 && (await memberOf(2, bAdmin.id)).is_active);

  // 8. Invitations
  r = await api(asha, 1, 'post', '/business-team/invites', { body: { email: 'neha@shop-a.in', name: 'Neha', role: 'campaign_manager' }, headers: { 'x-business-id': '1', origin: 'https://app.rarevo.in' } });
  const tok = r.body.token;
  check('Create invite link (one-time, expires in 7 days)', r.statusCode === 201 && r.body.link === `https://app.rarevo.in/#/invite/${tok}`);
  const { rows: [inv] } = await pool.query(`SELECT token_hash FROM coexistence.business_invites WHERE email='neha@shop-a.in'`);
  check('Only a hash of the token is stored', inv.token_hash !== tok && inv.token_hash.length === 64);
  r = await team.publicRouter.call('get', '/invites/:token', { params: { token: tok } });
  check('Invite page shows business, email, role', r.body.businessName === 'Shop A' && r.body.roleLabel === 'Campaign Manager' && !r.body.existingAccount);
  r = await team.publicRouter.call('post', '/invites/:token/accept', { params: { token: tok }, body: { name: 'Neha', password: 'short' } });
  check('Weak password refused on accept', r.statusCode === 400);
  r = await team.publicRouter.call('post', '/invites/:token/accept', { params: { token: tok }, body: { name: 'Neha', password: 'Marigold!2026' } });
  const nehaId = r.body.userId;
  check('Accept invite → account + Campaign Manager membership in Shop A', r.statusCode === 200 && (await memberOf(1, nehaId)).role === 'campaign_manager');
  r = await team.publicRouter.call('post', '/invites/:token/accept', { params: { token: tok }, body: { name: 'Neha', password: 'Marigold!2026' } });
  check('Same link cannot be used twice (410)', r.statusCode === 410);
  r = await api(asha, 1, 'post', '/business-team/invites', { body: { email: 'bob@b.in', role: 'analyst' } });
  const tok2 = r.body.token;
  r = await team.publicRouter.call('post', '/invites/:token/accept', { params: { token: tok2 }, body: { password: 'wrong-pass-1' } });
  const r4 = await team.publicRouter.call('post', '/invites/:token/accept', { params: { token: tok2 }, body: { password: 'x' } });
  check('Existing account must prove its password to join', r.statusCode === 401 && r4.statusCode === 200 && (await memberOf(1, bAdmin.id)).role === 'analyst');
  r = await api(asha, 1, 'post', '/business-team/invites', { body: { email: 'gone@shop-a.in', role: 'analyst' } });
  const tok3 = r.body.token;
  await api(asha, 1, 'delete', '/business-team/invites/:id', { params: { id: String(r.body.id) } });
  r = await team.publicRouter.call('get', '/invites/:token', { params: { token: tok3 } });
  check('Revoked invite no longer works', r.statusCode === 404);
  r = await team.publicRouter.call('get', '/invites/:token', { params: { token: 'guess' } });
  check('Random token rejected', r.statusCode === 404);

  // 9. Remove member
  r = await api(asha, 1, 'delete', '/business-team/:userId', { params: { userId: String(samId) } });
  const { rows: [un] } = await pool.query(`SELECT COUNT(*)::int n FROM coexistence.contacts WHERE assigned_user_id=$1`, [samId]);
  const r5 = await api(asUser(samId), 1, 'get', '/business-team');
  check('Remove member → their customers unassigned, access gone', r.statusCode === 200 && un.n === 0 && r5.statusCode === 403);

  // 10. Audit log
  r = await api(asha, 1, 'get', '/business-audit-log', { query: { limit: '200' } });
  const acts = r.body.entries.map(e => e.action);
  check('Business audit log: every team change with who/role/IP', ['team.member_created', 'team.member_updated', 'team.member_deactivated', 'team.member_activated', 'team.password_reset', 'team.invite_created', 'team.invite_accepted', 'team.invite_revoked', 'team.member_removed'].every(a => acts.includes(a)) && r.body.entries.every(e => e.ip !== undefined), acts.length + ' entries');
  check('Shop A audit log contains no Shop B entries', r.body.entries.every(e => !String(e.path || '').includes('business=2')) && (await pool.query(`SELECT COUNT(*)::int n FROM coexistence.business_audit_log WHERE business_id=2`)).rows[0].n === 0);
  r = await api(asUser(kiranId), 1, 'get', '/business-audit-log');
  check('Member without audit.view cannot read the audit log', r.statusCode === 403);
  r = await api(asha, 1, 'get', '/business-team/:userId/activity', { params: { userId: String(ashaId) } });
  check('Per-member activity trail', r.statusCode === 200 && r.body.activity.length >= 5);

  // generic write audit (any POST/PUT/DELETE in a business) + no secrets stored
  const team2 = team.router; // reuse a write route that does not write its own entry: none → use a fake route
  team2.routes.push({ m: 'post', path: '/demo-write', h: [(req, res) => res.json({ ok: true })] });
  await api(asha, 1, 'post', '/demo-write', { body: { name: 'n', password: 'Secret#1', accessToken: 't' } });
  const { rows: [gw] } = await pool.query(`SELECT action, details, actor_role, method, path, status_code FROM coexistence.business_audit_log WHERE action='POST /api/demo-write'`);
  check('Every business write is audited automatically (role, method, path, status) without password/token fields', gw && gw.actor_role === 'business_admin' && gw.status_code === 200 && JSON.stringify(gw.details.fields) === '["name"]', JSON.stringify(gw));

  // audit rows cannot be changed by the business role
  let blocked = false;
  try { await R('tenant.js').runInBusiness(1, () => pool.query(`UPDATE coexistence.business_audit_log SET action='x' WHERE business_id=1`)); } catch (e) { blocked = /permission denied/.test(e.message); }
  check('Audit log is append-only for the business database role', blocked);

  const failed = results.filter(x => !x).length;
  console.log(`\n${results.length - failed}/${results.length} team checks passed`);
  await pool.end();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e.stack, e.sql || ''); process.exit(2); });
