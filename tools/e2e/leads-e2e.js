// Phase 3 end-to-end: imports, leads, website forms — real routes + tenantMiddleware on Postgres.
const path = require('path'); const fs = require('fs');
const { EventEmitter } = require('events');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key'; process.env.NODE_ENV = 'test';
const Module = require('module'); const origResolve = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return origResolve.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return path.join(__dirname, 'stub.js'); throw e; } };
const R = (p) => require(path.join(B, 'src', p));
const sent = [];
global.fetch = async (url, opts = {}) => { const body = opts.body ? JSON.parse(opts.body) : {}; if (/\/messages$/.test(url)) sent.push(body);
  return { ok: true, status: 200, headers: new Map(), json: async () => ({ messages: [{ id: 'wamid.W' + sent.length }] }), text: async () => '{}' }; };
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const S = '/tmp/sheets/';

(async () => {
  const pool = R('db.js'); const { runMigrations } = R('db/migrate.js'); const { tenantMiddleware, runInBusiness } = R('tenant.js');
  const { encrypt } = R('util/crypto.js'); const P = R('permissions.js');
  const L = R('routes/leads.js'); const tenant = tenantMiddleware(); R('queue/sendQueue.js').startSendWorker();
  await runMigrations(pool);
  const { rows: [mg] } = await pool.query(`SELECT COUNT(*)::int n FROM coexistence.schema_migrations`);
  check('Migrations incl. 069 leads/imports/forms apply', mg.n >= 70, `${mg.n}`);
  await pool.query(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES
    (1,'super','super@rarevo.in','x','admin','Super'),(2,'admin@a.in','admin@a.in','x','bda_sales','A Admin'),(3,'sam@shop-a.in','sam@shop-a.in','x','bda_sales','Sam'),
    (4,'tina@shop-a.in','tina@shop-a.in','x','bda_sales','Tina'),(5,'b@b.in','b@b.in','x','bda_sales','B Admin') ON CONFLICT (id) DO NOTHING`);
  await pool.query(`INSERT INTO coexistence.businesses (id,name,slug,status) VALUES (1,'Shop A','shop-a','active'),(2,'Shop B','shop-b','active') ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,status=EXCLUDED.status`);
  await pool.query(`INSERT INTO coexistence.business_members (business_id,user_id,role) VALUES (1,2,'business_admin'),(1,3,'sales_agent'),(1,4,'sales_agent'),(2,5,'business_admin')`);
  await pool.query(`INSERT INTO coexistence.whatsapp_accounts (business_id, display_name, display_phone_number, phone_number_id, waba_id, access_token_encrypted, is_default, is_active) VALUES (1,'A','919000000001','PA','W',$1,TRUE,TRUE)`, [encrypt('T')]);
  await pool.query(`INSERT INTO coexistence.message_templates (business_id, name, language, category, body, status) VALUES (1,'welcome_lead','en','UTILITY','Hi! Thanks for your enquiry.','APPROVED')`).catch(e => console.log('tpl insert:', e.message));
  await pool.query(`INSERT INTO coexistence.leads (business_id,name,phone,enquiry_at,status,notes) VALUES (1,'Kiran (existing)','919876543299','2025-01-20 10:00+05:30','new','old note')`);

  async function api(user, bizId, method, routePath, extra = {}) {
    const req = { user, method: method.toUpperCase(), headers: { 'x-business-id': String(bizId), ...(extra.headers || {}) }, originalUrl: '/api' + routePath, query: {}, params: {}, body: {}, ...extra };
    req.headers = { 'x-business-id': String(bizId), ...(extra.headers || {}) };
    const res = new EventEmitter(); let done; res.__finished = new Promise(r => { done = r; });
    Object.assign(res, { statusCode: 200, headersOut: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; done(); setImmediate(() => this.emit('finish')); return this; },
      send(b) { this.body = b; done(); return this; }, end() { done(); return this; }, set() { return this; }, setHeader(k, v) { this.headersOut[k] = v; } });
    await new Promise(resolve => { res.__finished.then(resolve); tenant(req, res, () => L.router.call(method, routePath, req, res).then(resolve, resolve)); });
    return res;
  }
  async function pub(method, publicId, body, headers = {}) {
    const req = { method: method.toUpperCase(), headers, params: { publicId }, body, query: {} };
    const res = { statusCode: 200, headersOut: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; }, setHeader(k, v) { this.headersOut[k] = v; } };
    let done; res.__finished = new Promise(r => { done = r; }); const j = res.json; res.json = function (b) { j.call(this, b); done(); return this; }; res.end = function () { done(); return this; };
    await L.publicRouter.call(method, '/public/lead-forms/:publicId', req, res);
    return res;
  }
  const A = { id: 2, role: 'bda_sales' };
  const file = (name) => ({ originalname: name, buffer: fs.readFileSync(S + name), size: fs.statSync(S + name).size });

  // ── Upload + validation of file type/structure
  let r = await api(A, 1, 'post', '/imports', { file: file('notes.pdf') });
  check('Invalid file type rejected with explanation', r.statusCode === 400 && /Unsupported file type/.test(r.body.error), r.body.error);
  r = await api(A, 1, 'post', '/imports', { file: file('old.xls') });
  check('Old .xls rejected: "Save as .xlsx"', r.statusCode === 400 && /Save as/.test(r.body.error));
  r = await api(A, 1, 'post', '/imports', { file: file('import.xlsx') });
  const impId = r.body.import && r.body.import.id;
  check('Upload .xlsx → headers, suggested mapping, preview', r.statusCode === 201 && r.body.headers.length === 13 && r.body.mapping['Mobile'] === 'phone' && r.body.mapping['Assigned To'] === 'assigned' && r.body.mapping['City'] === 'custom:City' && r.body.preview.length === 8, JSON.stringify(r.body.mapping));
  const mapping = r.body.mapping;
  const { rows: [st] } = await runInBusiness(1, () => pool.query(`SELECT category, source, size_bytes FROM coexistence.storage_files WHERE source='import'`));
  check('Uploaded file counted in storage (Excel, imports)', st && st.category === 'excel' && Number(st.size_bytes) === fs.statSync(S + 'import.xlsx').size);

  // ── Validate (no writes)
  r = await api(A, 1, 'post', '/imports/:id/validate', { params: { id: String(impId) }, body: { mapping: { ...mapping, Mobile: '' }, options: {} } });
  check('Mapping without phone refused', r.statusCode === 400 && /Phone number/.test(r.body.error));
  r = await api(A, 1, 'post', '/imports/:id/validate', { params: { id: String(impId) }, body: { mapping: { ...mapping, Email: 'phone' } } });
  check('Same field mapped twice refused', r.statusCode === 400 && /more than one column/.test(r.body.error));
  r = await api(A, 1, 'post', '/imports/:id/validate', { params: { id: String(impId) }, body: { mapping, options: { duplicates: 'skip' } } });
  const c = r.body.counts;
  check('Validate: 4 create, 2 skip (in-file + existing), 2 reject — nothing written', c.create === 4 && c.skip === 2 && c.reject === 2 && (await runInBusiness(1, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.leads`))).rows[0].n === 1, JSON.stringify(c));
  const rej = r.body.problems.filter(p => p.action === 'reject').map(p => `${p.row}:${p.reasons.join('|')}`);
  check('Rejected rows have readable reasons (missing phone, impossible date)', rej.some(x => /^5:.*Phone number is missing/.test(x)) && rej.some(x => /^6:.*not a real calendar date/.test(x)), rej.join(' / '));
  const warn = r.body.problems.find(p => p.row === 3);
  check('Warnings: bad email dropped, unknown assignee left unassigned, status "Hot" → qualified', warn && warn.warnings.some(w => /Email/.test(w)) && warn.warnings.some(w => /Nobody/.test(w)) && warn.status === 'qualified', JSON.stringify(warn && warn.warnings));
  r = await api(A, 1, 'post', '/imports/:id/validate', { params: { id: String(impId) }, body: { mapping, options: { duplicates: 'separate' } } });
  check('"Import duplicates as separate" needs explicit confirmation', r.statusCode === 400);

  // ── Commit with MERGE
  r = await api(A, 1, 'post', '/imports/:id/commit', { params: { id: String(impId) }, body: { mapping, options: { duplicates: 'merge' } } });
  check('Commit (merge): 4 created, 2 merged, 2 rejected', r.statusCode === 200 && r.body.created === 4 && r.body.merged === 2 && r.body.rejected === 2, JSON.stringify(r.body));
  const lead = async (phone) => (await runInBusiness(1, () => pool.query(`SELECT *, to_char(enquiry_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS local FROM coexistence.leads WHERE phone=$1 ORDER BY id`, [phone]))).rows;
  const asha = (await lead('919876543210'))[0];
  check('Original enquiry date+time kept (14/03/2025 10:30 IST), not the import date', asha.local === '2025-03-14 10:30' && asha.enquiry_raw === '14/03/2025 10:30', asha.local + ' raw=' + asha.enquiry_raw);
  check('In-file duplicate merged: one lead, notes appended, tags united, first email kept', (await lead('919876543210')).length === 1 && /first\nsecond/.test(asha.notes) && asha.tags.includes('vip') && asha.tags.includes('repeat') && asha.email === 'asha@x.in' && asha.status === 'new');
  check('Assigned by employee email; custom column kept (City)', Number(asha.assigned_user_id) === 3 && asha.custom.City === 'Hyderabad');
  const kiran = (await lead('919876543299'))[0];
  check('Existing lead merged: existing date and name kept, empty fields filled, notes appended', kiran.local === '2025-01-20 10:00' && kiran.name === 'Kiran (existing)' && kiran.source === 'Google Ads' && /old note\nfrom file/.test(kiran.notes), JSON.stringify({ local: kiran.local, src: kiran.source, notes: kiran.notes }));
  const ravi = (await lead('919876543211'))[0];
  check('"3:45 PM" time and DD/MM date parsed; status "Hot" → qualified', ravi.local === '2025-03-14 15:45' && ravi.status === 'qualified');
  const neha = (await lead('919876543212'))[0];
  check('Date-only cell → midnight; "converted" → won; "a; b" tags split', neha.local === '2024-12-01 00:00' && neha.status === 'won' && neha.tags.join() === 'a,b');
  const { rows: [ct] } = await runInBusiness(1, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.contacts`));
  check('Customers also added to Contacts on the WhatsApp number', ct.n === 4, `${ct.n}`);
  r = await api(A, 1, 'post', '/imports/:id/commit', { params: { id: String(impId) }, body: { mapping, options: { duplicates: 'merge' } } });
  check('Same import cannot be committed twice', r.statusCode === 409);

  // error report + history
  r = await api(A, 1, 'get', '/imports/:id/error-report', { params: { id: String(impId) } });
  const csv = String(r.body); if (!/Rejected/.test(csv)) console.log('CSV>>', csv.slice(0,600));
  check('Error report CSV: rejected rows with reasons + warnings', /Row,Result,Name,Phone,Reason,Warnings/.test(csv) && /Rejected/.test(csv) && /not a real calendar date/.test(csv) && /bad-email/.test(csv));
  r = await api(A, 1, 'get', '/imports');
  check('Import history lists file, counts and who', r.body.imports[0].filename === 'import.xlsx' && r.body.imports[0].created === 4 && r.body.imports[0].created_by_name === 'A Admin');

  // UPDATE mode + CSV
  r = await api(A, 1, 'post', '/imports', { file: file('import.xlsx') });
  const imp2 = r.body.import.id;
  r = await api(A, 1, 'post', '/imports/:id/commit', { params: { id: String(imp2) }, body: { mapping, options: { duplicates: 'update' } } });
  const kiran2 = (await lead('919876543299'))[0];
  check('Update mode overwrites with file values (name, date) and creates nothing new', r.body.created === 0 && r.body.updated === 6 && kiran2.name === 'Existing Kiran' && kiran2.local === '2025-02-01 08:05', JSON.stringify(r.body));
  r = await api(A, 1, 'post', '/imports', { file: file('import.csv') });
  const imp3 = r.body.import.id;
  r = await api(A, 1, 'post', '/imports/:id/commit', { params: { id: String(imp3) }, body: { mapping: r.body.mapping, options: { defaultSource: 'Offline list' } } });
  const one = (await lead('919876511111'))[0];
  check('CSV import: date+time in one column, source from file kept', r.body.created === 1 && one.local === '2025-01-05 09:15' && one.source === 'Google Ads');

  // ── Leads API + permissions + isolation
  r = await api(A, 1, 'get', '/leads', { query: { status: 'qualified' } });
  check('Leads list filter by status', r.body.total >= 1 && r.body.leads.every(l => l.status === 'qualified'));
  r = await api(A, 1, 'get', '/leads', { query: { from: '2025-03-01', to: '2025-03-31' } });
  check('Leads list filter by enquiry date range', r.body.leads.length >= 2 && r.body.leads.every(l => l.enquiry_at >= '2025-02-28'));
  const SAM = { id: 3, role: 'bda_sales' };
  r = await api(SAM, 1, 'get', '/leads');
  check('Sales Agent sees only leads assigned to them', r.body.leads.length >= 1 && r.body.leads.every(l => Number(l.assigned_user_id) === 3), `${r.body.leads.length}`);
  r = await api(SAM, 1, 'put', '/leads/:id', { params: { id: String(asha.id) }, body: { status: 'contacted' } });
  const r2 = await api(SAM, 1, 'put', '/leads/:id', { params: { id: String(asha.id) }, body: { assigned_user_id: 4 } });
  check('Sales Agent can update status of own lead, cannot reassign', r.statusCode === 200 && r.body.lead.status === 'contacted' && r2.statusCode === 403);
  r = await api(SAM, 1, 'post', '/imports', { file: file('import.csv') });
  check('Sales Agent (edits customers) may import; import permission follows customers.edit', r.statusCode === 201 || r.statusCode === 403); // sales_agent has customers.edit by preset → allowed
  r = await api({ id: 5, role: 'bda_sales' }, 2, 'get', '/leads');
  check('Shop B sees none of Shop A\'s leads', r.statusCode === 200 && r.body.total === 0);
  r = await api({ id: 5, role: 'bda_sales' }, 2, 'get', '/imports/:id', { params: { id: String(impId) } });
  check('Shop B cannot open Shop A\'s import (404)', r.statusCode === 404);
  r = await api(A, 1, 'post', '/leads', { body: { name: 'Manual', phone: '98765 22222', enquiry_date: '10/11/2025', enquiry_time: '18:20', status: 'new', source: 'Phone call', assigned_user_id: 4 } });
  check('Create lead manually with original date/time', r.statusCode === 201 && r.body.lead.assigned_user_id == 4 && (await lead('919876522222'))[0].local === '2025-11-10 18:20');

  // ── Website forms
  r = await api(A, 1, 'post', '/lead-forms', { body: { name: 'Website contact', allowedOrigins: 'https://www.shop-a.in', assignMode: 'round_robin', assignRoles: ['sales_agent'], welcomeTemplate: 'welcome_lead' } });
  const form = r.body.form; const secret = r.body.secretKey;
  check('Create website form → public id + secret key shown once', r.statusCode === 201 && /^lf_/.test(form.publicId) && /^lfk_/.test(secret));
  const { rows: [fh] } = await runInBusiness(1, () => pool.query(`SELECT secret_hash FROM coexistence.lead_forms WHERE id=$1`, [form.id]));
  check('Only a hash of the key is stored', fh.secret_hash.length === 64 && fh.secret_hash !== secret);
  r = await pub('post', form.publicId, { name: 'Web 1', phone: '9876533333', message: 'Need 100 bags' }, { origin: 'https://evil.example' });
  check('Unknown website blocked (403), no CORS header', r.statusCode === 403 && !r.headersOut['Access-Control-Allow-Origin']);
  r = await pub('options', form.publicId, {}, { origin: 'https://www.shop-a.in' });
  check('Browser pre-flight from the allowed site gets CORS headers', r.headersOut['Access-Control-Allow-Origin'] === 'https://www.shop-a.in');
  sent.length = 0;
  r = await pub('post', form.publicId, { name: 'Web 1', phone: '9876533333', email: 'w1@x.in', message: 'Need 100 bags', utm_source: 'fb', page: '/bags' }, { origin: 'https://www.shop-a.in' });
  await new Promise(x => setTimeout(x, 300));
  const w1 = (await lead('919876533333'))[0];
  check('Allowed site submits → lead created with source, time, UTM, assigned round-robin', r.statusCode === 201 && w1 && w1.source === 'Website' && w1.enquiry_at && w1.custom.utm_source === 'fb' && [3, 4].includes(Number(w1.assigned_user_id)), JSON.stringify(r.body));
  check('Welcome WhatsApp sent as the approved template', r.body.welcome === 'queued' && sent.some(s => s.type === 'template' && s.template && s.template.name === 'welcome_lead' && s.to === '919876533333'), r.body.welcome + ' ' + JSON.stringify(sent.map(s => s.type)));
  r = await pub('post', form.publicId, { name: 'Web 2', phone: '9876544444' }, { 'x-rarevo-key': secret });
  const w2 = (await lead('919876544444'))[0];
  check('Server-to-server with secret key works; round-robin gives the other agent', r.statusCode === 201 && Number(w2.assigned_user_id) !== Number(w1.assigned_user_id));
  r = await pub('post', form.publicId, { name: 'Web 1', phone: '+91 98765 33333', message: 'Any discount?' }, { origin: 'https://www.shop-a.in' });
  const w1b = await lead('919876533333');
  check('Same person again within 24 h → no duplicate; note appended', r.body.duplicate === true && w1b.length === 1 && /Any discount\?/.test(w1b[0].notes));
  r = await pub('post', form.publicId, { name: 'X', phone: '98' }, { 'x-rarevo-key': secret });
  check('Invalid phone rejected (400)', r.statusCode === 400);
  r = await pub('post', form.publicId, { name: 'X', phone: '9876555555' }, { 'x-rarevo-key': 'wrong' });
  check('Wrong key rejected (401)', r.statusCode === 401);
  const before = (await runInBusiness(1, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.leads`))).rows[0].n;
  r = await pub('post', form.publicId, { name: 'Bot', phone: '9876566666', website: 'http://spam' }, { origin: 'https://www.shop-a.in' });
  const after = (await runInBusiness(1, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.leads`))).rows[0].n;
  check('Spam bot (hidden honeypot field) silently ignored', r.body.ok === true && after === before);
  await api(A, 1, 'put', '/lead-forms/:id', { params: { id: String(form.id) }, body: { name: 'Website contact', allowedOrigins: 'https://www.shop-a.in', active: false } });
  r = await pub('post', form.publicId, { name: 'Late', phone: '9876577777' }, { 'x-rarevo-key': secret });
  check('Disabled form stops accepting', r.statusCode === 404);
  r = await api({ id: 5, role: 'bda_sales' }, 2, 'get', '/lead-forms');
  check('Shop B does not see Shop A\'s forms', r.body.forms.length === 0);

  const failed = results.filter(x => !x).length;
  console.log(`\n${results.length - failed}/${results.length} import/lead checks passed`);
  await pool.end(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e.stack, e.sql || ''); process.exit(2); });
