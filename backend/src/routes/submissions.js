// Answers collected by automations: applications, bookings, enquiries.
//   GET   /submissions?form=&status=&q=&page=    list + form names
//   PATCH /submissions/:id                       change status
//   DELETE /submissions/:id                      remove one
//   GET   /nav-counts                            numbers for the menu badges
//   GET   /submissions/export?form=              Excel file
const { Router } = require('express');
const pool = require('../db');
const { requireAction, seesAllChats } = require('../middleware/access');
const { isAdmin, holdsAny } = require('../permissions');
const { safeCell } = require('../util/spreadsheet');

const { routeAllowed } = require('../features');
const router = Router();
const STATUSES = ['new', 'in_progress', 'accepted', 'rejected', 'done'];
const PAGE = 50;

// Members who see only their own customers see only those customers' answers.
function filters(req) {
  const p = []; const w = ['TRUE'];
  const add = (sql, v) => { p.push(v); w.push(sql.replace(/\?/g, `$${p.length}`)); };
  if (!seesAllChats(req)) add('EXISTS (SELECT 1 FROM coexistence.contacts c WHERE c.wa_number = s.wa_number AND c.contact_number = s.contact_number AND c.assigned_user_id = ?)', req.user.id);
  const { form, status, q } = req.query;
  if (form) add('s.form_name = ?', String(form));
  if (STATUSES.includes(status)) add('s.status = ?', status);
  if (q) add('(s.contact_name ILIKE ? OR s.contact_number ILIKE ? OR s.answers::text ILIKE ?)', `%${String(q).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`);
  return { where: w.join(' AND '), params: p };
}
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error('[submissions]', e.message); res.status(500).json({ error: 'Could not load the answers' }); }
};

async function shopToCheck(req) {
  const scope = await require('../middleware/access').buildWaScope(req, 'o', 1);
  return (await pool.query(`SELECT COUNT(*)::int AS n FROM coexistence.shop_orders o WHERE o.payment = 'claimed'${scope.sql ? ` AND ${scope.sql}` : ''}`, scope.params)).rows[0].n;
}

// Numbers for the menu badges: customers waiting for a team member (only requests offered to this
// person) and applications nobody has handled yet. Zero for anything the person may not open.
router.get('/nav-counts', wrap(async (req, res) => {
  const can = (a) => isAdmin(req.user) || !!(req.businessActions && holdsAny(req.businessActions, a));
  const own = filters({ user: req.user, businessRole: req.businessRole, businessActions: req.businessActions, canSeeAll: req.canSeeAll, query: { status: 'new' } });
  const [support, applications, shop] = await Promise.all([
    can(['chats.view', 'chats.reply']) && routeAllowed('GET', '/support-desk', isAdmin(req.user) ? null : req.business?.features) ? require('../services/chatRequests').listForUser(req.user, { limit: 200 }).then(r => r.length) : 0,
    can('customers.view') && routeAllowed('GET', '/submissions', isAdmin(req.user) ? null : req.business?.features) ? pool.query(`SELECT COUNT(*)::int AS n FROM coexistence.flow_submissions s WHERE ${own.where}`, own.params).then(r => r.rows[0].n) : 0,
    // Orders whose payment a person must check.
    can('customers.view') && (await require('../services/shop').live()) ? shopToCheck(req) : 0,
  ]);
  res.json({ support, applications, shop });
}));

router.get('/submissions', requireAction('customers.view'), wrap(async (req, res) => {
  const { where, params } = filters(req);
  const own = filters({ user: req.user, businessRole: req.businessRole, businessActions: req.businessActions, canSeeAll: req.canSeeAll, query: {} });
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const [items, count, forms] = await Promise.all([
    pool.query(`SELECT s.id::int, s.form_name AS form, s.wa_number AS "waNumber", s.contact_number AS "contactNumber", s.contact_name AS name, s.answers, s.status, s.created_at AS "createdAt"
                  FROM coexistence.flow_submissions s WHERE ${where} ORDER BY s.created_at DESC, s.id DESC LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params),
    pool.query(`SELECT COUNT(*)::int n FROM coexistence.flow_submissions s WHERE ${where}`, params),
    pool.query(`SELECT s.form_name AS name, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE s.status = 'new')::int AS fresh FROM coexistence.flow_submissions s WHERE ${own.where} GROUP BY 1 ORDER BY 1`, own.params),
  ]);
  res.json({ items: items.rows, total: count.rows[0].n, pageSize: PAGE, forms: forms.rows });
}));

router.patch('/submissions/:id', requireAction('customers.edit'), wrap(async (req, res) => {
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' });
  const { where, params } = filters({ user: req.user, businessRole: req.businessRole, businessActions: req.businessActions, canSeeAll: req.canSeeAll, query: {} });
  const n = params.length;
  const { rowCount } = await pool.query(
    `UPDATE coexistence.flow_submissions s SET status = $${n + 1}, updated_at = NOW() WHERE ${where} AND s.id = $${n + 2}`, [...params, status, parseInt(req.params.id, 10) || 0]);
  return rowCount ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

router.delete('/submissions/:id', requireAction(['customers.archive']), wrap(async (req, res) => {
  const { where, params } = filters({ user: req.user, businessRole: req.businessRole, businessActions: req.businessActions, canSeeAll: req.canSeeAll, query: {} });
  const { rowCount } = await pool.query(`DELETE FROM coexistence.flow_submissions s WHERE ${where} AND s.id = $${params.length + 1}`, [...params, parseInt(req.params.id, 10) || 0]);
  return rowCount ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

router.get('/submissions/export', requireAction('customers.export'), wrap(async (req, res) => {
  const { where, params } = filters(req);
  const { rows } = await pool.query(`SELECT s.* FROM coexistence.flow_submissions s WHERE ${where} ORDER BY s.created_at DESC LIMIT 20000`, params);
  const labels = [...new Set(rows.flatMap(r => (r.answers || []).map(a => a.label)))];
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Answers');
  ws.addRow(['Date', 'Form', 'Name', 'Phone', 'Status', ...labels.map(safeCell)]).font = { bold: true };
  for (const r of rows) {
    const by = new Map((r.answers || []).map(a => [a.label, a.link || a.value]));
    ws.addRow([r.created_at.toISOString().slice(0, 16).replace('T', ' '), r.form_name, r.contact_name, r.contact_number, r.status, ...labels.map(l => by.get(l) ?? '')].map(safeCell));
  }
  ws.columns.forEach(c => { c.width = 22; });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="answers.xlsx"');
  await wb.xlsx.write(res); res.end();
}));

module.exports = { router };
