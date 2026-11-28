// v29: notifications + e-mail, stored error log, usage warnings, customer profile, background exports,
// broadcast retry, security (origin check, upload guard). Real Postgres + a fake SMTP server.
const path = require('path'); const net = require('net'); const { EventEmitter } = require('events');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key'; process.env.NODE_ENV = 'test'; process.env.ERROR_LOG_THROTTLE_MS = '0';
process.env.APP_URL = 'https://chat.rarevo.in';
const Module = require('module'); const origResolve = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return origResolve.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return path.join(__dirname, 'stub.js'); throw e; } };
const R = (p) => require(path.join(B, 'src', p));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ── fake SMTP server: records every message; AUTH PLAIN; can be told to reject ─────────────
const mails = []; let smtpReject = false; let lastAuth = null;
const smtp = net.createServer(sock => {
  let data = false, buf = '', cur = null;
  sock.write('220 fake.smtp ESMTP\r\n');
  sock.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) {
        if (line === '.') { data = false; mails.push(cur); sock.write('250 OK queued as abc@fake\r\n'); }
        else cur.raw += line.replace(/^\.\./, '.') + '\n';
        continue;
      }
      const up = line.toUpperCase();
      if (up.startsWith('EHLO')) sock.write('250-fake.smtp\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 10000000\r\n');
      else if (up.startsWith('AUTH PLAIN')) { lastAuth = Buffer.from(line.slice(11), 'base64').toString(); sock.write('235 ok\r\n'); }
      else if (up.startsWith('MAIL FROM')) { cur = { from: line.slice(10), to: [], raw: '' }; sock.write(smtpReject ? '550 sender rejected\r\n' : '250 ok\r\n'); }
      else if (up.startsWith('RCPT TO')) { cur.to.push(line.match(/<([^>]+)>/)[1]); sock.write('250 ok\r\n'); }
      else if (up === 'DATA') { data = true; sock.write('354 go\r\n'); }
      else if (up === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 ok\r\n');
    }
  });
  sock.on('error', () => {});
});
const decodeBody = (raw) => { const p = raw.split('\n\n'); return Buffer.from(p.slice(1).join('').replace(/\s/g, ''), 'base64').toString('utf8'); };

const sent = [];
global.fetch = async (url, opts = {}) => { const body = opts.body ? JSON.parse(opts.body) : {}; if (/\/messages$/.test(url)) sent.push(body);
  const out = { messages: [{ id: 'wamid.R' + sent.length }] };
  return { ok: true, status: 200, headers: new Map(), json: async () => out, text: async () => JSON.stringify(out) }; };

