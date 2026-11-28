// Reports (brief §13).
//   Business (inside a business context, reports.view):
//     GET /reports?from=YYYY-MM-DD&to=YYYY-MM-DD           all sections as JSON
//     GET /reports/export?from&to&format=xlsx|csv&section=  download (reports.export, audit-logged)
//   Super Admin (platform level):
//     GET /admin/reports?from&to                              platform totals, business-wise usage, activity
//     GET /admin/reports/export?from&to&format=xlsx|csv
// Days are grouped in the business time zone (platform: PLATFORM_TIMEZONE, default Asia/Kolkata).
// Every number comes from stored rows; nothing is estimated.
const express = require('express');
const ExcelJS = require('exceljs');
const pool = require('../db');
const storage = require('../services/storage');
const { adminOnly, requireAction } = require('../middleware/access');
const { runAsPlatform, getBusinessId } = require('../tenant');
const { safeTz } = require('../util/timezone');
const { safeCell } = require('../util/spreadsheet');

const router = express.Router();          // after tenantMiddleware
const platformRouter = express.Router();  // before tenantMiddleware (Super Admin)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
const SENT = `('SENT','sent','delivered','read')`;
const bad = (s, m) => Object.assign(new Error(m), { status: s, expose: true });

// ── date range: [lo, hi) as timestamptz, plus the list of local days ──────
function parseRange(q, tz) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const to = DATE_RE.test(q.to || '') ? q.to : today;
  let from = DATE_RE.test(q.from || '') ? q.from : null;
  if (!from) { const d = new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 29); from = d.toISOString().slice(0, 10); }
  if (from > to) throw bad(400, '"From" must be on or before "To"');
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_DAYS) throw bad(400, `Choose at most ${MAX_DAYS} days`);
  const list = []; for (let i = 0; i < days; i++) { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); list.push(d.toISOString().slice(0, 10)); }
  return { from, to, tz, days: list };
}
// SQL fragment for "ts falls in the range" using $1=tz, $2=from, $3=to
const IN_RANGE = (col) => `${col} >= ($2::date)::timestamp AT TIME ZONE $1 AND ${col} < (($3::date + 1)::timestamp) AT TIME ZONE $1`;
const DAY = (col) => `to_char(${col} AT TIME ZONE $1, 'YYYY-MM-DD')`;
const fill = (days, rows, keys) => {
  const m = new Map(rows.map(r => [r.day, r]));
  return days.map(day => { const r = m.get(day) || {}; const o = { day }; for (const k of keys) o[k] = Number(r[k] || 0); return o; });
};
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

async function businessTz(businessId) {
  const { rows } = await pool.query(`SELECT timezone FROM coexistence.businesses WHERE id = $1`, [businessId]);
  return safeTz(rows[0] && rows[0].timezone);
}

