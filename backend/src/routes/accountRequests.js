// Requests for a new business account.
//   POST   /public/account-requests      from the home page, no login (rate limited in index.js)
//   GET    /account-requests?status=     the list with counts       (super admin and Rarevo team)
//   POST   /account-requests             add one for a customer      (super admin and Rarevo team)
//   PUT    /account-requests/:id         { status?, note? }          (team: new, contacted, ready; super admin also rejected)
//   DELETE /account-requests/:id         erase the details           (super admin)
// Approving is done by creating the business: POST /businesses with requestId (routes/businesses.js).
const { Router } = require('express');
const pool = require('../db');
const { CATEGORIES } = require('../features');
const { adminOnly } = require('../middleware/access');
const { notify } = require('../services/notifications');
const { emailOk } = require('../services/memberAccount');

const OPEN = ['new', 'contacted', 'ready'];
const NUMBER = ['new', 'app', 'api', 'unsure'];
const publicRouter = Router();
const router = Router();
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
  return { value: { ...v, phone, category: b.category || null, numberStatus: NUMBER.includes(b.numberStatus) ? b.numberStatus : 'unsure' } };
}
const insert = async (v, source, userId = null) => (await pool.query(
  `INSERT INTO coexistence.account_requests (business_name, contact_name, phone, email, category, industry, website, number_status, message, source, created_by)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
  [v.businessName, v.contactName, v.phone, v.email, v.category, v.industry, v.website, v.numberStatus, v.message, source, userId])).rows[0];
const openOne = async (v) => (await pool.query(`SELECT id FROM coexistence.account_requests WHERE status = ANY($1) AND (email = $2 OR phone = $3) ORDER BY id DESC LIMIT 1`, [OPEN, v.email, v.phone])).rows[0];
const label = (key) => CATEGORIES.find(c => c.key === key)?.label || 'Not sure yet';
const team = async () => (await pool.query(`SELECT id FROM coexistence.forgecrm_users WHERE is_staff AND role <> 'admin' AND is_active IS NOT FALSE`)).rows.map(r => Number(r.id));
const tell = (r, title, extra = {}) => notify({ superAdmins: true, kind: 'account_request', title, body: `${r.contact_name}, +${r.phone}\nNeeds: ${label(r.category)}`, link: 'account-requests', ...extra });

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
  numberStatus: r.number_status, message: r.message, status: r.status, note: r.note, source: r.source, createdBy: r.created_name || null, handledBy: r.handled_name || null, businessId: r.business_id && Number(r.business_id), createdBusiness: r.made_name || null, createdAt: r.created_at, updatedAt: r.updated_at });

router.get('/account-requests', rarevoOnly, wrap(async (req, res) => {
  const counts = { new: 0, contacted: 0, ready: 0, approved: 0, rejected: 0 };
  (await pool.query('SELECT status, COUNT(*)::int AS n FROM coexistence.account_requests GROUP BY 1')).rows.forEach(r => { counts[r.status] = r.n; });
  if (req.query.counts === '1') return res.json({ counts });
  const wanted = req.query.status === 'open' ? OPEN : counts[req.query.status] !== undefined ? [req.query.status] : Object.keys(counts);
  const { rows } = await pool.query(
    `SELECT r.*, c.display_name AS created_name, h.display_name AS handled_name, b.name AS made_name FROM coexistence.account_requests r
       LEFT JOIN coexistence.forgecrm_users c ON c.id = r.created_by LEFT JOIN coexistence.forgecrm_users h ON h.id = r.handled_by LEFT JOIN coexistence.businesses b ON b.id = r.business_id
      WHERE r.status = ANY($1) ORDER BY r.created_at DESC, r.id DESC LIMIT 300`, [wanted]);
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
  if (status === 'approved') return res.status(400).json({ error: 'Create the business to approve this request' });
  if (status !== undefined && ![...OPEN, 'rejected'].includes(status)) return res.status(400).json({ error: 'Unknown status' });
  if (status === 'rejected' && !admin) return res.status(403).json({ error: 'Only the super admin can reject a request' });
  const { rows: [old] } = await pool.query('SELECT * FROM coexistence.account_requests WHERE id = $1', [id]);
  if (!old) return res.status(404).json({ error: 'Request not found' });
  if (status !== undefined && (old.status === 'approved' || (old.status === 'rejected' && !admin))) return res.status(409).json({ error: 'This request is already closed' });
  const { rows: [r] } = await pool.query(
    `UPDATE coexistence.account_requests SET status = COALESCE($2, status), note = CASE WHEN $3 THEN $4 ELSE note END, handled_by = $5, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, status ?? null, note !== undefined, note === undefined ? null : String(note || '').trim().slice(0, 2000) || null, req.user.id]);
  if (status === 'ready' && old.status !== 'ready' && !admin) await tell(r, `Ready to approve: ${r.business_name}`, { severity: 'warning' });
  return res.json(shape(r));
}));

router.delete('/account-requests/:id', adminOnly, wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM coexistence.account_requests WHERE id = $1', [/^\d{1,15}$/.test(req.params.id) ? Number(req.params.id) : 0]);
  return rowCount ? res.json({ ok: true }) : res.status(404).json({ error: 'Request not found' });
}));

module.exports = { router, publicRouter, checkRequest };
