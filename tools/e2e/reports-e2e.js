// Phase 5: business + platform reports on real Postgres with exact known data.
const path = require('path'); const { EventEmitter } = require('events');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key'; process.env.NODE_ENV = 'test';
const Module = require('module'); const origResolve = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return origResolve.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return path.join(__dirname, 'stub.js'); throw e; } };
const R = (p) => require(path.join(B, 'src', p));
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
(async () => {
  const pool = R('db.js'); const { runMigrations } = R('db/migrate.js'); const { tenantMiddleware } = R('tenant.js');
  const Rep = R('routes/reports.js'); const tenant = tenantMiddleware();
  await runMigrations(pool);
  const q = (s, p) => pool.query(s, p);
  await q(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES
    (1,'super','s@r.in','x','admin','Super'),(2,'a@a.in','a@a.in','x','bda_sales','Asha'),(3,'sam@a.in','sam@a.in','x','bda_sales','Sam'),(5,'b@b.in','b@b.in','x','bda_sales','Bina'),(6,'v@a.in','v@a.in','x','bda_sales','Viewer') ON CONFLICT (id) DO NOTHING`);
  await q(`INSERT INTO coexistence.businesses (id,name,slug,status,timezone) VALUES (1,'Shop A','shop-a','active','Asia/Kolkata'),(2,'Shop B','shop-b','paused','Asia/Kolkata'),(3,'Shop C','shop-c','onboarding','Asia/Dubai')
           ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,slug=EXCLUDED.slug,status=EXCLUDED.status,timezone=EXCLUDED.timezone`);
  await q(`INSERT INTO coexistence.business_members (business_id,user_id,role) VALUES (1,2,'business_admin'),(1,3,'sales_agent'),(2,5,'business_admin'),(1,6,'support_agent')`);
  // contacts: A has 3 in range (one created 23:30 IST on 10 Nov = 18:00 UTC), 1 before range; B has 2
  await q(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, created_at, assigned_user_id, opted_out) VALUES
    (1,'919','911','2026-11-10 23:30+05:30',3,false),(1,'919','912','2026-11-11 10:00+05:30',3,false),(1,'919','913','2026-11-11 11:00+05:30',NULL,true),
    (1,'919','914','2026-10-01 10:00+05:30',NULL,false),(2,'929','921','2026-11-11 10:00+05:30',NULL,false),(2,'929','922','2026-11-12 10:00+05:30',NULL,false)`);
  await q(`INSERT INTO coexistence.leads (business_id,name,phone,enquiry_at,status,source,assigned_user_id) VALUES
    (1,'L1','911','2026-11-10 09:00+05:30','won','Meta Ads',3),(1,'L2','912','2026-11-10 12:00+05:30','lost','Meta Ads',3),(1,'L3','913','2026-11-11 12:00+05:30','new','Website',3),
    (1,'L4','914','2026-11-12 12:00+05:30','won','Website',2),(1,'L5','915','2026-11-12 13:00+05:30','qualified',NULL,NULL),(1,'Old','916','2026-09-01 10:00+05:30','won','Meta Ads',3),
    (2,'B1','921','2026-11-11 10:00+05:30','won','Walk-in',5)`);
  await q(`INSERT INTO coexistence.chat_history (business_id, message_id, wa_number, contact_number, direction, message_type, message_body, timestamp, failed_at) VALUES
    (1,'m1','919','911','incoming','text','hi','2026-11-10 10:00+05:30',NULL),(1,'m2','919','911','outgoing','text','hello','2026-11-10 10:01+05:30',NULL),
    (1,'m3','919','912','incoming','text','price','2026-11-11 10:00+05:30',NULL),(1,'m4','919','912','outgoing','text','999','2026-11-11 10:02+05:30',NULL),
    (1,'m5','919','913','outgoing','text','offer','2026-11-12 10:00+05:30','2026-11-12 10:00+05:30'),(1,'m0','919','914','incoming','text','old','2026-10-01 10:00+05:30',NULL),
    (2,'n1','929','921','incoming','text','hey','2026-11-11 10:00+05:30',NULL)`);
  // agent replies recorded by the audit middleware (one failed)
  await q(`INSERT INTO coexistence.business_audit_log (business_id,user_id,action,method,path,status_code,created_at) VALUES
    (1,3,'POST /api/messages/send','POST','/api/messages/send',200,'2026-11-10 10:01+05:30'),(1,3,'x','POST','/api/messages/send-media',200,'2026-11-11 10:02+05:30'),
    (1,3,'x','POST','/api/messages/send',400,'2026-11-11 10:03+05:30'),(1,2,'x','POST','/api/messages/send',200,'2026-11-12 10:00+05:30'),(2,5,'x','POST','/api/messages/send',200,'2026-11-11 10:00+05:30')`);
  await q(`INSERT INTO coexistence.broadcasts (id,business_id,name,from_number,recipient_numbers,status,created_at) VALUES (1,1,'Diwali offer','919','["911","912","913","914"]','SENT','2026-11-11 09:00+05:30'),(2,1,'Old promo','919','["911"]','SENT','2026-09-01 09:00+05:30')`);
  await q(`INSERT INTO coexistence.broadcast_logs (business_id,broadcast_id,action,sent_to,status) VALUES (1,1,'BROADCAST','911','read'),(1,1,'BROADCAST','912','delivered'),(1,1,'BROADCAST','913','sent'),(1,1,'BROADCAST','914','failed'),(1,1,'TEST','999','sent')`);
  await q(`INSERT INTO coexistence.chatbots (id,business_id,name,status,trigger_type,config) VALUES (1,1,'Welcome','active','newContact','{}'),(2,1,'Price','active','keyword','{}')`);
  await q(`INSERT INTO coexistence.automation_executions (business_id,automation_id,status,contact_number,started_at,trigger_type) VALUES
    (1,1,'success','911','2026-11-10 10:00+05:30','keyword'),(1,1,'success','912','2026-11-11 10:00+05:30','keyword'),(1,1,'error','913','2026-11-11 11:00+05:30','keyword'),(1,2,'paused','912','2026-11-11 10:00+05:30','keyword'),(1,1,'success','914','2026-10-01 10:00+05:30','keyword')`);
  await q(`INSERT INTO coexistence.storage_files (business_id,source,source_ref,category,filename,size_bytes) VALUES (1,'media_library','a','image','a.jpg',1000),(1,'media_library','b','image','b.jpg',500),(1,'import','c','excel','c.xlsx',2500),(2,'media_library','d','image','d.jpg',7000)`);

  async function call(router, user, bizId, method, routePath, query, platform) {
    const req = { user, method: method.toUpperCase(), headers: { 'x-business-id': String(bizId) }, originalUrl: '/api' + routePath, query, params: {}, body: {} };
    const res = new EventEmitter(); let done; res.__finished = new Promise(r => { done = r; });
    Object.assign(res, { statusCode: 200, headersOut: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; done(); setImmediate(() => this.emit('finish')); return this; },
      send(b) { this.body = b; done(); return this; }, end() { done(); return this; }, set() { return this; }, setHeader(k, v) { this.headersOut[k] = v; } });
    await new Promise(resolve => { res.__finished.then(resolve); const go = () => router.call(method, routePath, req, res).then(resolve, resolve); platform ? go() : tenant(req, res, go); });
    return res;
  }
  const A = { id: 2, role: 'bda_sales' }, SUP = { id: 1, role: 'admin' }, V = { id: 6, role: 'bda_sales' }, BB = { id: 5, role: 'bda_sales' };
  const range = { from: '2026-11-10', to: '2026-11-12' };
  let r = await call(Rep.router, A, 1, 'get', '/reports', range);
  const d = r.body;
  check('Business report loads for Business Admin', r.statusCode === 200 && d.range.timezone === 'Asia/Kolkata', JSON.stringify(d && d.error));
  check('Customer growth: 3 new in range, per local day (23:30 IST counted on the 10th), 4 total, 1 opted out',
    d.customers.new_in_range === 3 && d.customers.total === 4 && d.customers.opted_out === 1 && JSON.stringify(d.customers.daily.map(x => x.new_customers)) === '[1,2,0]', JSON.stringify(d.customers));
  check('Lead sources: Meta Ads 2 (1 won), Website 2 (1 won), Unknown 1; old lead excluded',
    JSON.stringify(d.leadSources.map(s => [s.source, s.leads, s.won])) === JSON.stringify([['Meta Ads', 2, 1], ['Website', 2, 1], ['Unknown', 1, 0]]) && d.leadSources[0].conversion_pct === 50, JSON.stringify(d.leadSources));
  check('Enquiry trend 2 / 1 / 2', JSON.stringify(d.enquiries.daily.map(x => x.enquiries)) === '[2,1,2]' && d.enquiries.total === 5);
  check('Conversations: 2 in / 3 out, 1 failed, 3 conversations, daily split',
    d.conversations.incoming === 2 && d.conversations.outgoing === 3 && d.conversations.failed === 1 && d.conversations.conversations === 3 &&
    JSON.stringify(d.conversations.daily.map(x => [x.incoming, x.outgoing])) === '[[1,1],[1,1],[0,1]]', JSON.stringify(d.conversations));
  const sam = d.agents.find(a => a.name === 'Sam'), asha = d.agents.find(a => a.name === 'Asha');
  check('Agent performance: Sam 2 replies (failed one not counted), 2 customers, 3 leads, 1 won; Asha 1 reply, 1 lead won; Shop B agent absent',
    sam && sam.replies_sent === 2 && sam.customers_assigned === 2 && sam.leads === 3 && sam.won === 1 && asha.replies_sent === 1 && asha.won === 1 && !d.agents.some(a => a.name === 'Bina'), JSON.stringify(d.agents));
  const c = d.campaigns;
  check('Campaign performance: only campaign in range, 4 recipients, 3 sent / 2 delivered / 1 read / 1 failed, test sends ignored',
    c.length === 1 && c[0].recipients === 4 && c[0].sent === 3 && c[0].delivered === 2 && c[0].read === 1 && c[0].failed === 1 && c[0].delivery_pct === 66.7, JSON.stringify(c));
  const w = d.automations.find(a => a.name === 'Welcome'), p = d.automations.find(a => a.name === 'Price');
  check('Automation performance: Welcome 3 runs (2 ok, 1 failed, 66.7 %), Price 1 in progress; old run excluded',
    w.runs === 3 && w.completed === 2 && w.failed === 1 && w.success_pct === 66.7 && p.in_progress === 1 && p.runs === 1, JSON.stringify(d.automations));
  check('Conversion: 5 leads, 2 won, 1 lost → 40 % conversion, 66.7 % win rate',
    d.conversion.leads === 5 && d.conversion.won === 2 && d.conversion.conversion_pct === 40 && d.conversion.win_rate_pct === 66.7);
  check('Storage: 4000 bytes, image 1500 / excel 2500; Shop B files not included',
    d.storage.usedBytes === 4000 && JSON.stringify(d.storage.byCategory.map(x => [x.category, x.bytes])) === '[["excel",2500],["image",1500]]', JSON.stringify(d.storage.byCategory));
  r = await call(Rep.router, BB, 2, 'get', '/reports', range);
  check('Shop B report sees only Shop B (1 lead, 1 message, 2 customers)', r.body.enquiries.total === 1 && r.body.conversations.incoming === 1 && r.body.customers.total === 2 && r.body.agents.length === 1);
  r = await call(Rep.router, A, 1, 'get', '/reports', { from: '2026-11-12', to: '2026-11-10' });
  check('Bad range refused', r.statusCode === 400 && /before/.test(r.body.error));
  r = await call(Rep.router, A, 1, 'get', '/reports', { from: '2024-01-01', to: '2026-11-12' });
  check('Range over 366 days refused', r.statusCode === 400);
  r = await call(Rep.router, A, 1, 'get', '/reports', {});
  check('Default range = last 30 days', r.statusCode === 200 && r.body.customers.daily.length === 30);
  r = await call(Rep.router, V, 1, 'get', '/reports', range);
  check('Support Agent (no reports permission) refused', r.statusCode === 403, String(r.statusCode));
  r = await call(Rep.router, { id: 3, role: 'bda_sales' }, 1, 'get', '/reports/export', { ...range, format: 'csv' });
  check('Sales Agent cannot export (403)', r.statusCode === 403, String(r.statusCode));
  r = await call(Rep.router, A, 1, 'get', '/reports/export', { ...range, format: 'csv', section: 'lead-sources' });
  const csv = String(r.body || '');
  check('CSV export of one section', r.statusCode === 200 && /attachment; filename="report-2026-11-10-to-2026-11-12.csv"/.test(r.headersOut['Content-Disposition']) && csv.includes('source,leads,won,lost,conversion_pct') && csv.includes('Meta Ads,2,1,1,50'), csv.slice(0, 200));
  r = await call(Rep.router, A, 1, 'get', '/reports/export', { ...range, format: 'csv' });
  const all = String(r.body || '');
  check('CSV export of all sections (titled blocks)', ['Summary', 'Customer growth', 'Lead sources', 'Agent performance', 'Campaigns', 'Automations', 'Conversion', 'Storage'].every(t => all.includes(t)) && all.includes('Diwali offer'));
  await q(`INSERT INTO coexistence.contacts (business_id, wa_number, contact_number, created_at) VALUES (1,'919','=HYPERLINK("x")','2026-11-11 10:00+05:30')`);
  await q(`INSERT INTO coexistence.leads (business_id,name,phone,enquiry_at,source) VALUES (1,'X','917','2026-11-11 10:00+05:30','=cmd|calc')`);
  r = await call(Rep.router, A, 1, 'get', '/reports/export', { ...range, format: 'csv', section: 'lead-sources' });
  check('Formula-looking text is neutralised in exports', String(r.body).includes("'=cmd|calc") && !/\n=cmd/.test(String(r.body)));
  const { rows: au } = await q(`SELECT user_id, details FROM coexistence.business_audit_log WHERE action='report.export' AND business_id=1`);
  check('Exports are audit-logged (user, range, format, section)', au.length === 3 && Number(au[0].user_id) === 2 && au.some(a => a.details.section === 'lead-sources'), JSON.stringify(au.map(a => a.details)));
  r = await call(Rep.router, A, 1, 'get', '/reports/export', { ...range, format: 'csv', section: 'nope' });
  check('Unknown section refused', r.statusCode === 400);
  // platform
  r = await call(Rep.platformRouter, A, 1, 'get', '/admin/reports', range, true);
  check('Platform reports: non-admin refused', r.statusCode === 403, String(r.statusCode));
  r = await call(Rep.platformRouter, SUP, 0, 'get', '/admin/reports', range, true);
  const t = r.body.totals || {};
  check('Platform totals: 3 businesses, 1 active, 1 suspended, 1 onboarding; 4 employees; 7 customers; 5 conversations',
    r.statusCode === 200 && t.businesses === 3 && t.active === 1 && t.suspended === 1 && t.onboarding === 1 && t.employees === 4 && t.customers === 7 && t.conversations === 5, JSON.stringify(t));
  check('Platform activity in range: 6 messages, 7 leads (6 Shop A + 1 Shop B), storage 11 000 bytes', t.messages_in_range === 6 && t.leads_in_range === 7 && t.storageUsedBytes === 11000, JSON.stringify(t));
  const sa = r.body.businesses.find(b => b.name === 'Shop A'), sb = r.body.businesses.find(b => b.name === 'Shop B');
  check('Business-wise usage: Shop A 3 members, 5 customers, 5 messages, 6 leads, 4 runs, 4000 bytes; Shop B 1 message, 7000 bytes',
    sa.employees === 3 && sa.customers === 5 && sa.messages === 5 && sa.leads === 6 && sa.automation_runs === 4 && sa.storage_used_bytes === 4000 && sb.messages === 1 && sb.storage_used_bytes === 7000, JSON.stringify(sa));
  check('Daily platform activity (messages 2/3/1, active businesses 1/2/1)', JSON.stringify(r.body.activity.map(a => [a.messages, a.active_businesses])) === '[[2,1],[3,2],[1,1]]', JSON.stringify(r.body.activity));
  r = await call(Rep.platformRouter, SUP, 0, 'get', '/admin/reports/export', { ...range, format: 'csv', section: 'businesses' }, true);
  check('Platform CSV export (businesses)', r.statusCode === 200 && String(r.body).includes('Shop A') && String(r.body).includes('storage_used_bytes'));
  console.log(`${results.filter(Boolean).length}/${results.length} report checks passed`);
  process.exit(0);
})().catch(e => { console.log('HARNESS ERROR', e.stack); process.exit(1); });
