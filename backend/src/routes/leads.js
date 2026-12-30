// Leads, file imports and website lead forms.
//
// Inside a business (tenantMiddleware):
//   GET/POST /leads, PUT/DELETE /leads/:id, GET /leads/meta             customers.view / customers.edit
//   POST /imports (multipart file) → upload + headers + suggested mapping + preview      customers.edit
//   POST /imports/:id/validate {mapping, options} → what would be created/updated/rejected (no writes)
//   POST /imports/:id/commit   {mapping, options} → saves valid rows in one transaction
//   GET  /imports, GET /imports/:id, GET /imports/:id/error-report (CSV), DELETE /imports/:id
//   GET/POST /lead-forms, PUT/DELETE /lead-forms/:id, POST /lead-forms/:id/rotate-key   settings.edit
// Public (website):  POST /public/lead-forms/:publicId   (see docs/LEADS.md)
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { requireAction } = require('../middleware/access');
const { runAsPlatform, runInBusiness } = require('../tenant');
const { readSheet } = require('../util/sheetReader');
const L = require('../services/leadImport');
const { assertCanStore } = require('../services/storage');
const objStore = require('../util/pgStorage');

const KEEP = '__keep__'; // "leave enquiry_at as it is" when merging into an existing lead
const router = express.Router();
const publicRouter = express.Router();
const MAX_FILE = parseInt(process.env.IMPORT_MAX_FILE_MB || '20', 10) * 1024 * 1024;
const MAX_ROWS = parseInt(process.env.IMPORT_MAX_ROWS || '50000', 10);
const bad = (status, msg) => Object.assign(new Error(msg), { status, expose: true });
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); }
  catch (err) {
    if (err.expose) return res.status(err.status || 400).json({ error: err.message, code: err.code });
    console.error('[leads]', err.message);
    res.status(500).json({ error: 'Request failed' });
  }
};
const sees = (req) => req.user && req.user.role === 'admin' || req.canSeeAll || (req.businessActions && req.businessActions.has('chats.assign'));

// multer may be unavailable in some test setups; load lazily.
let upload;
try { const multer = require('multer'); upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE } }).single('file'); }
catch { upload = (req, res, next) => next(); }
const withUpload = (req, res, next) => (typeof upload === 'function' && !upload.__isStub && !req.file ? upload(req, res, (err) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `File too large. The limit is ${Math.round(MAX_FILE / 1048576)} MB.` });
  if (err) return res.status(400).json({ error: 'Upload failed: ' + err.message });
  next();
}) : next());

async function members(businessId) {
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT u.id, u.display_name AS name, u.email FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      WHERE m.business_id = $1 AND m.is_active AND u.is_active ORDER BY u.display_name`, [businessId]));
  return rows.map(r => ({ id: Number(r.id), name: r.name, email: r.email }));
}
async function bizTz(businessId) {
  const { rows } = await runAsPlatform(() => pool.query(`SELECT timezone FROM coexistence.businesses WHERE id = $1`, [businessId]));
  return (rows[0] && rows[0].timezone) || 'Asia/Kolkata';
}
const LEAD_COLS = `l.id, l.name, l.phone, l.email, l.enquiry_at, l.enquiry_raw, l.source, l.category, l.product, l.requirement, l.status,
  l.assigned_user_id, u.display_name AS assigned_name, l.tags, l.notes, l.custom, l.import_id, l.form_id, l.created_at, l.updated_at`;

// Make sure the business's customers exist as contacts on its default WhatsApp number.
async function upsertContact(client, lead) {
  if (!lead.phone) return;
  const { rows } = await client.query(`SELECT display_phone_number FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id LIMIT 1`);
  const wa = rows[0] && String(rows[0].display_phone_number || '').replace(/\D/g, '');
  if (!wa) return;
  await client.query(
    `INSERT INTO coexistence.contacts (wa_number, contact_number, name, assigned_user_id) VALUES ($1,$2,$3,$4)
     ON CONFLICT (wa_number, contact_number) DO UPDATE SET name = COALESCE(coexistence.contacts.name, EXCLUDED.name),
       assigned_user_id = COALESCE(coexistence.contacts.assigned_user_id, EXCLUDED.assigned_user_id)`,
    [wa, lead.phone, lead.name || null, lead.assigned_user_id || null]);
}

async function insertLead(client, d, extra, tz) {
  const { rows } = await client.query(
    `INSERT INTO coexistence.leads (name, phone, email, enquiry_at, enquiry_raw, source, category, product, requirement, status,
                                    assigned_user_id, tags, notes, custom, import_id, form_id, created_by)
     VALUES ($1,$2,$3, CASE WHEN $4::text IS NULL THEN NULL ELSE ($4::timestamp AT TIME ZONE $18) END, $5,$6,$7,$8,$9,COALESCE($10,'new'),
             $11,$12,$13,$14,$15,$16,$17) RETURNING id`,
    [d.name, d.phone, d.email, d.enquiry_local || null, d.enquiry_raw, d.source, d.category, d.product, d.requirement, d.status || null,
     d.assigned_user_id || null, d.tags || [], d.notes, JSON.stringify(d.custom || {}), extra.import_id || null, extra.form_id || null, extra.created_by || null, tz]);
  return Number(rows[0].id);
}
async function updateLead(client, id, d, tz) {
  await client.query(
    `UPDATE coexistence.leads SET name=$2, email=$3,
        enquiry_at = CASE WHEN $4::text IS NULL THEN enquiry_at ELSE ($4::timestamp AT TIME ZONE $15) END,
        enquiry_raw = COALESCE($5, enquiry_raw), source=$6, category=$7, product=$8, requirement=$9, status=COALESCE($10, status),
        assigned_user_id=$11, tags=$12, notes=$13, custom=$14, updated_at=NOW()
      WHERE id=$1`,
    [id, d.name, d.email, d.enquiry_local && d.enquiry_local !== KEEP ? d.enquiry_local : null, d.enquiry_raw, d.source, d.category, d.product, d.requirement, d.status || null,
     d.assigned_user_id || null, d.tags || [], d.notes, JSON.stringify(d.custom || {}), tz]);
}
// Existing lead row → the same shape buildRecord produces, for merging.
const asRecord = (r) => ({ name: r.name, phone: r.phone, email: r.email, enquiry_local: r.enquiry_at ? KEEP : null, enquiry_raw: r.enquiry_raw, source: r.source,
  category: r.category, product: r.product, requirement: r.requirement, status: r.status, assigned_user_id: r.assigned_user_id && Number(r.assigned_user_id),
  tags: r.tags || [], notes: r.notes, custom: r.custom || {} });

// ── Leads ─────────────────────────────────────────────────────────────────
router.get('/leads/meta', requireAction('customers.view'), wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT source, COUNT(*)::int n FROM coexistence.leads WHERE source IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 50`);
  res.json({ statuses: L.STATUSES, sources: rows, members: await members(req.business.id), fields: L.FIELDS.map(f => ({ key: f.key, label: f.label, required: !!f.required })) });
}));

