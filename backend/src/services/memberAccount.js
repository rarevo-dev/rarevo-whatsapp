// Creates the login for a person in a business, or adds an existing person to it.
// Used by the business's Team page and by the Super Admin when creating a business.
// Must run inside BEGIN/COMMIT on a platform-level client.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { passwordProblem } = require('../util/passwordPolicy');

const MEMBER_ACCOUNT_ROLE = 'bda_sales';
const bad = (status, msg) => Object.assign(new Error(msg), { status, expose: true });
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());

function tempPassword(len = 14) {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#%';
  let out = '';
  for (let i = 0; i < len; i++) out += a[crypto.randomInt(a.length)];
  return out;
}

/** Check name, email and (optional) password before anything is written. */
function checkLogin({ name, email, password }) {
  const out = { name: String(name || '').trim(), email: String(email || '').trim().toLowerCase(), password: password ? String(password) : null };
  if (!out.name) throw bad(400, 'Name is required');
  if (!emailOk(out.email)) throw bad(400, 'Enter a valid email');
  const problem = out.password && passwordProblem(out.password, { email: out.email });
  if (problem) throw bad(400, problem);
  return out;
}

/** @returns { userId, created, temp } — temp is the generated password, only when none was given. */
async function addMember(client, businessId, login, { role, overrides, title = null, customName = null, actorId }) {
  const { name, email } = login;
  let { password } = login;
  const { rows: ex } = await client.query(`SELECT id, role FROM coexistence.forgecrm_users WHERE lower(email) = $1 OR lower(username) = $1`, [email]);
  let userId; let created = false; let temp = null;
  if (ex[0]) {
    if (ex[0].role === 'admin') throw bad(409, 'That email belongs to a platform admin');
    userId = Number(ex[0].id);
    const { rows: mem } = await client.query(`SELECT 1 FROM coexistence.business_members WHERE business_id = $1 AND user_id = $2`, [businessId, userId]);
    if (mem.length) throw bad(409, 'This person is already in this business');
  } else {
    if (!password) { temp = tempPassword(); password = temp; }
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await client.query(
      `INSERT INTO coexistence.forgecrm_users (username, email, password, display_name, role, created_by, must_change_password)
       VALUES ($1,$1,$2,$3,$4,$5,TRUE) RETURNING id`, [email, hash, name, MEMBER_ACCOUNT_ROLE, actorId]);
    userId = Number(rows[0].id); created = true;
  }
  await client.query(
    `INSERT INTO coexistence.business_members (business_id, user_id, role, permissions, title, custom_role_name, added_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [businessId, userId, role, JSON.stringify(overrides || { grant: [], revoke: [] }), title, customName, actorId]);
  return { userId, created, temp };
}

module.exports = { MEMBER_ACCOUNT_ROLE, tempPassword, emailOk, checkLogin, addMember };