(async () => {
  await new Promise(r => smtp.listen(0, '127.0.0.1', r));
  const SMTP_PORT = smtp.address().port;
  const pool = R('db.js'); const { runMigrations } = R('db/migrate.js'); const { tenantMiddleware, runInBusiness, runAsPlatform } = R('tenant.js');
  const { encrypt } = R('util/crypto.js');
  const tenant = tenantMiddleware(); R('queue/sendQueue.js').startSendWorker();
  await runMigrations(pool);
  const { rows: [mg] } = await pool.query(`SELECT COUNT(*)::int n FROM coexistence.schema_migrations`);
  check('Migration 071 applies (72 migrations)', mg.n >= 72, String(mg.n));
  const q = (s, p) => pool.query(s, p);
  await q(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES
    (1,'super','super@rarevo.in','x','admin','Super'),(2,'asha@a.in','asha@a.in','x','bda_sales','Asha'),(3,'sam@a.in','sam@a.in','x','bda_sales','Sam'),
    (4,'tina@a.in','tina@a.in','x','bda_sales','Tina'),(5,'b@b.in','b@b.in','x','bda_sales','Bina'),(6,'noemail','','x','bda_sales','NoMail') ON CONFLICT (id) DO NOTHING`);
  await q(`INSERT INTO coexistence.businesses (id,name,slug,status,timezone) VALUES (1,'Shop A','shop-a','active','Asia/Kolkata'),(2,'Shop B','shop-b','active','Asia/Kolkata')
           ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,status=EXCLUDED.status`);
  await q(`INSERT INTO coexistence.business_members (business_id,user_id,role) VALUES (1,2,'business_admin'),(1,3,'sales_agent'),(1,4,'sales_agent'),(2,5,'business_admin'),(1,6,'support_agent')`);
  await q(`INSERT INTO coexistence.whatsapp_accounts (id, business_id, display_name, display_phone_number, phone_number_id, waba_id, access_token_encrypted, is_default, is_active) VALUES (1,1,'A','919000000001','PA','W',$1,TRUE,TRUE)`, [encrypt('T')]);

  async function call(router, user, bizId, method, routePath, extra = {}) {
    const req = { user, method: method.toUpperCase(), headers: { 'x-business-id': String(bizId) }, originalUrl: '/api' + routePath, query: {}, params: {}, body: {}, ip: '10.0.0.9', ...extra };
    const res = new EventEmitter(); let done; res.__finished = new Promise(r => { done = r; });
    Object.assign(res, { statusCode: 200, headersOut: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; done(); setImmediate(() => this.emit('finish')); return this; },
      send(b) { this.body = b; done(); return this; }, end() { done(); return this; }, set() { return this; }, setHeader(k, v) { this.headersOut[k] = v; } });
    await new Promise(resolve => { res.__finished.then(resolve); const go = () => router.call(method, routePath, req, res).then(resolve, resolve); extra.__platform ? runAsPlatform(go) : tenant(req, res, go); });
    return res;
  }
  const A = { id: 2, role: 'bda_sales' }, SAM = { id: 3, role: 'bda_sales' }, TINA = { id: 4, role: 'bda_sales' }, SUP = { id: 1, role: 'admin' }, BB = { id: 5, role: 'bda_sales' };

  // ── 1. Mailer ─────────────────────────────────────────────────────────
  const mailer = R('util/mailer.js');
  let r = await mailer.sendMail({ to: 'x@y.in', subject: 's', text: 't' });
  check('E-mail without SMTP settings: not sent, says why (no fake success)', !r.ok && r.skipped && /not configured/.test(r.error));
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_USER: 'alerts@rarevo.in', SMTP_PASS: 'Secr3t!', SMTP_FROM: 'Rarevo <alerts@rarevo.in>', SMTP_STARTTLS: 'false' });
  r = await mailer.sendMail({ to: ['asha@a.in', 'not-an-email'], subject: 'Hello ₹ Diwali\r\nBcc: evil@x.com', text: 'Line 1\n.\nLine 3' });
  const m0 = mails[0] || { raw: '' };
  check('SMTP send: auth, sender, only valid recipients, UTF-8 subject, header injection removed, dot-stuffing',
    r.ok && lastAuth === '\0alerts@rarevo.in\0Secr3t!' && m0.from === '<alerts@rarevo.in>' && JSON.stringify(m0.to) === '["asha@a.in"]' && /Subject: =\?UTF-8\?B\?/.test(m0.raw) && !/^Bcc:/m.test(m0.raw) && decodeBody(m0.raw).includes('Line 1\n.\nLine 3'),
    JSON.stringify({ r, to: m0.to }));
  smtpReject = true; r = await mailer.sendMail({ to: 'asha@a.in', subject: 's', text: 't' }); smtpReject = false;
  check('SMTP refusal reported with the server reason (password never in the error)', !r.ok && /550 sender rejected/.test(r.error) && !/Secr3t/.test(r.error), r.error);

  // ── 2. Notifications ──────────────────────────────────────────────────
  const N = R('services/notifications.js');
  mails.length = 0;
  r = await runInBusiness(1, () => N.notify({ businessId: 1, roles: N.ADMIN_ROLES, superAdmins: true, kind: 'storage', severity: 'warning', title: 'Storage 85% used', body: 'x', link: 'business-storage', dedupeKey: 'test:1' }));
  check('Notify admins + Super Admin: 2 in-app, 2 e-mails', r.created === 2 && r.emailed === 2 && mails.length === 2 && mails.some(m => m.to[0] === 'super@rarevo.in'), JSON.stringify(r));
  check('E-mail has business name and a link to the page', /Business: Shop A/.test(decodeBody(mails[0].raw)) && /https:\/\/chat\.rarevo\.in\/#\/business-storage/.test(decodeBody(mails[0].raw)));
  r = await runInBusiness(1, () => N.notify({ businessId: 1, roles: N.ADMIN_ROLES, superAdmins: true, kind: 'storage', title: 'again', dedupeKey: 'test:1' }));
  check('Same alert (dedupe key) is not repeated', r.created === 0);
  await q(`UPDATE coexistence.forgecrm_users SET email_notifications = FALSE WHERE id = 2`);
  mails.length = 0;
  r = await N.notify({ businessId: 1, userIds: [2, 6], kind: 'x', title: 'Pref test' });
  check('E-mail off / no address → in-app only', r.created === 2 && mails.length === 0);
  await q(`UPDATE coexistence.forgecrm_users SET email_notifications = TRUE WHERE id = 2`);
  const NR = R('routes/notifications.js').router;
  let res = await call(NR, A, 0, 'get', '/notifications', { __platform: true });
  check('Notification list: own items only, unread count, business name', res.body.unread === 2 && res.body.items.length === 2 && res.body.items.every(i => i.business_name === 'Shop A'), JSON.stringify(res.body).slice(0, 200));
  res = await call(NR, A, 0, 'post', '/notifications/read', { __platform: true, body: { ids: [res.body.items[0].id] } });
  res = await call(NR, A, 0, 'get', '/notifications', { __platform: true, query: { unread: '1' } });
  check('Mark one read → 1 unread left', res.body.unread === 1 && res.body.items.length === 1);
  res = await call(NR, BB, 0, 'post', '/notifications/read', { __platform: true, body: { all: true } });
  res = await call(NR, A, 0, 'get', '/notifications', { __platform: true });
  check("Another person's 'mark all read' does not touch mine", res.body.unread === 1);
  res = await call(NR, A, 0, 'put', '/me/notification-settings', { __platform: true, body: { email: false } });
  res = await call(NR, A, 0, 'get', '/me/notification-settings', { __platform: true });
  check('E-mail preference saved; SMTP shown as configured', res.body.email === false && res.body.emailConfigured === true);
  await call(NR, A, 0, 'put', '/me/notification-settings', { __platform: true, body: { email: true } });
  mails.length = 0;
  res = await call(NR, A, 0, 'post', '/notifications/test-email', { __platform: true });
  check('Test e-mail really sent', res.statusCode === 200 && mails.length === 1 && mails[0].to[0] === 'asha@a.in');

  // ── 3. Lead assignment notifications ──────────────────────────────────
  const LR = R('routes/leads.js').router;
  mails.length = 0;
  res = await call(LR, A, 1, 'post', '/leads', { body: { name: 'Ravi', phone: '9876500001', source: 'Walk-in', product: 'Tote', assigned_user_id: 3 } });
  await sleep(300);
  let { rows: ns } = await q(`SELECT title, body, link FROM coexistence.notifications WHERE user_id = 3 AND kind = 'lead_assigned'`);
  check('Lead created for Sam → Sam notified (title, phone, product, link to customer)', res.statusCode === 201 && ns.length === 1 && /Ravi/.test(ns[0].title) && /919876500001/.test(ns[0].body) && ns[0].link === 'customer/919876500001' && mails.some(m => m.to[0] === 'sam@a.in'), JSON.stringify(ns));
  const leadId = res.body.lead.id;
  await call(LR, A, 1, 'put', '/leads/:id', { params: { id: String(leadId) }, body: { assigned_user_id: 4 } });
  await sleep(300);
  ({ rows: ns } = await q(`SELECT title FROM coexistence.notifications WHERE user_id = 4 AND kind = 'lead_assigned'`));
  check('Reassigned to Tina → Tina notified', ns.length === 1 && /Ravi/.test(ns[0].title));
  res = await call(LR, SAM, 1, 'post', '/leads', { body: { name: 'Own', phone: '9876500002' } });
  await sleep(200);
  ({ rows: ns } = await q(`SELECT 1 FROM coexistence.notifications WHERE user_id = 3 AND title LIKE '%Own%'`));
  check('Adding a lead for yourself does not notify you', res.statusCode === 201 && ns.length === 0);

  // ── 4. Usage + storage warnings ───────────────────────────────────────
  const U = R('services/usageAlerts.js');
  await q(`UPDATE coexistence.businesses SET daily_message_limit = 10, monthly_message_limit = 1000 WHERE id = 1`);
  const ins = (n) => q(`INSERT INTO coexistence.chat_history (business_id, message_id, wa_number, contact_number, direction, message_type, message_body, status, timestamp)
                        SELECT 1, 'u' || g || '-' || random(), '919000000001', '9198', 'outgoing', 'text', 'x', 'sent', NOW() FROM generate_series(1, $1) g`, [n]);
  await ins(7);
  let u = await runInBusiness(1, () => U.messageUsage(1));
  check('Usage numbers: 7 of 10 today (70%), series of 30 days with today = 7', u.daily.used === 7 && u.daily.pct === 70 && u.series.length === 30 && u.series[29].sent === 7, JSON.stringify(u.daily));
  let a = await runInBusiness(1, () => U.checkAll(1));
  check('70% → one alert (daily:70)', JSON.stringify(a.usage) === '["daily:70"]', JSON.stringify(a));
  a = await runInBusiness(1, () => U.checkAll(1));
  check('Checking again → no repeat', a.usage.length === 0);
  await ins(3);
  a = await runInBusiness(1, () => U.checkAll(1));
  ({ rows: ns } = await q(`SELECT severity, title, body FROM coexistence.notifications WHERE kind = 'usage' AND user_id = 2 ORDER BY id`));
  check('Jump to 100% → one "limit reached" alert (skips 85/95 noise), critical, explains the block', JSON.stringify(a.usage) === '["daily:100"]' && ns.length === 2 && ns[1].severity === 'critical' && /reached/.test(ns[1].title) && /blocked until tomorrow/.test(ns[1].body), JSON.stringify(ns));
  await q(`UPDATE coexistence.businesses SET storage_limit_bytes = 1000 WHERE id = 1`);
  await q(`INSERT INTO coexistence.storage_files (business_id,source,source_ref,category,filename,size_bytes) VALUES (1,'media_library','s1','image','a.jpg',920)`);
  a = await runInBusiness(1, () => U.checkAll(1));
  ({ rows: ns } = await q(`SELECT title FROM coexistence.notifications WHERE kind = 'storage' AND user_id = 2 AND dedupe_key LIKE 'storage:%'`));
  check('Storage 92% → warning to admins', a.storage === 'critical' && ns.length === 1 && /92/.test(ns[0].title), JSON.stringify({ a, ns }));
  res = await call(R('routes/usage.js').router, A, 1, 'get', '/usage/messages');
  check('GET /usage/messages for the business page', res.statusCode === 200 && res.body.daily.used === 10 && res.body.monthly.limit === 1000);
  res = await call(R('routes/usage.js').router, BB, 2, 'get', '/usage/messages');
  check('Shop B usage does not include Shop A messages', res.body.daily.used === 0);

  // ── 5. Error log ──────────────────────────────────────────────────────
  const EL = R('services/errorLog.js'); EL.installConsoleCapture();
  const origCE = console.error;
  await runInBusiness(1, async () => { console.error('[webhook] processing failed for message 12345: boom'); });
  await runInBusiness(1, async () => { console.error('[webhook] processing failed for message 67890: boom'); });
  await sleep(400);
  let { rows: er } = await q(`SELECT business_id, source, message, count FROM coexistence.system_error_logs WHERE source = 'webhook'`);
  check('"[webhook] …" errors stored for the business, same problem counted (×2)', er.length === 1 && Number(er[0].business_id) === 1 && er[0].count === 2, JSON.stringify(er));
  await runInBusiness(1, async () => { console.error('[webhook] token problem', 'Bearer EAAsecretsecretsecretsecret99'); });
  await sleep(300);
  ({ rows: er } = await q(`SELECT message FROM coexistence.system_error_logs WHERE message LIKE '%token problem%'`));
  check('Secrets masked before storing', er.length === 1 && !/EAAsecret/.test(er[0].message) && /\*\*\*/.test(er[0].message), er[0] && er[0].message);
  console.error('[scheduler] platform-wide failure');
  await sleep(300);
  res = await call(R('routes/health.js').router, SUP, 0, 'get', '/health/platform-errors', { __platform: true });
  check('Platform errors (no business) visible to Super Admin only', res.body.items.some(i => /platform-wide/.test(i.message)) && (await call(R('routes/health.js').router, A, 0, 'get', '/health/platform-errors', { __platform: true })).statusCode === 403);
  // 5xx capture
  const fakeReq = { method: 'POST', originalUrl: '/api/leads?x=1', user: { id: 2 } }; const fakeRes = { statusCode: 500, json: (b) => b };
  await runInBusiness(1, async () => { EL.captureServerErrors(fakeReq, fakeRes, () => {}); fakeRes.json({ error: 'Failed to save lead' }); });
  await sleep(300);
  ({ rows: er } = await q(`SELECT message FROM coexistence.system_error_logs WHERE source = 'api'`));
  check('Server 5xx answers stored with method + path', er.some(e => e.message === 'POST /api/leads → 500 Failed to save lead'), JSON.stringify(er));
  const HI = R('services/healthIssues.js');
  // follow-up failure row
  await q(`INSERT INTO coexistence.follow_up_sequences (id,business_id,name,steps) VALUES (1,1,'Nurture','[{"text":"hi"}]')`);
  await q(`INSERT INTO coexistence.follow_up_enrollments (business_id,sequence_id,phone,status,history,stop_reason) VALUES (1,1,'919812','failed','[{"step":0,"result":"failed","error":"Template \\"x\\" is not approved"}]','no step could be sent')`);
  let items = await HI.listIssues(1, { status: 'open' });
  const sys = items.filter(i => i.source === 'system'), fu = items.filter(i => i.source === 'follow_up');
  check('Health & Errors lists App errors (with count) and Follow-up failures with their reason + fix', sys.length >= 3 && sys.some(i => /×2/.test(i.title)) && fu.length === 1 && /not approved/.test(fu[0].detail) && /approved template/.test(fu[0].suggestion), JSON.stringify(fu));
  items = await HI.listIssues(1, { status: 'open', q: 'token problem' });
  check('Search in errors', items.length === 1);
  const wh = sys.find(i => /×2/.test(i.title));
  await HI.setSolved(1, 'system', wh.sourceId, true, 2, 'fixed');
  check('Mark solved → hidden from open', !(await HI.listIssues(1, { status: 'open' })).some(i => i.sourceId === wh.sourceId));
  await runInBusiness(1, async () => { console.error('[webhook] processing failed for message 11111: boom'); }); await sleep(300);
  check('Same problem happens again → open again (×3)', (await HI.listIssues(1, { status: 'open' })).some(i => i.source === 'system' && /×3/.test(i.title)));
  check('Shop B sees none of Shop A errors', (await HI.listIssues(2, { status: 'all' })).length === 0);

  // ── 6. Customer profile ───────────────────────────────────────────────
  const CR = R('routes/customers.js').router;
  await q(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, name, assigned_user_id, tags) VALUES (1,'919000000001','919876500001','Ravi K',4,'["vip"]') ON CONFLICT (wa_number, contact_number) DO UPDATE SET name=EXCLUDED.name, assigned_user_id=EXCLUDED.assigned_user_id, tags=EXCLUDED.tags`);
  await q(`INSERT INTO coexistence.chat_history (business_id, message_id, wa_number, contact_number, direction, message_type, message_body, status, timestamp) VALUES
    (1,'c1','919000000001','919876500001','incoming','text','Need 50 bags','received',NOW() - interval '2 hours'),(1,'c2','919000000001','919876500001','outgoing','text','Sure!','read',NOW() - interval '1 hour')`);
  await q(`INSERT INTO coexistence.follow_up_enrollments (business_id,sequence_id,phone,status) VALUES (1,1,'919876500001','active')`);
  await q(`INSERT INTO coexistence.chatbots (id,business_id,name,status,trigger_type,config) VALUES (1,1,'Welcome','active','newContact','{}') ON CONFLICT DO NOTHING`);
  await q(`INSERT INTO coexistence.automation_executions (business_id,automation_id,status,contact_number,trigger_type) VALUES (1,1,'success','919876500001','newContact')`);
  res = await call(CR, A, 1, 'post', '/customers/:phone/notes', { params: { phone: '9876500001' }, body: { body: 'Wants delivery by Friday' } });
  check('Add a note (10-digit number normalised)', res.statusCode === 201);
  const noteId = res.body.note.id;
  res = await call(CR, A, 1, 'get', '/customers/:phone', { params: { phone: '+91 98765 00001' } });
  const cu = res.body;
  check('Customer profile: name, tags, assignee, 1 lead, 2 messages, 24h window open, follow-up, automation run, note',
    res.statusCode === 200 && cu.name === 'Ravi K' && cu.contact.tags[0] === 'vip' && cu.contact.assignedName === 'Tina' && cu.leads.length === 1 && cu.messages.length === 2 &&
    cu.stats.received === 1 && cu.stats.sent === 1 && cu.stats.within24h === true && cu.followUps.length === 1 && cu.automationRuns.length === 1 && cu.notes[0].body === 'Wants delivery by Friday', JSON.stringify(cu).slice(0, 300));
  res = await call(CR, SAM, 1, 'get', '/customers/:phone', { params: { phone: '919876500001' } });
  check("Sales Agent cannot open someone else's customer (403)", res.statusCode === 403);
  res = await call(CR, TINA, 1, 'get', '/customers/:phone', { params: { phone: '919876500001' } });
  check('Assigned Sales Agent can', res.statusCode === 200);
  res = await call(CR, TINA, 1, 'delete', '/customers/:phone/notes/:id', { params: { phone: '919876500001', id: String(noteId) } });
  check("Cannot delete another person's note", res.statusCode === 403);
  res = await call(CR, BB, 2, 'get', '/customers/:phone', { params: { phone: '919876500001' } });
  check('Shop B: customer not found (404)', res.statusCode === 404);
  res = await call(CR, A, 1, 'get', '/customers/:phone', { params: { phone: 'abc' } });
  check('Invalid number → 400', res.statusCode === 400);

  // ── 7. Background exports ─────────────────────────────────────────────
  const XR = R('routes/exports.js');
  const waits = [];
  res = await call(XR.router, A, 1, 'post', '/exports', { body: { kind: 'records', format: 'csv', params: { range: 'all', tz: 'Asia/Kolkata' } }, __awaitJobs: waits });
  check('Start background export → 202 queued', res.statusCode === 202 && res.body.job.status === 'queued', JSON.stringify(res.body));
  const jobId = res.body.job.id;
  await Promise.all(waits); await sleep(300);
  res = await call(XR.router, A, 1, 'get', '/exports/:id', { params: { id: String(jobId) } });
  const job = res.body.job;
  check('Export finished: 100%, rows counted, file size, filename', job.status === 'done' && job.progress === 100 && job.rows === 2 && job.sizeBytes > 50 && /\.csv$/.test(job.filename), JSON.stringify(job));
  res = await call(XR.router, A, 1, 'get', '/exports/:id/download', { params: { id: String(jobId) } });
  const csv = Buffer.isBuffer(res.body) ? res.body.toString('utf8') : String(res.body);
  check('Download = the same CSV the direct export makes (header + customers)', /Customer ID,Customer Name,WhatsApp Number/.test(csv) && csv.includes('Ravi K'), csv.slice(0, 120));
  ({ rows: ns } = await q(`SELECT title FROM coexistence.notifications WHERE user_id = 2 AND kind = 'export'`));
  check('"Export ready" notification', ns.length === 1 && /ready/.test(ns[0].title));
  const { rows: [sf] } = await q(`SELECT size_bytes FROM coexistence.storage_files WHERE source = 'export' AND source_ref = $1`, [String(jobId)]);
  check('Export file counted in storage', sf && Number(sf.size_bytes) === job.sizeBytes);
  waits.length = 0;
  res = await call(XR.router, A, 1, 'post', '/exports', { body: { kind: 'report', format: 'csv', params: { from: '2020-01-01', to: '2020-01-10' } }, __awaitJobs: waits });
  await Promise.all(waits); await sleep(200);
  res = await call(XR.router, A, 1, 'get', '/exports/:id', { params: { id: String(res.body.job.id) } });
  check('Report export as a background job', res.body.job.status === 'done' && /report-2020-01-01-to-2020-01-10\.csv/.test(res.body.job.filename), JSON.stringify(res.body.job));
  waits.length = 0;
  res = await call(XR.router, A, 1, 'post', '/exports', { body: { kind: 'report', format: 'csv', params: { from: '2020-01-10', to: '2020-01-01' } }, __awaitJobs: waits });
  await Promise.all(waits); await sleep(200);
  res = await call(XR.router, A, 1, 'get', '/exports/:id', { params: { id: String(res.body.job.id) } });
  check('A failing export is marked failed with the reason', res.body.job.status === 'failed' && /before/.test(res.body.job.error), JSON.stringify(res.body.job));
  res = await call(XR.router, SAM, 1, 'post', '/exports', { body: { kind: 'records', format: 'csv' } });
  check('No export permission → 403', res.statusCode === 403);
  res = await call(XR.router, SAM, 1, 'get', '/exports');
  check("History: members see only their own exports", res.statusCode === 200 && res.body.jobs.length === 0);
  res = await call(XR.router, SAM, 1, 'get', '/exports/:id/download', { params: { id: String(jobId) } });
  check("Cannot download someone else's export", res.statusCode === 404);
  res = await call(XR.router, A, 1, 'get', '/exports');
  check('Business Admin sees the history (3 jobs)', res.body.jobs.length === 3);
  await q(`UPDATE coexistence.export_jobs SET expires_at = NOW() - interval '1 minute' WHERE id = $1`, [jobId]);
  const expired = await runInBusiness(1, () => XR.expireOld());
  res = await call(XR.router, A, 1, 'get', '/exports/:id/download', { params: { id: String(jobId) } });
  const { rows: sf2 } = await q(`SELECT 1 FROM coexistence.storage_files WHERE source = 'export' AND source_ref = $1`, [String(jobId)]);
  check('Expired file removed (410), storage freed, history kept', expired === 1 && res.statusCode === 410 && sf2.length === 0);
  await q(`INSERT INTO coexistence.export_jobs (business_id, kind, status) VALUES (1,'records','running')`);
  const interrupted = await XR.failInterrupted();
  check('Server restart: running export marked failed with a reason', interrupted === 1);
  res = await call(XR.router, BB, 2, 'get', '/exports');
  check('Shop B sees no Shop A exports', res.body.jobs.length === 0);

  // ── 8. Broadcast retry ────────────────────────────────────────────────
  await q(`UPDATE coexistence.businesses SET daily_message_limit = NULL, monthly_message_limit = NULL WHERE id = 1`);
  const BR = R('routes/broadcasts.js').router;
  await q(`INSERT INTO coexistence.broadcasts (id,business_id,name,from_number,recipient_numbers,status,message_type,body) VALUES (1,1,'Offer','919000000001','["919800000001","919800000002","919800000003","919800000004"]','SENT','text','Big sale today')`);
  await q(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, opted_out) VALUES (1,'919000000001','919800000003',TRUE)`);
  await q(`INSERT INTO coexistence.broadcast_logs (id,business_id,broadcast_id,action,sent_to,status,error_message,sent_at) VALUES
    (101,1,1,'BROADCAST','919800000001','read',NULL,NOW()),(102,1,1,'BROADCAST','919800000002','failed','(#131000) Something went wrong',NOW()),
    (103,1,1,'BROADCAST','919800000003','failed','(#131000) temporary',NOW()),(104,1,1,'BROADCAST','919800000004','failed','(#131050) User stopped marketing messages',NOW())`);
  await q(`SELECT setval('coexistence.broadcast_logs_id_seq', 200)`);
  sent.length = 0;
  res = await call(BR, A, 1, 'post', '/broadcasts/:id/retry-failed', { params: { id: '1' } });
  await sleep(800);
  const { rows: bl } = await q(`SELECT id, sent_to, status, retried_at, retry_of FROM coexistence.broadcast_logs WHERE broadcast_id = 1 ORDER BY id`);
  check('Retry failed: only the temporary failure is re-sent (opted-out and "stopped marketing" skipped)', res.statusCode === 200 && res.body.retried === 1 && res.body.skipped === 2 && sent.length === 1 && sent[0].to === '919800000002', JSON.stringify({ b: res.body && { retried: res.body.retried, skipped: res.body.skipped, error: res.body.error }, sent }));
  check('Old failed row kept as history (retried_at), new row links to it', bl.find(x => x.id === 102).retried_at && bl.some(x => Number(x.retry_of) === 102));
  check('Summary counts latest attempts only (failed 3 → 2)', res.body.statusRollup && res.body.statusRollup.failed === 2, JSON.stringify(res.body.statusRollup));
  res = await call(BR, A, 1, 'post', '/broadcasts/:id/retry-failed', { params: { id: '1' } });
  check('Nothing left to retry → clear message', res.statusCode === 400 && /cannot be messaged again/.test(res.body.error), res.body.error);
  res = await call(BR, SAM, 1, 'post', '/broadcasts/:id/retry-failed', { params: { id: '1' } });
  check('Retry needs send permission', res.statusCode === 403);

  // ── 9. Send Email action + handoff notifications + WhatsApp health ────
  const E = R('engine/automationEngine.js');
  mails.length = 0;
  await q(`INSERT INTO coexistence.automation_executions (id,business_id,automation_id,status,contact_number,trigger_type) VALUES (900,1,1,'running','919876500001','keyword')`);
  const ctx = { contact_number: '919876500001', trigger_data: { wa_number: '919000000001', message_body: 'price?' }, contact: { name: 'Ravi K', custom_fields: {} }, vars: { boss: 'owner@shop-a.in' } };
  const client = await pool.connect();
  let step;
  try {
    step = await runInBusiness(1, async () => { await client.query(`SELECT set_config('app.business_id','1',false)`).catch(() => {}); return E.__test ? null : null; });
  } finally { client.release(); }
  const execAction = E.executeActionNode || (E.__internals && E.__internals.executeActionNode);
  if (execAction) {
    const c2 = await pool.connect();
    try { step = await runInBusiness(1, () => execAction(c2, 900, { id: 'n9', type: 'action', title: 'Price alert', actions: [{ kind: 'Send Email', value: '{{boss}}, sales@shop-a.in' }, { kind: 'Send Email', value: 'nope' }] }, ctx)); } finally { c2.release(); }
  }
  const bodyMail = mails[0] ? decodeBody(mails[0].raw) : '';
  check('"Send Email" action really e-mails (variables filled, customer message + link), bad address reported',
    !!execAction && mails.length === 1 && JSON.stringify(mails[0].to) === '["owner@shop-a.in","sales@shop-a.in"]' && /price\?/.test(bodyMail) && /#\/customer\/919876500001/.test(bodyMail), JSON.stringify({ has: !!execAction, mails: mails.length, step: step && step.output_data }));
  mails.length = 0;
  const X = R('engine/extraNodes.js');
  const c3 = await pool.connect();
  try {
    step = await runInBusiness(1, () => X.executeHandoffNode(c3, 900, { id: 'h1', type: 'handoff', assignMode: 'specific', assigned: [3], priority: 'high', internalNote: 'Bulk order', notify: { email: true } }, ctx,
      { logStep: async (cl, ex, node, inp, out, st) => ({ output_data: out, status: st }) }));
  } finally { c3.release(); }
  ({ rows: ns } = await q(`SELECT title, body, severity FROM coexistence.notifications WHERE kind = 'handoff' AND user_id = 3`));
  check('Handoff: the person is told in-app + by e-mail (note, last message, priority)', ns.length === 1 && /handed to you/.test(ns[0].title) && /Bulk order/.test(ns[0].body) && ns[0].severity === 'warning' && mails.some(m => m.to[0] === 'sam@a.in') && step.output_data.notified.emailed === 1, JSON.stringify({ ns, out: step && step.output_data }));
  const AH = R('services/accountHealth.js');
  const _ce = console.error; const seen = []; console.error = (...x) => { seen.push(x.join(' ')); _ce(...x); };
  await runInBusiness(1, () => AH.markAccountHealth(1, 'invalid_token', 'Error validating access token'));
  await sleep(400); console.error = _ce; if (seen.length) console.log('DEBUG', seen);
  await runInBusiness(1, () => AH.markAccountHealth(1, 'invalid_token', 'Error validating access token'));
  await sleep(300);
  ({ rows: ns } = await q(`SELECT user_id, severity, title FROM coexistence.notifications WHERE kind = 'whatsapp'`));
  check('WhatsApp token expired → admins + Super Admin alerted once (critical)', ns.length === 2 && ns.every(n => n.severity === 'critical') && /disconnected/.test(ns[0].title), JSON.stringify(ns));

  // ── 10. Security ──────────────────────────────────────────────────────
  const { originCheck } = R('middleware/originCheck.js');
  const oc = (method, url, headers) => { let st = 'next'; const rs = { status(c) { st = c; return this; }, json() { return this; } }; originCheck({ method, originalUrl: url, headers, cookies: {} }, rs, () => {}); return st; };
  check('CSRF: cross-site POST with the login cookie is blocked', oc('POST', '/api/leads', { cookie: 'forgecrm_token=abc', origin: 'https://evil.example', host: 'chat.rarevo.in' }) === 403);
  check('CSRF: same-site POST allowed; GET allowed; no cookie allowed; Meta webhook exempt',
    oc('POST', '/api/leads', { cookie: 'forgecrm_token=abc', origin: 'https://chat.rarevo.in', host: 'chat.rarevo.in' }) === 'next' && oc('GET', '/api/leads', { cookie: 'forgecrm_token=abc', origin: 'https://evil.example' }) === 'next'
    && oc('POST', '/api/leads', { origin: 'https://evil.example' }) === 'next' && oc('POST', '/api/webhook', { cookie: 'forgecrm_token=abc', origin: 'https://evil.example' }) === 'next');
  check('CSRF: bad Referer (no Origin) blocked; APP_URL allowed', oc('PUT', '/api/x', { cookie: 'forgecrm_token=a', referer: 'https://evil.example/page' }) === 403 && oc('PUT', '/api/x', { cookie: 'forgecrm_token=a', origin: 'https://chat.rarevo.in', host: 'backend:3001' }) === 'next');
  const G = R('util/uploadGuard.js');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  check('Uploads: real PNG ok; HTML renamed .jpg, .svg, .exe and script content refused',
    G.checkUpload({ originalname: 'a.png', mimetype: 'image/png', buffer: png }) === null && /not a valid image|web-page/.test(G.checkUpload({ originalname: 'a.jpg', mimetype: 'image/jpeg', buffer: Buffer.from('<html><script>x</script>') }))
    && /not allowed/.test(G.checkUpload({ originalname: 'a.svg', mimetype: 'image/svg+xml', buffer: Buffer.from('<svg/>') })) && /not allowed/.test(G.checkUpload({ originalname: 'setup.exe', mimetype: 'application/octet-stream', buffer: Buffer.from('MZ') }))
    && /script code/.test(G.checkUpload({ originalname: 'doc.pdf', mimetype: 'application/pdf', buffer: Buffer.from('<!DOCTYPE html><p>') })));
  const hdr = {}; const sr = { setHeader: (k, v) => { hdr[k] = v; } };
  const inl = G.serveHeaders(sr, 'text/html', 'x"; onload=1.html');
  const hdr2 = {}; G.serveHeaders({ setHeader: (k, v) => { hdr2[k] = v; } }, 'image/jpeg', 'p.jpg');
  check('Serving: an HTML file a customer sent downloads as a neutral file (sandboxed); images stay inline', inl === false && hdr['Content-Type'] === 'application/octet-stream' && /^attachment; filename="x__ onload_1.html"$/.test(hdr['Content-Disposition']) && /sandbox/.test(hdr['Content-Security-Policy']) && /^inline/.test(hdr2['Content-Disposition']), JSON.stringify(hdr));

  console.error = origCE;
  console.log(`${results.filter(Boolean).length}/${results.length} v29 checks passed`);
  smtp.close(); process.exit(0);
})().catch(e => { console.log('HARNESS ERROR', e.stack); process.exit(1); });
