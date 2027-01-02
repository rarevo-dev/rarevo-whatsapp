// Requests for a new business account, and for a new service by a business that already uses Rarevo (kind: account | service).
//   GET/POST /service-requests           a business's own requests, inside that business
//   POST   /public/account-requests      from the home page, no login (rate limited in index.js)
//   GET    /account-requests?status=     the list with counts       (super admin and Rarevo team)
//   POST   /account-requests             add one for a customer      (super admin and Rarevo team)
//   PUT    /account-requests/:id         { status?, note? }          (team: new, contacted, ready; super admin also rejected)
//   DELETE /account-requests/:id         erase the details           (super admin)
// Approving is done by creating the business: POST /businesses with requestId (routes/businesses.js).
const { Router } = require('express');
const pool = require('../db');
const { CATEGORIES } = require('../features');
const { adminOnly, requireAction } = require('../middleware/access');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { cleanServices, serviceNames } = require('../library/services');
const { notify } = require('../services/notifications');
const { emailOk } = require('../services/memberAccount');

const OPEN = ['new', 'contacted', 'ready'];
const NUMBER = ['new', 'app', 'api', 'unsure'];
const publicRouter = Router();
const router = Router();
const businessRouter = Router();
const CONNECT = ['yes', 'no', 'unsure'];
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error('[account-requests]', e.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); } };