router.get('/leads', requireAction('customers.view'), wrap(async (req, res) => {
  const q = req.query; const params = []; const where = ['TRUE'];
  const add = (sql, v) => { params.push(v); where.push(sql.split('$$').join(`$${params.length}`)); };
  // Waiting customers are shown to everyone until someone accepts.
  if (!sees(req)) add(`(l.assigned_user_id = $$ OR (l.assigned_user_id IS NULL AND EXISTS (SELECT 1 FROM coexistence.chat_requests cr WHERE cr.contact_number = l.phone AND cr.status = 'pending')))`, req.user.id);
  if (q.q) add(`(l.name ILIKE $$ OR l.phone LIKE $$ OR l.email ILIKE $$ OR l.product ILIKE $$)`, `%${String(q.q).trim()}%`);
  if (q.status && L.STATUSES.includes(q.status)) add('l.status = $$', q.status);
  if (q.source) add('l.source = $$', q.source);
  if (q.assigned === 'none') where.push('l.assigned_user_id IS NULL');
  else if (q.assigned === 'me') add('l.assigned_user_id = $$', req.user.id);
  else if (q.assigned && /^\d+$/.test(q.assigned)) add('l.assigned_user_id = $$', Number(q.assigned));
  if (q.from) add('l.enquiry_at >= $$::date', q.from);
  if (q.to) add(`l.enquiry_at < ($$::date + INTERVAL '1 day')`, q.to);
  if (q.importId) add('l.import_id = $$', Number(q.importId));
  const pageSize = Math.min(200, Math.max(1, parseInt(q.pageSize, 10) || 50));
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const order = q.sort === 'created' ? 'l.created_at DESC' : q.sort === 'name' ? 'l.name ASC NULLS LAST' : 'l.enquiry_at DESC NULLS LAST, l.id DESC';
  const base = `FROM coexistence.leads l LEFT JOIN coexistence.forgecrm_users u ON u.id = l.assigned_user_id WHERE ${where.join(' AND ')}`;
  const { rows: [c] } = await pool.query(`SELECT COUNT(*)::int n ${base}`, params);
  const { rows: counts } = await pool.query(`SELECT l.status, COUNT(*)::int n ${base} GROUP BY 1`, params);
  const { rows } = await pool.query(`SELECT ${LEAD_COLS} ${base} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params);
  res.json({ total: c.n, page, pageSize, pages: Math.max(1, Math.ceil(c.n / pageSize)), byStatus: Object.fromEntries(counts.map(r => [r.status, r.n])), leads: rows });
}));

async function leadFromBody(req, partial = false) {
  const b = req.body || {};
  const ctx = { cc: String(b.countryCode || '91').replace(/\D/g, ''), dateOrder: b.dateOrder || 'DMY', members: await members(req.business.id) };
  const row = {}; const mapping = {};
  for (const f of L.FIELDS) if (b[f.key] !== undefined && f.key !== 'assigned') { row[f.key] = b[f.key]; mapping[f.key] = f.key; }
  if (b.assigned_user_id !== undefined) { /* handled below */ }
  if (partial && b.phone === undefined) { mapping.__nophone = 'phone'; }
  const { data, errors, warnings } = L.buildRecord(row, mapping, ctx);
  if (partial && b.phone === undefined) { delete data.phone; const i = errors.findIndex(e => /Phone number is missing/.test(e)); if (i >= 0) errors.splice(i, 1); }
  if (b.assigned_user_id !== undefined) {
    if (b.assigned_user_id === null || b.assigned_user_id === '') data.assigned_user_id = null;
    else if (ctx.members.some(m => m.id === Number(b.assigned_user_id))) data.assigned_user_id = Number(b.assigned_user_id);
    else errors.push('Assigned person is not an active member of this business');
  }
  if (b.status !== undefined && !L.STATUSES.includes(b.status)) errors.push(`Status must be one of: ${L.STATUSES.join(', ')}`);
  if (errors.length) throw bad(400, errors.join('; '));
  return { data, warnings, given: b };
}

router.post('/leads', requireAction('customers.edit'), wrap(async (req, res) => {
  const { data, warnings } = await leadFromBody(req);
  if (data.assigned_user_id === undefined && !sees(req)) data.assigned_user_id = req.user.id;
  const tz = await bizTz(req.business.id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = await insertLead(client, data, { created_by: req.user.id }, tz);
    await upsertContact(client, data);
    await require('../services/followUps').onLeadCreated(client, { id, phone: data.phone, name: data.name, source: data.source });
    await client.query('COMMIT');
    const { rows } = await pool.query(`SELECT ${LEAD_COLS} FROM coexistence.leads l LEFT JOIN coexistence.forgecrm_users u ON u.id = l.assigned_user_id WHERE l.id = $1`, [id]);
    notifyAssigned(req.business.id, data.assigned_user_id, req.user.id, [{ id, ...data }], 'added by a team member');
    res.status(201).json({ lead: rows[0], warnings });
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}));

// Tell a team member that a lead was given to them (in-app + e-mail). Never blocks the request.
function notifyAssigned(businessId, userId, actorId, leads, how) {
  if (!userId || Number(userId) === Number(actorId)) return;
  const one = leads.length === 1 ? leads[0] : null;
  require('../services/notifications').notify({ businessId, userIds: [Number(userId)], kind: 'lead_assigned',
    title: one ? `New lead assigned to you: ${one.name || one.phone}` : `${leads.length} leads assigned to you (${how})`,
    body: one ? [one.phone && `Phone: ${one.phone}`, one.product && `Product: ${one.product}`, one.source && `Source: ${one.source}`, `From: ${how}`].filter(Boolean).join('\n') : null,
    link: one ? `customer/${one.phone}` : 'leads', dedupeKey: one && one.id ? `lead_assigned:${one.id}:${userId}` : null }).catch(() => {});
}

router.put('/leads/:id', requireAction('customers.edit'), wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { rows: ex } = await pool.query(`SELECT * FROM coexistence.leads WHERE id = $1`, [id]);
  if (!ex[0] || (!sees(req) && Number(ex[0].assigned_user_id) !== Number(req.user.id))) throw bad(404, 'Lead not found');
  const { data, given } = await leadFromBody(req, true);
  if (given.assigned_user_id !== undefined && !sees(req)) throw bad(403, 'You cannot reassign leads (needs "Assign conversations")');
  const merged = asRecord(ex[0]);
  for (const k of Object.keys(given)) {
    const key = k === 'enquiry_date' || k === 'enquiry_time' ? 'enquiry_local' : k;
    if (key in data) merged[key] = data[key];
    if (key === 'enquiry_local') { merged.enquiry_local = data.enquiry_local || null; merged.enquiry_raw = data.enquiry_raw; }
  }
  if (given.phone !== undefined) await pool.query(`UPDATE coexistence.leads SET phone = $2 WHERE id = $1`, [id, data.phone]);
  const client = await pool.connect();
  try {
    await updateLead(client, id, merged, await bizTz(req.business.id));
    if (given.status !== undefined && given.status !== ex[0].status) await require('../services/followUps').onLeadStatus(client, id, given.status);
  } finally { client.release(); }
  const { rows } = await pool.query(`SELECT ${LEAD_COLS} FROM coexistence.leads l LEFT JOIN coexistence.forgecrm_users u ON u.id = l.assigned_user_id WHERE l.id = $1`, [id]);
  if (given.assigned_user_id !== undefined && merged.assigned_user_id && Number(merged.assigned_user_id) !== Number(ex[0].assigned_user_id))
    notifyAssigned(req.business.id, merged.assigned_user_id, req.user.id, [{ id, name: merged.name, phone: rows[0] && rows[0].phone, product: merged.product, source: merged.source }], 'reassigned');
  res.json({ lead: rows[0] });
}));

router.delete('/leads/:id', requireAction(['customers.archive', 'customers.edit']), wrap(async (req, res) => {
  const { rowCount } = await pool.query(`DELETE FROM coexistence.leads WHERE id = $1`, [parseInt(req.params.id, 10)]);
  if (!rowCount) throw bad(404, 'Lead not found');
  res.json({ ok: true });
}));

// ── Imports ──────────────────────────────────────────────────────────────
const serial = (v) => (v instanceof Date ? (v.getUTCFullYear() === 1899 ? v.toISOString().slice(11, 16) : v.toISOString().replace('T00:00:00.000Z', '').replace('.000Z', 'Z')) : v);

async function loadImport(req, id) {
  const { rows } = await pool.query(`SELECT * FROM coexistence.imports WHERE id = $1`, [id]);
  if (!rows[0]) throw bad(404, 'Import not found');
  return rows[0];
}
async function dropImportFile(imp) {
  if (!imp.storage_key) return;
  await objStore.removeObject(imp.storage_key).catch(e => console.error('[imports] remove file:', e.message));
  await pool.query('UPDATE coexistence.imports SET storage_key = NULL WHERE id = $1', [imp.id]);
}
async function readImportFile(imp) {
  if (!imp.storage_key) throw bad(410, 'The uploaded file is no longer stored');
  const buf = await objStore.getObjectBuffer(imp.storage_key);
  return readSheet(buf, imp.filename, { maxRows: MAX_ROWS });
}
function checkMapping(mapping, headers) {
  if (!mapping || typeof mapping !== 'object') throw bad(400, 'Column mapping is required');
  const clean = {};
  const used = new Set();
  for (const [h, f] of Object.entries(mapping)) {
    if (!headers.includes(h) || !f) continue;
    if (f.startsWith('custom:')) { clean[h] = `custom:${String(f.slice(7) || h).slice(0, 60)}`; continue; }
    if (!L.FIELD_KEYS.has(f)) throw bad(400, `Unknown field "${f}"`);
    if (used.has(f)) throw bad(400, `"${(L.FIELDS.find(x => x.key === f) || {}).label}" is mapped to more than one column`);
    used.add(f); clean[h] = f;
  }
  if (!used.has('phone')) throw bad(400, 'Map a column to "Phone number" (required to identify customers)');
  return clean;
}
function cleanOptions(o = {}) {
  return {
    duplicates: ['skip', 'update', 'merge', 'separate'].includes(o.duplicates) ? o.duplicates : 'skip',
    dateOrder: ['DMY', 'MDY'].includes(o.dateOrder) ? o.dateOrder : 'DMY',
    countryCode: String(o.countryCode || '91').replace(/\D/g, '').slice(0, 4) || '91',
    defaultSource: o.defaultSource ? String(o.defaultSource).slice(0, 120) : null,
    allowSeparate: !!o.allowSeparate,
  };
}
async function buildPlan(req, imp, body) {
  const sheet = await readImportFile(imp);
  const mapping = checkMapping(body.mapping, sheet.headers);
  const options = cleanOptions(body.options);
  if (options.duplicates === 'separate' && !options.allowSeparate) throw bad(400, 'Importing duplicates as separate leads must be confirmed (allowSeparate: true)');
  const phones = new Set();
  const ctx = { cc: options.countryCode, dateOrder: options.dateOrder, members: await members(req.business.id) };
  for (const r of sheet.rows) { const { data } = L.buildRecord(r, mapping, ctx); if (data.phone) phones.add(data.phone); }
  const { rows: ex } = phones.size ? await pool.query(`SELECT * FROM coexistence.leads WHERE phone = ANY($1::text[]) ORDER BY id`, [[...phones]]) : { rows: [] };
  const existing = new Map(); for (const r of ex) if (!existing.has(r.phone)) existing.set(r.phone, r);
  const result = L.planImport(sheet.rows, mapping, ctx, existing, options);
  if (options.defaultSource) result.plan.forEach(p => { if (p.data && !p.data.source) p.data.source = options.defaultSource; });
  return { sheet, mapping, options, existing, ...result };
}
const planView = (p) => ({ row: p.row, action: p.action, reasons: p.reasons, warnings: p.warnings,
  name: p.data.name, phone: p.data.phone, enquiry: p.data.enquiry_local || null, source: p.data.source, status: p.data.status });

router.post('/imports', requireAction('customers.edit'), withUpload, wrap(async (req, res) => {
  if (!req.file) throw bad(400, 'Choose a file to upload (.xlsx, .csv, .tsv or .txt)');
  const { originalname, buffer, size } = req.file;
  const sheet = readSheet(buffer, originalname, { maxRows: MAX_ROWS }); // validates type/structure first
  try { await assertCanStore(size); } catch (e) { if (e.code === 'STORAGE_LIMIT') throw Object.assign(bad(413, e.message), { code: e.code }); throw e; }
  await objStore.ensureBucket();
  const { rows: old } = await pool.query(`SELECT id, storage_key FROM coexistence.imports WHERE storage_key IS NOT NULL AND created_at < NOW() - INTERVAL '1 day' LIMIT 50`);
  for (const o of old) await dropImportFile(o); // uploads nobody finished
  const key = `imports/${req.business.id}/${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  await objStore.putObject(key, buffer, 'application/octet-stream');
  let imp;
  try {
    const { rows } = await pool.query(
      `INSERT INTO coexistence.imports (target, filename, file_type, size_bytes, storage_key, headers, row_count, created_by)
       VALUES ('leads',$1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [String(originalname).slice(0, 200), sheet.fileType, size, key, JSON.stringify(sheet.headers), sheet.rows.length, req.user.id]);
    imp = rows[0];
  } catch (e) { await objStore.removeObject(key); throw e; }
  res.status(201).json({
    import: { id: Number(imp.id), filename: imp.filename, fileType: imp.file_type, rows: imp.row_count, sizeBytes: Number(imp.size_bytes) },
    headers: sheet.headers, mapping: L.autoMap(sheet.headers),
    fields: L.FIELDS.map(f => ({ key: f.key, label: f.label, required: !!f.required })),
    preview: sheet.rows.slice(0, 20).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, serial(v)]))),
  });
}));

router.post('/imports/:id/validate', requireAction('customers.edit'), wrap(async (req, res) => {
  const imp = await loadImport(req, parseInt(req.params.id, 10));
  const { plan, counts, mapping, options } = await buildPlan(req, imp, req.body || {});
  const problems = plan.filter(p => p.action === 'reject' || p.action === 'skip' || p.warnings.length);
  res.json({ counts, mapping, options, sample: plan.slice(0, 50).map(planView), problems: problems.slice(0, 500).map(planView) });
}));

router.post('/imports/:id/commit', requireAction('customers.edit'), wrap(async (req, res) => {
  const imp = await loadImport(req, parseInt(req.params.id, 10));
  if (imp.status !== 'uploaded') throw bad(409, `This import was already ${imp.status}. Upload the file again to import it again.`);
  const { plan, counts, mapping, options } = await buildPlan(req, imp, req.body || {});
  const tz = await bizTz(req.business.id);
  const client = await pool.connect();
  const done = { created: 0, updated: 0, merged: 0, skipped: counts.skip, rejected: counts.reject };
  try {
    await client.query('BEGIN');
    // Claim the import so two clicks cannot run it twice.
    const { rowCount } = await client.query(`UPDATE coexistence.imports SET status = 'completed' WHERE id = $1 AND status = 'uploaded'`, [imp.id]);
    if (!rowCount) throw bad(409, 'This import is already being processed');
    const created = []; // planned row index → { id, record }
    const leadRec = new Map();
    for (let i = 0; i < plan.length; i++) {
      const p = plan[i];
      if (p.action === 'create') {
        const id = await insertLead(client, p.data, { import_id: imp.id, created_by: req.user.id }, tz);
        created[i] = { id, record: { ...p.data } }; done.created++;
        if (p.data.assigned_user_id) { const k = Number(p.data.assigned_user_id); (done.__assigned = done.__assigned || {})[k] = (done.__assigned[k] || []).concat({ id, ...p.data }); }
        await upsertContact(client, p.data);
      } else if (p.action === 'update' || p.action === 'merge') {
        let id, base;
        if (p.target.fileIndex != null) { id = created[p.target.fileIndex].id; base = created[p.target.fileIndex].record; }
        else {
          id = Number(p.target.leadId);
          if (!leadRec.has(id)) { const { rows } = await client.query(`SELECT * FROM coexistence.leads WHERE id = $1 FOR UPDATE`, [id]); leadRec.set(id, asRecord(rows[0])); }
          base = leadRec.get(id);
        }
        const next = L.combine(base, p.data, p.action);
        await updateLead(client, id, next, tz);
        if (p.target.fileIndex != null) created[p.target.fileIndex].record = next; else leadRec.set(id, next);
        if (p.action === 'update') done.updated++; else done.merged++;
      }
    }
    const issues = plan.filter(p => p.action === 'reject' || p.action === 'skip' || p.warnings.length).slice(0, 5000)
      .map(p => ({ row: p.row, action: p.action, reasons: p.reasons, warnings: p.warnings, phone: p.data.phone || null, name: p.data.name || null }));
    await client.query(
      `UPDATE coexistence.imports SET mapping=$2, options=$3, created=$4, updated=$5, merged=$6, skipped=$7, rejected=$8, issues=$9, completed_at=NOW()
        WHERE id = $1`, [imp.id, JSON.stringify(mapping), JSON.stringify(options), done.created, done.updated, done.merged, done.skipped, done.rejected, JSON.stringify(issues)]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (!e.expose) await pool.query(`UPDATE coexistence.imports SET status='failed', error_message=$2 WHERE id=$1 AND status='uploaded'`, [imp.id, String(e.message).slice(0, 500)]).catch(() => {});
    throw e;
  } finally { client.release(); }
  await dropImportFile(imp); // the leads are saved, so the Excel file is not needed any more
  const assignedMap = done.__assigned || {}; delete done.__assigned;
  for (const [uid, list] of Object.entries(assignedMap)) notifyAssigned(req.business.id, uid, req.user.id, list, `import "${imp.filename || 'file'}"`);
  res.json({ importId: Number(imp.id), ...done, total: counts.total, warnings: counts.warnings });
}));

router.get('/imports', requireAction('customers.view'), wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT i.id, i.filename, i.file_type, i.size_bytes, i.row_count, i.status, i.created, i.updated, i.merged, i.skipped, i.rejected,
            i.options, i.error_message, i.created_at, i.completed_at, u.display_name AS created_by_name
       FROM coexistence.imports i LEFT JOIN coexistence.forgecrm_users u ON u.id = i.created_by ORDER BY i.created_at DESC LIMIT 200`);
  res.json({ imports: rows });
}));

router.get('/imports/:id', requireAction('customers.view'), wrap(async (req, res) => {
  const imp = await loadImport(req, parseInt(req.params.id, 10));
  res.json({ import: { ...imp, storage_key: undefined } });
}));

router.get('/imports/:id/error-report', requireAction('customers.view'), wrap(async (req, res) => {
  const imp = await loadImport(req, parseInt(req.params.id, 10));
  const rows = (imp.issues || []).map(i => ({ Row: i.row, Result: i.action === 'reject' ? 'Rejected' : i.action === 'skip' ? 'Skipped (duplicate)' : `Imported (${i.action}) with warning`,
    Name: i.name, Phone: i.phone, Reason: (i.reasons || []).join('; '), Warnings: (i.warnings || []).join('; ') }));
  const csv = L.toCsv(rows, ['Row', 'Result', 'Name', 'Phone', 'Reason', 'Warnings']);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="import-${imp.id}-report.csv"`);
  if (typeof res.send === 'function') res.send(csv); else res.json({ csv });
}));

router.delete('/imports/:id', requireAction('customers.edit'), wrap(async (req, res) => {
  const imp = await loadImport(req, parseInt(req.params.id, 10));
  // Frees the stored file (storage) but keeps the history row and any leads it created.
  if (imp.storage_key) await objStore.removeObject(imp.storage_key);
  await pool.query(`UPDATE coexistence.imports SET storage_key = NULL, status = CASE WHEN status = 'uploaded' THEN 'cancelled' ELSE status END WHERE id = $1`, [imp.id]);
  res.json({ ok: true });
}));

// ── Website lead forms ───────────────────────────────────────────────────
const formView = (f) => ({ id: Number(f.id), name: f.name, publicId: f.public_id, allowedOrigins: f.allowed_origins, defaultSource: f.default_source,
  dedupeHours: f.dedupe_hours, assignMode: f.assign_mode, assignUserId: f.assign_user_id && Number(f.assign_user_id), assignRoles: f.assign_roles,
  welcomeTemplate: f.welcome_template, welcomeLanguage: f.welcome_language, dailyLimit: f.daily_limit, active: f.active,
  submissions: f.submissions, lastSubmitAt: f.last_submit_at, createdAt: f.created_at });
function cleanForm(b = {}) {
  const origins = (Array.isArray(b.allowedOrigins) ? b.allowedOrigins : String(b.allowedOrigins || '').split(/[\s,]+/))
    .map(o => String(o).trim().replace(/\/$/, '')).filter(Boolean);
  for (const o of origins) if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)) throw bad(400, `"${o}" is not a website address like https://www.example.com`);
  const mode = ['none', 'user', 'round_robin'].includes(b.assignMode) ? b.assignMode : 'none';
  return {
    name: String(b.name || '').trim().slice(0, 120), origins, source: String(b.defaultSource || 'Website').slice(0, 120),
    dedupe: Math.min(720, Math.max(0, parseInt(b.dedupeHours ?? 24, 10) || 0)), mode,
    user: b.assignUserId ? Number(b.assignUserId) : null,
    roles: Array.isArray(b.assignRoles) && b.assignRoles.length ? b.assignRoles.map(String).slice(0, 10) : ['sales_agent', 'support_agent'],
    tpl: b.welcomeTemplate ? String(b.welcomeTemplate).trim().slice(0, 512) : null, lang: String(b.welcomeLanguage || 'en').slice(0, 15),
    daily: Math.min(100000, Math.max(1, parseInt(b.dailyLimit || 1000, 10))), active: b.active !== false,
  };
}

router.get('/lead-forms', requireAction(['settings.edit', 'customers.view']), wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT * FROM coexistence.lead_forms ORDER BY created_at DESC`);
  res.json({ forms: rows.map(formView), endpointBase: `${(process.env.APP_URL || req.headers.origin || '').replace(/\/$/, '')}/api/public/lead-forms/` });
}));
router.post('/lead-forms', requireAction('settings.edit'), wrap(async (req, res) => {
  const f = cleanForm(req.body);
  if (!f.name) throw bad(400, 'Give the form a name (e.g. "Website contact form")');
  if (f.mode === 'user' && !(await members(req.business.id)).some(m => m.id === f.user)) throw bad(400, 'Pick an active team member to assign leads to');
  const publicId = 'lf_' + crypto.randomBytes(9).toString('base64url');
  const secret = 'lfk_' + crypto.randomBytes(24).toString('base64url');
  const { rows } = await pool.query(
    `INSERT INTO coexistence.lead_forms (name, public_id, secret_hash, allowed_origins, default_source, dedupe_hours, assign_mode, assign_user_id,
                                         assign_roles, welcome_template, welcome_language, daily_limit, active, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [f.name, publicId, sha(secret), f.origins, f.source, f.dedupe, f.mode, f.user, f.roles, f.tpl, f.lang, f.daily, f.active, req.user.id]);
  res.status(201).json({ form: formView(rows[0]), secretKey: secret });
}));
router.put('/lead-forms/:id', requireAction('settings.edit'), wrap(async (req, res) => {
  const f = cleanForm(req.body);
  if (!f.name) throw bad(400, 'Name is required');
  if (f.mode === 'user' && !(await members(req.business.id)).some(m => m.id === f.user)) throw bad(400, 'Pick an active team member to assign leads to');
  const { rows } = await pool.query(
    `UPDATE coexistence.lead_forms SET name=$2, allowed_origins=$3, default_source=$4, dedupe_hours=$5, assign_mode=$6, assign_user_id=$7,
            assign_roles=$8, welcome_template=$9, welcome_language=$10, daily_limit=$11, active=$12 WHERE id=$1 RETURNING *`,
    [parseInt(req.params.id, 10), f.name, f.origins, f.source, f.dedupe, f.mode, f.user, f.roles, f.tpl, f.lang, f.daily, f.active]);
  if (!rows[0]) throw bad(404, 'Form not found');
  res.json({ form: formView(rows[0]) });
}));
router.post('/lead-forms/:id/rotate-key', requireAction('settings.edit'), wrap(async (req, res) => {
  const secret = 'lfk_' + crypto.randomBytes(24).toString('base64url');
  const { rowCount } = await pool.query(`UPDATE coexistence.lead_forms SET secret_hash=$2 WHERE id=$1`, [parseInt(req.params.id, 10), sha(secret)]);
  if (!rowCount) throw bad(404, 'Form not found');
  res.json({ secretKey: secret });
}));
router.delete('/lead-forms/:id', requireAction('settings.edit'), wrap(async (req, res) => {
  const { rowCount } = await pool.query(`DELETE FROM coexistence.lead_forms WHERE id=$1`, [parseInt(req.params.id, 10)]);
  if (!rowCount) throw bad(404, 'Form not found');
  res.json({ ok: true });
}));

// ── Public: website submissions ──────────────────────────────────────────
async function findForm(publicId) {
  const { rows } = await runAsPlatform(() => pool.query(
    `SELECT f.*, b.status AS business_status, b.deleted_at FROM coexistence.lead_forms f JOIN coexistence.businesses b ON b.id = f.business_id
      WHERE f.public_id = $1`, [String(publicId)]));
  return rows[0] || null;
}
function corsFor(form, req, res) {
  const origin = req.headers.origin;
  if (origin && form && (form.allowed_origins || []).includes(origin.replace(/\/$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return true;
  }
  return false;
}

publicRouter.options('/public/lead-forms/:publicId', wrap(async (req, res) => {
  const form = await findForm(req.params.publicId);
  corsFor(form, req, res);
  res.status(204); if (typeof res.end === 'function') res.end(); else res.json({});
}));

publicRouter.post('/public/lead-forms/:publicId', wrap(async (req, res) => {
  const form = await findForm(req.params.publicId);
  if (!form || !form.active || form.deleted_at || ['archived', 'paused'].includes(form.business_status)) throw bad(404, 'This form is not accepting enquiries');
  const key = req.headers['x-rarevo-key'];
  const browserOk = corsFor(form, req, res);
  if (key) { if (sha(key) !== form.secret_hash) throw bad(401, 'Invalid form key'); }
  else if (!browserOk) throw bad(403, 'This website is not allowed to send enquiries to this form');
  const b = req.body || {};
  if (b.website || b._hp) return res.json({ ok: true }); // honeypot: bots fill hidden fields; pretend success
  // Daily cap per form (abuse protection on top of the IP rate limit)
  const { rows: [cnt] } = await runInBusiness(form.business_id, () => pool.query(
    `SELECT COUNT(*)::int n FROM coexistence.leads WHERE form_id = $1 AND created_at > NOW() - INTERVAL '1 day'`, [form.id]));
  if (cnt.n >= form.daily_limit) throw bad(429, 'Too many enquiries today. Please try again tomorrow.');

  const ctx = { cc: String(b.countryCode || '91').replace(/\D/g, '') || '91', dateOrder: 'DMY', members: [] };
  const row = { name: b.name, phone: b.phone || b.mobile || b.whatsapp, email: b.email, product: b.product || b.service,
    requirement: b.message || b.requirement, category: b.category, source: b.source || form.default_source,
    enquiry_date: b.enquiry_date || null, enquiry_time: b.enquiry_time || null };
  const mapping = Object.fromEntries(Object.keys(row).map(k => [k, k]));
  const { data, errors } = L.buildRecord(row, mapping, ctx);
  if (String(b.name || '').length > 200 || String(b.message || '').length > 4000) errors.push('Text is too long');
  if (errors.length) throw bad(400, errors.join('; '));
  const custom = {};
  for (const [k, v] of Object.entries(b)) if (!['name', 'phone', 'mobile', 'whatsapp', 'email', 'product', 'service', 'message', 'requirement', 'category', 'source', 'countryCode', 'website', '_hp', 'enquiry_date', 'enquiry_time'].includes(k) && Object.keys(custom).length < 20) custom[String(k).slice(0, 40)] = String(v).slice(0, 500);
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'page']) if (b[k]) custom[k] = String(b[k]).slice(0, 300);
  data.custom = custom;
  if (!data.enquiry_local) { const now = new Date(); data.enquiry_now = true; }

  const result = await runInBusiness(form.business_id, async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT 1 FROM coexistence.lead_forms WHERE id = $1 FOR UPDATE`, [form.id]); // serialise per form (round robin)
      const tz = (await client.query(`SELECT timezone FROM coexistence.businesses WHERE id = $1`, [form.business_id])).rows[0].timezone || 'Asia/Kolkata';
      // Duplicate: same phone sent recently → update that lead instead of creating another.
      const { rows: dup } = form.dedupe_hours > 0 ? await client.query(
        `SELECT * FROM coexistence.leads WHERE phone = $1 AND created_at > NOW() - ($2::int * INTERVAL '1 hour') ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [data.phone, form.dedupe_hours]) : { rows: [] };
      if (dup[0]) {
        const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const note = `Submitted again via "${form.name}" (${stamp} UTC)${data.requirement ? ': ' + data.requirement : ''}`;
        await client.query(`UPDATE coexistence.leads SET notes = CASE WHEN notes IS NULL OR notes = '' THEN $2 ELSE notes || E'\\n' || $2 END,
                              email = COALESCE(email, $3), name = COALESCE(name, $4), updated_at = NOW() WHERE id = $1`, [dup[0].id, note, data.email, data.name]);
        await client.query(`UPDATE coexistence.lead_forms SET submissions = submissions + 1, last_submit_at = NOW() WHERE id = $1`, [form.id]);
        await client.query('COMMIT');
        return { leadId: Number(dup[0].id), duplicate: true };
      }
      // Assignment
      let assignee = null;
      if (form.assign_mode === 'user' && form.assign_user_id) {
        const { rows } = await runAsPlatform(() => pool.query(`SELECT 1 FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id WHERE m.business_id=$1 AND m.user_id=$2 AND m.is_active AND u.is_active`, [form.business_id, form.assign_user_id]));
        if (rows.length) assignee = Number(form.assign_user_id);
      } else if (form.assign_mode === 'round_robin') {
        const { rows } = await runAsPlatform(() => pool.query(
          `SELECT m.user_id FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
            WHERE m.business_id=$1 AND m.is_active AND u.is_active AND m.role = ANY($2::text[]) ORDER BY m.user_id`, [form.business_id, form.assign_roles]));
        if (rows.length) { assignee = Number(rows[form.rr_cursor % rows.length].user_id); await client.query(`UPDATE coexistence.lead_forms SET rr_cursor = rr_cursor + 1 WHERE id=$1`, [form.id]); }
      }
      data.assigned_user_id = assignee;
      if (data.enquiry_now) data.enquiry_local = null;
      const id = await insertLead(client, data, { form_id: form.id }, tz);
      if (data.enquiry_now) await client.query(`UPDATE coexistence.leads SET enquiry_at = NOW() WHERE id = $1`, [id]);
      await upsertContact(client, data);
      await require('../services/followUps').onLeadCreated(client, { id, phone: data.phone, name: data.name, source: data.source });
      await client.query(`UPDATE coexistence.lead_forms SET submissions = submissions + 1, last_submit_at = NOW() WHERE id = $1`, [form.id]);
      await client.query('COMMIT');
      setImmediate(() => notifyAssigned(form.business_id, assignee, null, [{ id, ...data }], `website form "${form.name}"`));
      return { leadId: id, duplicate: false, assignee };
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  });

  // Optional welcome message: must be an APPROVED WhatsApp template (Meta rule for first contact).
  let welcome = 'not_configured';
  if (!result.duplicate && form.welcome_template) {
    welcome = await runInBusiness(form.business_id, async () => {
      try {
        const { resolveAccount, insertPendingRow } = require('../services/messageSender');
        const { enqueueSend } = require('../queue/sendQueue');
        const { account, error } = await resolveAccount({});
        if (error || !account) return 'no_whatsapp_account';
        const { rows: t } = await pool.query(`SELECT name, language, status FROM coexistence.message_templates WHERE name = $1 ORDER BY (status = 'APPROVED') DESC LIMIT 1`, [form.welcome_template]);
        if (!t[0] || String(t[0].status).toUpperCase() !== 'APPROVED') return 'template_not_approved';
        const localId = await insertPendingRow({ account, toNumber: data.phone, messageType: 'template', messageBody: `[template] ${t[0].name}` });
        await enqueueSend({ kind: 'template', accountId: account.id, to: data.phone, localMessageId: localId,
          payload: { name: t[0].name, languageCode: t[0].language || form.welcome_language || 'en', components: [] } });
        return 'queued';
      } catch (e) { console.error('[lead-forms] welcome failed:', e.message); return 'failed'; }
    });
  }
  res.status(result.duplicate ? 200 : 201).json({ ok: true, leadId: result.leadId, duplicate: result.duplicate, welcome });
}));

module.exports = { router, publicRouter };
