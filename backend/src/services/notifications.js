// In-app notifications + e-mail copies.
//   notify({ businessId, userIds, roles, superAdmins, kind, severity, title, body, link, dedupeKey, email })
// Recipients: explicit userIds + active members of the business whose role is in `roles`
// ('*' = every active member) + platform admins when superAdmins is true.
// A dedupeKey makes the same alert reach each person once. E-mail goes only to people who have
// e-mail notifications on and a valid address; the result (sent / error / not configured) is
// stored on the notification so nobody is told an e-mail went out when it did not.
const pool = require('../db');
const { runAsPlatform } = require('../tenant');
const { sendMail, EMAIL_RE } = require('../util/mailer');
const { logError } = require('./errorLog');

const appUrl = () => String(process.env.APP_URL || '').replace(/\/+$/, '');

async function recipients(businessId, { userIds = [], roles = [], superAdmins = false }) {
  const ids = new Set(userIds.map(Number).filter(Boolean));
  if (businessId && roles.length) {
    const { rows } = await pool.query(
      `SELECT m.user_id FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
        WHERE m.business_id = $1 AND m.is_active IS NOT FALSE AND u.is_active IS NOT FALSE AND ($2::text[] @> ARRAY['*'] OR m.role = ANY($2::text[]))`,
      [businessId, roles]);
    rows.forEach(r => ids.add(Number(r.user_id)));
  }
  if (superAdmins) {
    const { rows } = await pool.query(`SELECT id FROM coexistence.forgecrm_users WHERE role = 'admin' AND is_active IS NOT FALSE`);
    rows.forEach(r => ids.add(Number(r.id)));
  }
  if (!ids.size) return [];
  const { rows } = await pool.query(
    `SELECT id, email, display_name, email_notifications FROM coexistence.forgecrm_users WHERE id = ANY($1::bigint[]) AND is_active IS NOT FALSE`, [[...ids]]);
  return rows;
}

async function emailOne(n, user, businessName) {
  const link = n.link && appUrl() ? `${appUrl()}/#/${n.link}` : '';
  const text = `${n.title}\n\n${n.body || ''}${businessName ? `\n\nBusiness: ${businessName}` : ''}${link ? `\n\nOpen: ${link}` : ''}\n\n— Rarevo (turn these e-mails off in your profile)`;
  const r = await sendMail({ to: user.email, subject: `${n.severity === 'critical' ? '[Action needed] ' : ''}${n.title}`, text });
  await pool.query(`UPDATE coexistence.notifications SET emailed_at = $2, email_error = $3 WHERE id = $1`,
    [n.id, r.ok ? new Date() : null, r.ok ? null : r.error]);
  if (!r.ok && !r.skipped) logError({ businessId: n.business_id, source: 'email', message: `Notification e-mail failed: ${r.error}`, details: { notificationId: n.id } });
  return r;
}

async function notify({ businessId = null, userIds, roles, superAdmins, kind, severity = 'info', title, body = null, link = null, dedupeKey = null, email = true }) {
  try {
    return await runAsPlatform(async () => {
      const people = await recipients(businessId, { userIds: userIds || [], roles: roles || [], superAdmins: !!superAdmins });
      if (!people.length) return { created: 0, emailed: 0 };
      const { rows: biz } = businessId ? await pool.query(`SELECT name FROM coexistence.businesses WHERE id = $1`, [businessId]) : { rows: [] };
      let created = 0; const mails = [];
      for (const u of people) {
        const { rows } = await pool.query(
          `INSERT INTO coexistence.notifications (business_id, user_id, kind, severity, title, body, link, dedupe_key)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING *`,
          [businessId, u.id, kind, severity, String(title).slice(0, 200), body ? String(body).slice(0, 2000) : null, link, dedupeKey]);
        if (!rows[0]) continue;
        created++;
        if (email && u.email_notifications !== false && EMAIL_RE.test(String(u.email || ''))) mails.push(emailOne(rows[0], u, biz[0] && biz[0].name));
      }
      const res = await Promise.all(mails);
      return { created, emailed: res.filter(r => r.ok).length, emailSkipped: res.filter(r => r.skipped).length };
    });
  } catch (e) {
    console.error('[notify] failed:', e.message);
    return { created: 0, emailed: 0, error: e.message };
  }
}

const ADMIN_ROLES = ['business_admin', 'business_manager', 'manager'];
module.exports = { notify, ADMIN_ROLES };