// ── Business report ────────────────────────────────────────────────────────
async function businessReport(r) {
  const P = [r.tz, r.from, r.to];
  const q = (sql, extra = []) => pool.query(sql, [...P, ...extra]).then(x => x.rows);

  const [custDaily, custTot] = await Promise.all([
    q(`SELECT ${DAY('created_at')} AS day, COUNT(*)::int AS new_customers FROM coexistence.contacts WHERE ${IN_RANGE('created_at')} GROUP BY 1`),
    q(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${IN_RANGE('created_at')})::int AS new_in_range,
              COUNT(*) FILTER (WHERE opted_out)::int AS opted_out FROM coexistence.contacts`),
  ]);
  const leadAt = `COALESCE(l.enquiry_at, l.created_at)`;
  const [sources, enqDaily, statuses] = await Promise.all([
    q(`SELECT COALESCE(NULLIF(trim(l.source), ''), 'Unknown') AS source, COUNT(*)::int AS leads,
              COUNT(*) FILTER (WHERE l.status = 'won')::int AS won, COUNT(*) FILTER (WHERE l.status = 'lost')::int AS lost
         FROM coexistence.leads l WHERE ${IN_RANGE(leadAt)} GROUP BY 1 ORDER BY 2 DESC, 1`),
    q(`SELECT ${DAY(leadAt)} AS day, COUNT(*)::int AS enquiries FROM coexistence.leads l WHERE ${IN_RANGE(leadAt)} GROUP BY 1`),
    q(`SELECT l.status, COUNT(*)::int AS n FROM coexistence.leads l WHERE ${IN_RANGE(leadAt)} GROUP BY 1`),
  ]);
  const [msgDaily, msgTot] = await Promise.all([
    q(`SELECT ${DAY('timestamp')} AS day, COUNT(*) FILTER (WHERE direction = 'incoming')::int AS incoming,
              COUNT(*) FILTER (WHERE direction = 'outgoing')::int AS outgoing, COUNT(DISTINCT contact_number)::int AS customers
         FROM coexistence.chat_history WHERE ${IN_RANGE('timestamp')} GROUP BY 1`),
    q(`SELECT COUNT(*) FILTER (WHERE direction = 'incoming')::int AS incoming, COUNT(*) FILTER (WHERE direction = 'outgoing')::int AS outgoing,
              COUNT(*) FILTER (WHERE direction = 'outgoing' AND failed_at IS NOT NULL)::int AS failed,
              COUNT(DISTINCT (wa_number, contact_number))::int AS conversations,
              COUNT(DISTINCT (wa_number, contact_number)) FILTER (WHERE direction = 'incoming')::int AS customer_started
         FROM coexistence.chat_history WHERE ${IN_RANGE('timestamp')}`),
  ]);
  const agents = await q(
    `SELECT u.id, COALESCE(u.display_name, u.username) AS name, m.role, m.custom_role_name, m.is_active,
            (SELECT COUNT(*) FROM coexistence.contacts c WHERE c.assigned_user_id = u.id)::int AS customers_assigned,
            (SELECT COUNT(*) FROM coexistence.leads l WHERE l.assigned_user_id = u.id AND ${IN_RANGE(leadAt)})::int AS leads,
            (SELECT COUNT(*) FROM coexistence.leads l WHERE l.assigned_user_id = u.id AND l.status = 'won' AND ${IN_RANGE(leadAt)})::int AS won,
            (SELECT COUNT(*) FROM coexistence.business_audit_log a WHERE a.user_id = u.id AND a.path LIKE '%/messages/send%'
                AND COALESCE(a.status_code, 200) < 400 AND ${IN_RANGE('a.created_at')})::int AS replies_sent,
            (SELECT MAX(a.created_at) FROM coexistence.business_audit_log a WHERE a.user_id = u.id) AS last_action_at
       FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      ORDER BY replies_sent DESC, leads DESC, name`);
  const campaigns = await q(
    `SELECT b.id, b.name, b.status, b.created_at,
            COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(b.recipient_numbers) = 'array' THEN b.recipient_numbers END), 0)::int AS recipients,
            COUNT(g.id) FILTER (WHERE g.status IN ${SENT})::int AS sent,
            COUNT(g.id) FILTER (WHERE g.status IN ('delivered','read'))::int AS delivered,
            COUNT(g.id) FILTER (WHERE g.status = 'read')::int AS read,
            COUNT(g.id) FILTER (WHERE g.status IN ('FAILED','failed'))::int AS failed
       FROM coexistence.broadcasts b LEFT JOIN coexistence.broadcast_logs g ON g.broadcast_id = b.id AND g.action = 'BROADCAST' AND g.retried_at IS NULL
      WHERE ${IN_RANGE('b.created_at')} GROUP BY b.id ORDER BY b.created_at DESC`);
  const automations = await q(
    `SELECT c.id, c.name, c.status AS automation_status, c.trigger_type,
            COUNT(e.id)::int AS runs, COUNT(e.id) FILTER (WHERE e.status = 'success')::int AS completed,
            COUNT(e.id) FILTER (WHERE e.status = 'error')::int AS failed,
            COUNT(e.id) FILTER (WHERE e.status IN ('queued','running','paused'))::int AS in_progress,
            COUNT(e.id) FILTER (WHERE e.status = 'cancelled')::int AS cancelled,
            COUNT(DISTINCT e.contact_number)::int AS customers
       FROM coexistence.chatbots c LEFT JOIN coexistence.automation_executions e ON e.automation_id = c.id AND ${IN_RANGE('e.started_at')}
      GROUP BY c.id ORDER BY runs DESC, c.name`);
  const [usage, byCat] = await Promise.all([
    storage.getUsage(getBusinessId()),
    pool.query(`SELECT category, COUNT(*)::int AS files, COALESCE(SUM(size_bytes), 0)::bigint AS bytes FROM coexistence.storage_files GROUP BY 1 ORDER BY 3 DESC`).then(x => x.rows),
  ]);

  const st = Object.fromEntries(statuses.map(s => [s.status, s.n]));
  const totalLeads = statuses.reduce((a, s) => a + s.n, 0);
  const won = st.won || 0, lost = st.lost || 0;
  return {
    range: { from: r.from, to: r.to, timezone: r.tz },
    customers: { ...custTot[0], daily: fill(r.days, custDaily, ['new_customers']) },
    leadSources: sources.map(s => ({ ...s, conversion_pct: pct(s.won, s.leads) })),
    enquiries: { total: totalLeads, daily: fill(r.days, enqDaily, ['enquiries']) },
    conversations: { ...msgTot[0], daily: fill(r.days, msgDaily, ['incoming', 'outgoing', 'customers']) },
    agents: agents.map(a => ({ ...a, id: Number(a.id), conversion_pct: pct(a.won, a.leads) })),
    campaigns: campaigns.map(c => ({ ...c, id: Number(c.id), delivery_pct: pct(c.delivered, c.sent), read_pct: pct(c.read, c.delivered) })),
    automations: automations.map(a => ({ ...a, id: Number(a.id), success_pct: pct(a.completed, a.completed + a.failed) })),
    conversion: {
      leads: totalLeads, byStatus: ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].map(s => ({ status: s, leads: st[s] || 0 })),
      won, lost, conversion_pct: pct(won, totalLeads), win_rate_pct: pct(won, won + lost),
    },
    storage: { ...usage, byCategory: byCat.map(c => ({ ...c, bytes: Number(c.bytes) })) },
  };
}

// ── Platform report ─────────────────────────────────────────────────────────
async function platformReport(r) {
  return runAsPlatform(async () => {
    const P = [r.tz, r.from, r.to];
    const q = (sql) => pool.query(sql, P).then(x => x.rows);
    const [tot] = await q(
      `SELECT (SELECT COUNT(*) FROM coexistence.businesses WHERE deleted_at IS NULL)::int AS businesses,
              (SELECT COUNT(*) FROM coexistence.businesses WHERE deleted_at IS NULL AND status = 'active')::int AS active,
              (SELECT COUNT(*) FROM coexistence.businesses WHERE deleted_at IS NULL AND status = 'paused')::int AS suspended,
              (SELECT COUNT(*) FROM coexistence.businesses WHERE deleted_at IS NULL AND status = 'onboarding')::int AS onboarding,
              (SELECT COUNT(*) FROM coexistence.businesses WHERE deleted_at IS NULL AND status = 'archived')::int AS archived,
              (SELECT COUNT(DISTINCT m.user_id) FROM coexistence.business_members m JOIN coexistence.businesses b ON b.id = m.business_id
                 WHERE b.deleted_at IS NULL AND m.is_active IS NOT FALSE)::int AS employees,
              (SELECT COUNT(*) FROM coexistence.contacts)::int AS customers,
              (SELECT COUNT(DISTINCT (business_id, wa_number, contact_number)) FROM coexistence.chat_history)::int AS conversations,
              (SELECT COUNT(*) FROM coexistence.chat_history WHERE ${IN_RANGE('timestamp')})::int AS messages_in_range,
              (SELECT COUNT(*) FROM coexistence.leads l WHERE ${IN_RANGE('COALESCE(l.enquiry_at, l.created_at)')})::int AS leads_in_range`);
    const businesses = await q(
      `SELECT b.id, b.name, b.status, b.created_at,
              (SELECT COUNT(*) FROM coexistence.business_members m WHERE m.business_id = b.id AND m.is_active IS NOT FALSE)::int AS employees,
              (SELECT COUNT(*) FROM coexistence.contacts c WHERE c.business_id = b.id)::int AS customers,
              (SELECT COUNT(DISTINCT (h.wa_number, h.contact_number)) FROM coexistence.chat_history h WHERE h.business_id = b.id)::int AS conversations,
              (SELECT COUNT(*) FROM coexistence.chat_history h WHERE h.business_id = b.id AND ${IN_RANGE('h.timestamp')})::int AS messages,
              (SELECT COUNT(*) FROM coexistence.leads l WHERE l.business_id = b.id AND ${IN_RANGE('COALESCE(l.enquiry_at, l.created_at)')})::int AS leads,
              (SELECT COUNT(*) FROM coexistence.automation_executions e WHERE e.business_id = b.id AND ${IN_RANGE('e.started_at')})::int AS automation_runs,
              (SELECT MAX(h.timestamp) FROM coexistence.chat_history h WHERE h.business_id = b.id) AS last_message_at
         FROM coexistence.businesses b WHERE b.deleted_at IS NULL ORDER BY messages DESC, b.name`);
    const activity = await q(
      `SELECT d.day, COALESCE(m.messages, 0) AS messages, COALESCE(c.new_customers, 0) AS new_customers, COALESCE(l.leads, 0) AS leads, COALESCE(a.active_businesses, 0) AS active_businesses
         FROM (SELECT to_char(g, 'YYYY-MM-DD') AS day FROM generate_series($2::date, $3::date, '1 day') g) d
         LEFT JOIN (SELECT ${DAY('timestamp')} AS day, COUNT(*) AS messages FROM coexistence.chat_history WHERE ${IN_RANGE('timestamp')} GROUP BY 1) m USING (day)
         LEFT JOIN (SELECT ${DAY('timestamp')} AS day, COUNT(DISTINCT business_id) AS active_businesses FROM coexistence.chat_history WHERE ${IN_RANGE('timestamp')} GROUP BY 1) a USING (day)
         LEFT JOIN (SELECT ${DAY('created_at')} AS day, COUNT(*) AS new_customers FROM coexistence.contacts WHERE ${IN_RANGE('created_at')} GROUP BY 1) c USING (day)
         LEFT JOIN (SELECT ${DAY('COALESCE(enquiry_at, created_at)')} AS day, COUNT(*) AS leads FROM coexistence.leads WHERE ${IN_RANGE('COALESCE(enquiry_at, created_at)')} GROUP BY 1) l USING (day)
        ORDER BY d.day`);
    const st = await storage.getPlatformOverview();
    const stMap = new Map(st.businesses.map(b => [b.id, b]));
    return {
      range: { from: r.from, to: r.to, timezone: r.tz },
      totals: { ...tot, storageUsedBytes: st.totals.usedBytes, storageAllocatedBytes: st.totals.allocatedBytes, platformCapacityBytes: st.totals.platformCapacityBytes },
      businesses: businesses.map(b => { const s = stMap.get(Number(b.id)) || {}; return { ...b, id: Number(b.id), storage_used_bytes: s.usedBytes || 0, storage_limit_bytes: s.limitBytes || 0, storage_pct: s.pct ?? null }; }),
      activity: activity.map(a => ({ day: a.day, messages: Number(a.messages), new_customers: Number(a.new_customers), leads: Number(a.leads), active_businesses: Number(a.active_businesses) })),
    };
  });
}

// ── Export ──────────────────────────────────────────────────────────────────
// Each section → [title, rows[]] (rows are flat objects, columns = keys of first row).
function sheetsFor(rep, platform) {
  if (platform) return [
    ['Totals', [rep.totals]], ['Businesses', rep.businesses], ['Daily activity', rep.activity],
  ];
  return [
    ['Summary', [{ from: rep.range.from, to: rep.range.to, timezone: rep.range.timezone, customers_total: rep.customers.total, new_customers: rep.customers.new_in_range,
      opted_out: rep.customers.opted_out, enquiries: rep.enquiries.total, conversations: rep.conversations.conversations, incoming: rep.conversations.incoming,
      outgoing: rep.conversations.outgoing, failed_sends: rep.conversations.failed, leads_won: rep.conversion.won, leads_lost: rep.conversion.lost,
      conversion_pct: rep.conversion.conversion_pct, win_rate_pct: rep.conversion.win_rate_pct, storage_used_bytes: rep.storage.usedBytes, storage_limit_bytes: rep.storage.limitBytes }]],
    ['Customer growth', rep.customers.daily], ['Lead sources', rep.leadSources], ['Enquiry trend', rep.enquiries.daily],
    ['Conversations', rep.conversations.daily], ['Agent performance', rep.agents], ['Campaigns', rep.campaigns],
    ['Automations', rep.automations], ['Conversion', rep.conversion.byStatus], ['Storage', rep.storage.byCategory],
  ];
}
const cellVal = (v) => (v instanceof Date ? v.toISOString() : v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v);
const csvCell = (v) => { const s = String(safeCell(cellVal(v)) ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

async function sendExport(res, rep, { platform, format, section, filename }) {
  let sheets = sheetsFor(rep, platform);
  if (section) { sheets = sheets.filter(([t]) => t.toLowerCase().replace(/\s+/g, '-') === section); if (!sheets.length) throw bad(400, 'Unknown section'); }
  if (format === 'csv') {
    const parts = sheets.map(([title, rows]) => {
      const cols = rows.length ? Object.keys(rows[0]) : [];
      return [sheets.length > 1 ? csvCell(title) : null, cols.map(csvCell).join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].filter(x => x != null).join('\r\n');
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
    return res.send('﻿' + parts.join('\r\n\r\n') + '\r\n');
  }
  const wb = new ExcelJS.Workbook(); wb.creator = 'Rarevo';
  for (const [title, rows] of sheets) {
    const ws = wb.addWorksheet(title.slice(0, 31));
    const cols = rows.length ? Object.keys(rows[0]) : ['(no data)'];
    ws.columns = cols.map(c => ({ header: c.replace(/_/g, ' '), key: c, width: Math.min(40, Math.max(12, c.length + 2)) }));
    ws.getRow(1).font = { bold: true };
    for (const r of rows) ws.addRow(Object.fromEntries(cols.map(c => [c, safeCell(cellVal(r[c]))])));
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
  const buf = await wb.xlsx.writeBuffer();
  return res.send(Buffer.from(buf));
}

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e.expose) return res.status(e.status).json({ error: e.message });
    console.error('[reports]', e.message); res.status(500).json({ error: 'Failed to build the report' });
  }
};

router.get('/reports', requireAction(['reports.view', 'analytics.view']), wrap(async (req, res) => {
  const r = parseRange(req.query, await businessTz(getBusinessId()));
  res.json(await businessReport(r));
}));
async function businessExport(req, res) {
  const r = parseRange(req.query, await businessTz(getBusinessId()));
  const rep = await businessReport(r);
  await pool.query(`INSERT INTO coexistence.business_audit_log (business_id, user_id, action, details, method, path) VALUES ($3, $1, 'report.export', $2, 'GET', '/api/reports/export')`,
    [req.user && req.user.id, JSON.stringify({ from: r.from, to: r.to, format: req.query.format === 'csv' ? 'csv' : 'xlsx', section: req.query.section || 'all' }), getBusinessId()]).catch(e => console.error('[reports] audit:', e.message));
  await sendExport(res, rep, { platform: false, format: req.query.format === 'csv' ? 'csv' : 'xlsx', section: req.query.section ? String(req.query.section) : null, filename: `report-${r.from}-to-${r.to}` });
}
router.get('/reports/export', requireAction('reports.export'), wrap(businessExport));

platformRouter.get('/admin/reports', adminOnly, wrap(async (req, res) => {
  res.json(await platformReport(parseRange(req.query, safeTz(process.env.PLATFORM_TIMEZONE))));
}));
platformRouter.get('/admin/reports/export', adminOnly, wrap(async (req, res) => {
  const r = parseRange(req.query, safeTz(process.env.PLATFORM_TIMEZONE));
  await sendExport(res, await platformReport(r), { platform: true, format: req.query.format === 'csv' ? 'csv' : 'xlsx', section: req.query.section ? String(req.query.section) : null, filename: `platform-report-${r.from}-to-${r.to}` });
}));

module.exports = { router, platformRouter, parseRange, businessExport, businessReport };