/** Checks a form. Returns { value } or { error, field }. */
function checkRequest(b) {
  const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const bad = (field, error) => ({ field, error });
  const v = { businessName: text(b.businessName, 120), contactName: text(b.contactName, 120), email: text(b.email, 200).toLowerCase(), industry: text(b.industry, 80) || null, website: text(b.website, 200) || null, message: text(b.message, 1000) || null };
  if (v.businessName.length < 2) return bad('businessName', 'Enter your business name');
  if (v.contactName.length < 2) return bad('contactName', 'Enter your name');
  let phone = String(b.phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (phone.length === 10) phone = `91${phone}`;
  if (phone.length < 11 || phone.length > 15) return bad('phone', 'Enter a phone number with 10 digits, or with the country code');
  if (!emailOk(v.email)) return bad('email', 'Enter a valid email');
  if (b.category && !CATEGORIES.some(c => c.key === b.category)) return bad('category', 'Choose one of the categories');
  return { value: { ...v, phone, category: b.category || null, numberStatus: NUMBER.includes(b.numberStatus) ? b.numberStatus : 'unsure', services: cleanServices(b.services), connect: CONNECT.includes(b.connect) ? b.connect : null } };
}
const insert = async (v, source, userId = null, forBusiness = null) => (await pool.query(
  `INSERT INTO coexistence.account_requests (business_name, contact_name, phone, email, category, industry, website, number_status, message, source, created_by, services, connect_backend, kind, for_business_id)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
  [v.businessName, v.contactName, v.phone, v.email, v.category, v.industry, v.website, v.numberStatus, v.message, source, userId, JSON.stringify(v.services || []), v.connect || null, forBusiness ? 'service' : 'account', forBusiness])).rows[0];
const openOne = async (v) => (await pool.query(`SELECT id FROM coexistence.account_requests WHERE kind = 'account' AND status = ANY($1) AND (email = $2 OR phone = $3) ORDER BY id DESC LIMIT 1`, [OPEN, v.email, v.phone])).rows[0];
const label = (key) => CATEGORIES.find(c => c.key === key)?.label || 'Not sure yet';
const team = async () => (await pool.query(`SELECT id FROM coexistence.forgecrm_users WHERE is_staff AND role <> 'admin' AND is_active IS NOT FALSE`)).rows.map(r => Number(r.id));
const tell = (r, title, extra = {}) => notify({ superAdmins: true, kind: 'account_request', title, body: [`${r.contact_name}, +${r.phone}`, r.kind === 'account' && `Needs: ${label(r.category)}`, serviceNames(r.services).length && `Services: ${serviceNames(r.services).join(', ')}`, r.connect_backend === 'yes' && 'Wants to connect a website or backend'].filter(Boolean).join('\n'), link: 'account-requests', ...extra });

publicRouter.post('/public/account-requests', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.companyFax) return res.status(201).json({ ok: true }); // a hidden box that only robots fill in
  const c = checkRequest(b);
  if (c.error) return res.status(400).json(c);
  if (await openOne(c.value)) return res.json({ ok: true, already: true });
  const r = await insert(c.value, 'website');
  await tell(r, `New account request: ${r.business_name}`, { userIds: await team() });
  res.status(201).json({ ok: true, number: Number(r.id) });
}));

/** The super admin and people who work for Rarevo. Never the people of a business. */
async function rarevoOnly(req, res, next) {
  try {
    if (req.user?.role === 'admin') return next();
    const { rowCount } = await pool.query('SELECT 1 FROM coexistence.forgecrm_users WHERE id = $1 AND is_staff AND is_active IS NOT FALSE', [req.user?.id]);
    return rowCount ? next() : res.status(403).json({ error: 'Only the Rarevo team can open this' });
  } catch (e) { console.error('[account-requests]', e.message); return res.status(500).json({ error: 'Could not check your access' }); }
}
const shape = (r) => ({ id: Number(r.id), businessName: r.business_name, contactName: r.contact_name, phone: r.phone, email: r.email, category: r.category, categoryLabel: label(r.category), industry: r.industry, website: r.website,
  numberStatus: r.number_status, message: r.message, status: r.status, kind: r.kind, services: serviceNames(r.services), connect: r.connect_backend, forBusinessId: r.for_business_id && Number(r.for_business_id), note: r.note, source: r.source, createdBy: r.created_name || null, handledBy: r.handled_name || null, businessId: r.business_id && Number(r.business_id), createdBusiness: r.made_name || null, createdAt: r.created_at, updatedAt: r.updated_at });

router.get('/account-requests', rarevoOnly, wrap(async (req, res) => {
  const counts = { new: 0, contacted: 0, ready: 0, approved: 0, rejected: 0 };
  const kind = ['account', 'service'].includes(req.query.kind) ? req.query.kind : null;
  (await pool.query('SELECT status, COUNT(*)::int AS n FROM coexistence.account_requests WHERE ($1::text IS NULL OR kind = $1) GROUP BY 1', [kind])).rows.forEach(r => { counts[r.status] = r.n; });
  if (req.query.counts === '1') return res.json({ counts });
  const wanted = req.query.status === 'open' ? OPEN : counts[req.query.status] !== undefined ? [req.query.status] : Object.keys(counts);
  const { rows } = await pool.query(
    `SELECT r.*, c.display_name AS created_name, h.display_name AS handled_name, b.name AS made_name FROM coexistence.account_requests r
       LEFT JOIN coexistence.forgecrm_users c ON c.id = r.created_by LEFT JOIN coexistence.forgecrm_users h ON h.id = r.handled_by LEFT JOIN coexistence.businesses b ON b.id = r.business_id
      WHERE r.status = ANY($1) AND ($2::text IS NULL OR r.kind = $2) ORDER BY r.created_at DESC, r.id DESC LIMIT 300`, [wanted, kind]);
  return res.json({ counts, items: rows.map(shape), categories: CATEGORIES.map(({ key, label: l, hint }) => ({ key, label: l, hint })) });
}));

router.post('/account-requests', rarevoOnly, wrap(async (req, res) => {
  const c = checkRequest(req.body || {});
  if (c.error) return res.status(400).json(c);
  if (await openOne(c.value)) return res.status(409).json({ error: 'There is already an open request with this phone number or email' });
  const r = await insert(c.value, 'team', req.user.id);
  if (req.user.role !== 'admin') await tell(r, `New account request: ${r.business_name}`);
  return res.status(201).json(shape(r));
}));

router.put('/account-requests/:id', rarevoOnly, wrap(async (req, res) => {
  const id = /^\d{1,15}$/.test(req.params.id) ? Number(req.params.id) : 0;
  const { status, note } = req.body || {};
  const admin = req.user.role === 'admin';
  const { rows: [old] } = await pool.query('SELECT * FROM coexistence.account_requests WHERE id = $1', [id]);
  if (!old) return res.status(404).json({ error: 'Request not found' });
  // A service is done when our team has set it up; a new account only by creating the business.
  if (status === 'approved' && old.kind !== 'service') return res.status(400).json({ error: 'Create the business to approve this request' });
  if (status !== undefined && ![...OPEN, 'approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Unknown status' });
  if (status === 'rejected' && !admin) return res.status(403).json({ error: 'Only the super admin can reject a request' });
  if (status !== undefined && (old.status === 'approved' || (old.status === 'rejected' && !admin))) return res.status(409).json({ error: 'This request is already closed' });
  const { rows: [r] } = await pool.query(
    `UPDATE coexistence.account_requests SET status = COALESCE($2, status), note = CASE WHEN $3 THEN $4 ELSE note END, handled_by = $5, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, status ?? null, note !== undefined, note === undefined ? null : String(note || '').trim().slice(0, 2000) || null, req.user.id]);
  if (status === 'ready' && old.status !== 'ready' && !admin) await tell(r, `Ready to approve: ${r.business_name}`, { severity: 'warning' });
  if (r.kind === 'service' && status && status !== old.status && r.created_by && ['contacted', 'approved', 'rejected'].includes(status)) {
    await notify({ businessId: Number(r.for_business_id), userIds: [Number(r.created_by)], kind: 'service_request', title: { contacted: 'Our team is working on your request', approved: 'Your new service is ready', rejected: 'We cannot offer this service now' }[status], body: serviceNames(r.services).join(', ') || r.message, link: 'services' });
  }
  return res.json(shape(r));
}));

