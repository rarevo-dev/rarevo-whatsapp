// Message-limit and storage warnings. Run inside a business context (scheduler, every minute).
//   Messages: daily and monthly limits, levels from businesses.usage_warn_pcts (default 70/85/95/100),
//             each level alerted once per day / month (usage_alerts).
//   Storage:  80 / 90 / 100 % (the business's storage_warn_pcts), each level once per month.
// Alerts go to the business's admins/managers and to platform admins, in-app and by e-mail.
const pool = require('../db');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { safeTz } = require('../util/timezone');
const { notify, ADMIN_ROLES } = require('./notifications');
const storage = require('./storage');

/** Current message usage + 30-day daily series (used by the Usage card and the checker). */
async function messageUsage(businessId = getBusinessId(), days = 30) {
  const { rows: [b] } = await runAsPlatform(() => pool.query(
    `SELECT id, name, daily_message_limit AS dlim, monthly_message_limit AS mlim, timezone, usage_warn_pcts FROM coexistence.businesses WHERE id = $1`, [businessId]));
  if (!b) return null;
  const tz = safeTz(b.timezone);
  const { rows: [u] } = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE timestamp >= (date_trunc('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1))::int AS d,
            COUNT(*)::int AS m,
            to_char(NOW() AT TIME ZONE $1, 'YYYY-MM-DD') AS today, to_char(NOW() AT TIME ZONE $1, 'YYYY-MM') AS month
       FROM coexistence.chat_history
      WHERE direction = 'outgoing' AND status <> 'failed' AND business_id = $2
        AND timestamp >= (date_trunc('month', NOW() AT TIME ZONE $1) AT TIME ZONE $1)`, [tz, businessId]);
  const { rows: series } = await pool.query(
    `SELECT to_char(g, 'YYYY-MM-DD') AS day, COALESCE(x.n, 0)::int AS sent
       FROM generate_series((NOW() AT TIME ZONE $1)::date - ($3::int - 1), (NOW() AT TIME ZONE $1)::date, '1 day') g
       LEFT JOIN (SELECT (timestamp AT TIME ZONE $1)::date AS d, COUNT(*) AS n FROM coexistence.chat_history
                   WHERE direction = 'outgoing' AND status <> 'failed' AND business_id = $2
                     AND timestamp >= ((NOW() AT TIME ZONE $1)::date - ($3::int - 1))::timestamp AT TIME ZONE $1 GROUP BY 1) x ON x.d = g::date
      ORDER BY g`, [tz, businessId, days]);
  const pct = (used, lim) => (lim ? Math.round((used / lim) * 1000) / 10 : null);
  return {
    businessId: Number(b.id), businessName: b.name, timezone: tz, warnPcts: b.usage_warn_pcts || [70, 85, 95, 100],
    daily: { limit: b.dlim || null, used: u.d, pct: pct(u.d, b.dlim), periodKey: `daily:${u.today}` },
    monthly: { limit: b.mlim || null, used: u.m, pct: pct(u.m, b.mlim), periodKey: `monthly:${u.month}` },
    series,
  };
}

async function checkMessageUsage(businessId) {
  const u = await messageUsage(businessId);
  if (!u) return [];
  const sent = [];
  for (const which of ['daily', 'monthly']) {
    const p = u[which];
    if (!p.limit) continue;
    const reached = [...u.warnPcts].map(Number).sort((a, b) => a - b).filter(l => p.pct >= l);
    if (!reached.length) continue;
    const level = reached[reached.length - 1];           // only the highest new level is announced
    const { rowCount } = await runAsPlatform(() => pool.query(
      `INSERT INTO coexistence.usage_alerts (business_id, period_key, level) SELECT $1, $2, l FROM unnest($3::int[]) l ON CONFLICT DO NOTHING`,
      [businessId, p.periodKey, reached]));
    if (!rowCount) continue;                              // already announced
    const full = level >= 100;
    const title = full ? `${which === 'daily' ? 'Daily' : 'Monthly'} message limit reached — sending is paused`
      : `${level}% of the ${which} message limit used`;
    const body = `${u.businessName}: ${p.used.toLocaleString()} of ${p.limit.toLocaleString()} messages ${which === 'daily' ? 'today' : 'this month'}.` +
      (full ? ` New messages are blocked until ${which === 'daily' ? 'tomorrow' : 'next month'} or until a Super Admin raises the limit.` : '');
    await notify({ businessId, roles: ADMIN_ROLES, superAdmins: true, kind: 'usage', severity: full ? 'critical' : level >= 95 ? 'warning' : 'info',
      title, body, link: 'business-storage', dedupeKey: `usage:${p.periodKey}:${level}` });
    sent.push(`${which}:${level}`);
  }
  return sent;
}

async function checkStorage(businessId) {
  const s = await storage.getUsage(businessId);
  if (!s || s.level === 'ok') return null;
  const month = new Date().toISOString().slice(0, 7);
  const full = s.level === 'full';
  await notify({ businessId, roles: ADMIN_ROLES, superAdmins: true, kind: 'storage', severity: full ? 'critical' : s.level === 'critical' ? 'warning' : 'info',
    title: full ? 'Storage full — new uploads are blocked' : `Storage ${s.pct}% used`,
    body: `${storage.fmt ? storage.fmt(s.usedBytes) : s.usedBytes} of ${storage.fmt ? storage.fmt(s.limitBytes) : s.limitBytes} used.${full ? ' Delete files or ask the Super Admin for more space.' : ''}`,
    link: 'business-storage', dedupeKey: `storage:${month}:${s.level}` });
  return s.level;
}

async function checkAll(businessId = getBusinessId()) {
  const usage = await checkMessageUsage(businessId).catch(e => { console.error('[scheduler] usage check:', e.message); return []; });
  const st = await checkStorage(businessId).catch(e => { console.error('[scheduler] storage check:', e.message); return null; });
  return { usage, storage: st };
}

module.exports = { messageUsage, checkMessageUsage, checkStorage, checkAll };