router.delete('/account-requests/:id', adminOnly, wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM coexistence.account_requests WHERE id = $1', [/^\d{1,15}$/.test(req.params.id) ? Number(req.params.id) : 0]);
  return rowCount ? res.json({ ok: true }) : res.status(404).json({ error: 'Request not found' });
}));

// ── Inside a business: ask for something new ──
// The table belongs to Rarevo, so these two read and write it at platform level, always with this business's id.
const asks = requireAction(['settings.edit', 'team.manage', 'automations.edit', 'integrations.manage']);
const mine = (r) => ({ id: Number(r.id), services: serviceNames(r.services), message: r.message, connect: r.connect_backend, status: r.status, createdAt: r.created_at, by: r.contact_name });
businessRouter.get('/service-requests', asks, wrap(async (req, res) => {
  const bid = getBusinessId();
  const [list, { rows: [u] }] = await runAsPlatform(() => Promise.all([
    pool.query(`SELECT * FROM coexistence.account_requests WHERE kind = 'service' AND for_business_id = $1 ORDER BY id DESC LIMIT 50`, [bid]),
    pool.query('SELECT contact_phone AS phone FROM coexistence.businesses WHERE id = $1', [bid])]));
  res.json({ items: list.rows.map(mine), phone: u?.phone || '' });
}));
businessRouter.post('/service-requests', asks, wrap(async (req, res) => {
  const bid = getBusinessId(); const b = req.body || {}; const services = cleanServices(b.services); const message = typeof b.message === 'string' ? b.message.trim().slice(0, 1000) : '';
  if (!services.length && !message) return res.status(400).json({ error: 'Choose a service, or write what you need' });
  const r = await runAsPlatform(async () => {
    const { rows: [biz] } = await pool.query('SELECT name, contact_email FROM coexistence.businesses WHERE id = $1', [bid]);
    const { rows: [u] } = await pool.query('SELECT email, COALESCE(display_name, username) AS name FROM coexistence.forgecrm_users WHERE id = $1', [req.user.id]);
    const c = checkRequest({ businessName: biz.name, contactName: String(u?.name || '').length > 1 ? u.name : biz.name, phone: b.phone, email: emailOk(u?.email) ? u.email : biz.contact_email || 'not-given@rarevo.local', services, message, connect: b.connect });
    if (c.error) return c;
    const { rows: [n] } = await pool.query(`SELECT COUNT(*)::int AS n FROM coexistence.account_requests WHERE kind = 'service' AND for_business_id = $1 AND status = ANY($2)`, [bid, OPEN]);
    if (n.n >= 10) return { error: 'You already have 10 open requests. Our team will contact you about them.' };
    const row = await insert({ ...c.value, numberStatus: 'api' }, 'team', req.user.id, bid);
    await tell(row, `New service wanted: ${row.business_name}`, { userIds: await team() });
    return { row };
  });
  if (r.error) return res.status(400).json(r);
  return res.status(201).json(mine(r.row));
}));

module.exports = { businessRouter, router, publicRouter, checkRequest };
