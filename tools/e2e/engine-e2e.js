// Phase 4 end-to-end: full workflows (condition, delay, action, API, handoff, AI, sub-flow),
// validation, versions, retry, follow-up sequences — real backend code on Postgres.
const path = require('path');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key'; process.env.NODE_ENV = 'test'; process.env.AUTOMATION_API_ALLOW_PRIVATE = 'true';
const Module = require('module'); const origResolve = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return origResolve.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return path.join(__dirname, 'stub.js'); throw e; } };
const R = (p) => require(path.join(B, 'src', p));
// Fake AI provider
const llmPath = require.resolve(path.join(B, 'src/llm/index.js'));
let aiAnswer = 'hot';
require.cache[llmPath] = { id: llmPath, filename: llmPath, loaded: true, exports: { getProvider: () => ({ runWithTools: async ({ systemPrompt, messages }) => ({ finalText: aiAnswer }) }), listProviders: () => ['openai'] } };

const sent = []; let orderApi = { status: 200, body: { status: 'shipped', eta: '2 days' } }; let apiCalls = 0;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('https://orders.example.com')) { apiCalls++; const r = typeof orderApi === 'function' ? orderApi() : orderApi;
    return { ok: r.status < 300, status: r.status, headers: new Map(), text: async () => JSON.stringify(r.body) }; }
  const body = opts.body ? JSON.parse(opts.body) : {};
  if (/\/messages$/.test(u)) { sent.push(body); return { ok: true, status: 200, headers: new Map(), json: async () => ({ messages: [{ id: 'wamid.S' + sent.length }] }), text: async () => '{}' }; }
  return { ok: true, status: 200, headers: new Map(), json: async () => ({}), text: async () => '{}' };
};
const results = []; const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const A_NUM = '919000000001', PNID = 'PA';
let mid = 0;
const payload = (msgs) => ({ object: 'whatsapp_business_account', entry: [{ id: 'W', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: A_NUM, phone_number_id: PNID }, contacts: msgs.map(m => ({ wa_id: m.from, profile: { name: 'Cust ' + m.from.slice(-3) } })), messages: msgs } }] }] });
const text = (from, body) => ({ from, id: `wamid.IN${++mid}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body } });

(async () => {
  const pool = R('db.js'); const { runMigrations } = R('db/migrate.js'); const { runInBusiness } = R('tenant.js'); const { encrypt } = R('util/crypto.js');
  const X = R('engine/extraNodes.js'); const F = R('services/followUps.js'); const E = R('engine/automationEngine.js');
  await runMigrations(pool);
  const { rows: [mg] } = await pool.query(`SELECT COUNT(*)::int n FROM coexistence.schema_migrations`);
  check('Migrations incl. 070 apply', mg.n >= 71, `${mg.n}`);
  await pool.query(`INSERT INTO coexistence.forgecrm_users (id, username, email, password, role, display_name) VALUES (1,'s','s@r.in','x','admin','Super'),(3,'sam@a.in','sam@a.in','x','bda_sales','Sam'),(4,'tina@a.in','tina@a.in','x','bda_sales','Tina') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO coexistence.businesses (id,name,slug,status,timezone) VALUES (1,'Shop A','shop-a','active','Asia/Kolkata'),(2,'Shop B','shop-b','active','Asia/Kolkata') ON CONFLICT (id) DO UPDATE SET status='active', name=EXCLUDED.name, slug=EXCLUDED.slug`);
  await pool.query(`INSERT INTO coexistence.business_members (business_id,user_id,role) VALUES (1,3,'sales_agent'),(1,4,'support_agent')`);
  await pool.query(`INSERT INTO coexistence.whatsapp_accounts (business_id, display_name, display_phone_number, phone_number_id, waba_id, access_token_encrypted, is_default, is_active) VALUES (1,'A',$2,$3,'W',$1,TRUE,TRUE)`, [encrypt('T'), A_NUM, PNID]);
  await pool.query(`INSERT INTO coexistence.ai_models (business_id, provider, api_key_encrypted, available_models) VALUES (1,'openai',$1,'["gpt-test"]')`, [encrypt('k')]);
  await pool.query(`INSERT INTO coexistence.message_templates (business_id, name, language, category, body, status) VALUES (1,'followup_tpl','en','MARKETING','Hi! Still interested?','APPROVED'),(1,'draft_tpl','en','MARKETING','x','SUBMITTED')`);
  const bots = R('routes/chatbots.js').router; const hook = R('routes/webhook.js').router; const fu = R('routes/followUps.js').router; const leads = R('routes/leads.js').router;
  R('queue/sendQueue.js').startSendWorker();
  const ADMIN = { id: 1, role: 'admin' };
  const as = (router, m, p, extra = {}) => runInBusiness(1, () => router.call(m, p, { user: ADMIN, business: { id: 1 }, ...extra }));
  const post = (msgs) => hook.call('post', '/webhook/whatsapp', { body: payload(msgs), headers: {} });
  const to = (phone, since) => sent.slice(since).filter(s => s.to === phone).map(s => s.text ? s.text.body : s.type === 'template' ? `[tpl ${s.template.name}]` : s.interactive ? s.interactive.body.text : s.type);
  let n = 0; const id = () => 'n' + (++n);
  const T = (kw) => ({ id: id(), type: 'trigger', triggerKind: 'keyword', keyword: kw, matchType: 'exact' });
  const M = (body, extra = {}) => ({ id: id(), type: 'message', messageMode: 'direct', directType: 'text', directData: { body }, ...extra });
  const flow = (nodes, edges) => ({ nodes, edges: edges.map(([from, to, h]) => ({ from: from.id, to: to.id, fromHandle: h || 'default' })) });
  const create = async (name, config, status = 'active') => (await as(bots, 'post', '/chatbots', { body: { name, status, config } })).body;

  // 1. Order status: API → condition on API data → yes/no messages + action
  const t1 = T('order'); const api1 = { id: id(), type: 'api', method: 'GET', apiUrl: 'https://orders.example.com/status?phone={{phone}}', saveAs: 'order', retries: 2 };
  const c1 = { id: id(), type: 'condition', matchMode: 'all', rules: [{ source: 'vars', field: 'order_status', op: 'equals', value: 'shipped' }] };
  const yes1 = M('Your order is {{order_status}}, arriving in {{order_eta}}.'); const no1 = M('We are checking your order.');
  const fail1 = M('Sorry, our order system is down. We will reply soon.');
  const act1 = { id: id(), type: 'action', actions: [{ kind: 'Create Lead', value: 'WhatsApp order' }, { kind: 'Add Tag', value: 'missing-tag' }] };
  const orderBot = await create('Order status', flow([t1, api1, c1, yes1, no1, fail1, act1], [[t1, api1], [api1, c1, 'success'], [api1, fail1, 'error'], [c1, yes1, 'yes'], [c1, no1, 'no'], [yes1, act1]]));
  check('Branching workflow is saved as built (not reduced to a straight line)', orderBot.config.nodes.length === 7 && orderBot.config.edges.some(e => e.fromHandle === 'no') && orderBot.status === 'active' && orderBot.validation.errors.length === 0, JSON.stringify(orderBot.validation));
  let s0 = sent.length;
  await post([text('919811000001', 'order')]);
  check('API call → condition on its answer → "yes" branch message with API data', JSON.stringify(to('919811000001', s0)) === JSON.stringify(['Your order is shipped, arriving in 2 days.']), JSON.stringify(to('919811000001', s0)));
  const { rows: [l1] } = await runInBusiness(1, () => pool.query(`SELECT source FROM coexistence.leads WHERE phone='919811000001'`));
  check('Action after the branch ran: lead created (and missing tag reported, run continues)', l1 && l1.source === 'WhatsApp order');
  orderApi = { status: 200, body: { status: 'packing' } }; s0 = sent.length;
  await post([text('919811000002', 'order')]);
  check('Same flow, other answer → "no" branch', JSON.stringify(to('919811000002', s0)) === JSON.stringify(['We are checking your order.']));
  orderApi = { status: 503, body: { error: 'down' } }; apiCalls = 0; s0 = sent.length;
  await post([text('919811000003', 'order')]);
  const { rows: [st] } = await runInBusiness(1, () => pool.query(`SELECT s.attempts, s.output_data FROM coexistence.automation_execution_steps s JOIN coexistence.automation_executions e ON e.id=s.execution_id WHERE e.contact_number='919811000003' AND s.node_type='api'`));
  check('API down (503): retried 3 times with back-off, then the "error" branch', apiCalls === 3 && st.attempts === 3 && JSON.stringify(to('919811000003', s0)) === JSON.stringify(['Sorry, our order system is down. We will reply soon.']), `calls ${apiCalls}`);

  // 2. Retry a failed run (API with onError: stop)
  const t2 = T('track'); const api2 = { id: id(), type: 'api', method: 'GET', apiUrl: 'https://orders.example.com/track', saveAs: 'trk', retries: 0, onError: 'stop' }; const m2 = M('Tracking: {{trk_status}}');
  await create('Track', flow([t2, api2, m2], [[t2, api2], [api2, m2]]));
  orderApi = { status: 500, body: {} }; s0 = sent.length;
  await post([text('919811000004', 'track')]);
  const { rows: [fx] } = await runInBusiness(1, () => pool.query(`SELECT id, status, error_message FROM coexistence.automation_executions WHERE contact_number='919811000004' ORDER BY id DESC LIMIT 1`));
  check('API failure with "stop" marks the run failed with the reason', fx.status === 'error' && /HTTP 500/.test(fx.error_message) && to('919811000004', s0).length === 0, fx.error_message);
  orderApi = { status: 200, body: { status: 'in transit' } }; s0 = sent.length;
  let r = await as(bots, 'post', '/executions/:id/retry', { params: { id: String(fx.id) } });
  check('Retry runs again from the failed block and succeeds', r.body.execution && r.body.execution.status === 'success' && JSON.stringify(to('919811000004', s0)) === JSON.stringify(['Tracking: in transit']), JSON.stringify(r.body));
  r = await as(bots, 'post', '/executions/:id/retry', { params: { id: String(r.body.execution.id) } });
  check('Only failed runs can be retried', r.statusCode === 409);

  // 3. Durable delay
  const t3 = T('later'); const d3 = { id: id(), type: 'delay', delayMode: 'duration', waitValue: 2, waitUnit: 'hours' }; const m3a = M('First message'); const m3b = M('Second message, 2 hours later');
  await create('Delayed', flow([t3, m3a, d3, m3b], [[t3, m3a], [m3a, d3], [d3, m3b]]));
  s0 = sent.length;
  await post([text('919811000005', 'later')]);
  const { rows: [dx] } = await runInBusiness(1, () => pool.query(`SELECT id, status, pause_kind, resume_at FROM coexistence.automation_executions WHERE contact_number='919811000005'`));
  const waitH = (new Date(dx.resume_at) - Date.now()) / 3600000;
  check('Delay pauses the run (not just the next send): only first message, resume in ~2 h', dx.status === 'paused' && dx.pause_kind === 'delay' && waitH > 1.9 && waitH < 2.1 && JSON.stringify(to('919811000005', s0)) === '["First message"]');
  await post([text('919811000005', 'hello there')]);
  const { rows: [dx2] } = await runInBusiness(1, () => pool.query(`SELECT status FROM coexistence.automation_executions WHERE id=$1`, [dx.id]));
  check('A customer message does not wake a timed delay early', dx2.status === 'paused');
  await runInBusiness(1, () => pool.query(`UPDATE coexistence.automation_executions SET resume_at = NOW() - INTERVAL '1 minute' WHERE id=$1`, [dx.id]));
  const resumed = await runInBusiness(1, () => E.resumeDueDelays());
  const { rows: [dx3] } = await runInBusiness(1, () => pool.query(`SELECT status FROM coexistence.automation_executions WHERE id=$1`, [dx.id]));
  check('Scheduler resumes it when the time comes → second message, run completes', resumed === 1 && dx3.status === 'success' && to('919811000005', s0).includes('Second message, 2 hours later'));
  const until = X.computeResumeAt({ delayMode: 'until', untilTime: '09:30' }, new Date('2026-11-28T10:00:00Z'), 'Asia/Kolkata');
  check('"Wait until 09:30" = next 09:30 in the business time zone', until.toISOString() === '2026-11-29T04:00:00.000Z', until.toISOString());

  // 4. Handoff
  const t4 = T('agent'); const h4 = { id: id(), type: 'handoff', assignMode: 'specific', assigned: [4], priority: 'high' }; const m4 = M('Connecting you to Tina.');
  await create('Handoff', flow([t4, h4, m4], [[t4, h4], [h4, m4]]));
  await post([text('919811000006', 'agent')]);
  const { rows: [hc] } = await runInBusiness(1, () => pool.query(`SELECT assigned_user_id, agent_paused FROM coexistence.contacts WHERE contact_number='919811000006'`));
  check('Handoff assigns the chat to the chosen person and pauses the AI agent', Number(hc.assigned_user_id) === 4 && hc.agent_paused === true);

  // 5. AI step + condition on AI result + lead/sequence actions
  const seq = (await as(fu, 'post', '/follow-ups', { body: { name: 'Hot lead nurture', trigger: 'manual', steps: [{ delayValue: 0, delayUnit: 'minutes', text: 'Hi {{name}}, here is our catalogue.', template: 'followup_tpl' }], workingHours: { enabled: false } } })).body.sequence;
  const t5 = T('quote'); const ai5 = { id: id(), type: 'ai', aiTask: 'lead_qualification', aiSaveTo: 'lead_temp', aiFallback: 'continue' };
  const c5 = { id: id(), type: 'condition', rules: [{ source: 'vars', field: 'lead_temp', op: 'equals', value: 'hot' }] };
  const a5 = { id: id(), type: 'action', actions: [{ kind: 'Create Lead', value: 'WhatsApp' }, { kind: 'Update Lead Status', value: 'qualified' }, { kind: 'Start Sequence', value: 'Hot lead nurture' }] };
  const m5 = M('AI says you are {{lead_temp}}');
  await create('AI qualify', flow([t5, ai5, c5, a5, m5], [[t5, ai5], [ai5, c5], [c5, a5, 'yes'], [a5, m5]]));
  s0 = sent.length;
  await post([text('919811000007', 'quote')]);
  const { rows: [ql] } = await runInBusiness(1, () => pool.query(`SELECT status FROM coexistence.leads WHERE phone='919811000007'`));
  const { rows: [qe] } = await runInBusiness(1, () => pool.query(`SELECT status FROM coexistence.follow_up_enrollments WHERE phone='919811000007'`));
  check('AI step answer drives the condition → lead created + status qualified + enrolled in sequence', ql && ql.status === 'qualified' && qe && qe.status === 'active' && to('919811000007', s0).includes('AI says you are hot'));
  aiAnswer = ''; s0 = sent.length;
  await post([text('919811000008', 'quote')]);
  check('AI with no answer: fallback "continue" (condition false, no lead)', !(await runInBusiness(1, () => pool.query(`SELECT 1 FROM coexistence.leads WHERE phone='919811000008'`))).rows.length);

  // 6. Sub-flow
  const t6s = T('subonly'); const m6s = M('Hello from the sub-flow'); const subBot = await create('Shared greeting', flow([t6s, m6s], [[t6s, m6s]]));
  const t6 = T('sub'); const s6 = { id: id(), type: 'subflow', flowId: String(subBot.id), waitMode: 'await' }; const m6 = M('Back in the main flow');
  await create('Main with sub', flow([t6, s6, m6], [[t6, s6], [s6, m6]]));
  s0 = sent.length;
  await post([text('919811000009', 'sub')]);
  check('Sub-flow runs another automation, then the main flow continues', JSON.stringify(to('919811000009', s0)) === JSON.stringify(['Hello from the sub-flow', 'Back in the main flow']), JSON.stringify(to('919811000009', s0)));
  const { rows: [sp] } = await runInBusiness(1, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.automation_executions WHERE parent_execution_id IS NOT NULL AND contact_number='919811000009'`));
  check('Sub-flow run is linked to its parent run', sp.n === 1);

  // 7. Validation + versions
  r = await as(bots, 'post', '/chatbots/validate', { body: { config: flow([T(''), M('x')], []) } });
  check('Validation: empty keyword and unconnected block reported', r.body.errors.some(e => /keyword/i.test(e.message)) && r.body.warnings.some(w => /never run/.test(w.message)));
  const tl = T('loop'); const ml1 = M('a'); const ml2 = M('b');
  r = await as(bots, 'post', '/chatbots/validate', { body: { config: flow([tl, ml1, ml2], [[tl, ml1], [ml1, ml2], [ml2, ml1]]) } });
  check('Validation: loops detected', r.body.errors.some(e => /loops/.test(e.message)));
  r = await as(bots, 'post', '/chatbots/validate', { body: { id: subBot.id, config: flow([T('x'), { id: 'sf', type: 'subflow', flowId: String(subBot.id) }], []) } });
  check('Validation: automation cannot call itself', r.body.errors.some(e => /itself/.test(e.message)));
  const bad = flow([T(''), M('x')], []);
  r = await as(bots, 'put', '/chatbots/:id', { params: { id: String(orderBot.id) }, body: { config: bad } });
  check('An active automation cannot be saved with errors (400 WORKFLOW_INVALID)', r.statusCode === 400 && r.body.code === 'WORKFLOW_INVALID');
  const edited = { ...orderBot.config, nodes: orderBot.config.nodes.map(x => x.id === no1.id ? { ...x, directData: { body: 'Edited text' } } : x) };
  r = await as(bots, 'put', '/chatbots/:id', { params: { id: String(orderBot.id) }, body: { config: edited } });
  check('Valid save creates version 2', r.statusCode === 200 && r.body.version === 2);
  r = await as(bots, 'get', '/chatbots/:id/versions', { params: { id: String(orderBot.id) } });
  check('Version history lists 2 versions', r.body.versions.length === 2 && r.body.versions[0].version === 2);
  r = await as(bots, 'post', '/chatbots/:id/versions/:version/restore', { params: { id: String(orderBot.id), version: '1' } });
  const { rows: [rb] } = await runInBusiness(1, () => pool.query(`SELECT config, version FROM coexistence.chatbots WHERE id=$1`, [orderBot.id]));
  check('Restore version 1 → content back, saved as version 3', r.body.version === 3 && rb.config.nodes.find(x => x.id === no1.id).directData.body === 'We are checking your order.');

  // 8. SSRF guard
  delete process.env.AUTOMATION_API_ALLOW_PRIVATE;
  let blocked = 0;
  for (const u of ['http://127.0.0.1/x', 'http://10.0.0.5/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'file:///etc/passwd']) { try { await X.assertPublicUrl(u); } catch { blocked++; } }
  check('API block refuses internal addresses (localhost, 10.x, cloud metadata, ::1, file:)', blocked === 5);
  process.env.AUTOMATION_API_ALLOW_PRIVATE = 'true';

  // 9. Follow-up sequences
  const wh = { enabled: true, start: '09:00', end: '19:00', days: [1, 2, 3, 4, 5, 6] };
  const sat2030 = new Date('2026-11-28T15:00:00Z'); // Sat 20:30 IST → next Mon 09:00 IST
  check('Working hours: Saturday 20:30 → Monday 09:00 (Sunday off)', F.nextWorkingTime(sat2030, wh, 'Asia/Kolkata').toISOString() === '2026-11-30T03:30:00.000Z', F.nextWorkingTime(sat2030, wh, 'Asia/Kolkata').toISOString());
  check('Working hours: Monday 07:00 → Monday 09:00; inside hours unchanged', F.nextWorkingTime(new Date('2026-11-30T01:30:00Z'), wh, 'Asia/Kolkata').toISOString() === '2026-11-30T03:30:00.000Z' && F.nextWorkingTime(new Date('2026-11-30T06:00:00Z'), wh, 'Asia/Kolkata').toISOString() === '2026-11-30T06:00:00.000Z');
  r = await as(fu, 'post', '/follow-ups', { body: { name: 'New lead follow-up', trigger: 'lead_created', triggerSources: ['Website', 'Phone call'], workingHours: { enabled: false },
    steps: [{ delayValue: 0, delayUnit: 'minutes', text: 'Thanks {{first_name}}! Any questions?', template: 'followup_tpl' }, { delayValue: 1, delayUnit: 'days', template: 'followup_tpl' }] } });
  const sq = r.body.sequence;
  check('Create sequence (2 steps, auto-start for Website/Phone call leads)', r.statusCode === 201 && sq.steps.length === 2);
  r = await as(fu, 'post', '/follow-ups', { body: { name: 'x', steps: [{ delayValue: 1, delayUnit: 'hours' }] } });
  check('A step without template or text is refused', r.statusCode === 400);
  // C1: customer who messaged us today (inside 24h) → text; C2 never messaged → template
  await post([text('919822000001', 'hi there, price please')]);
  await as(leads, 'post', '/leads', { body: { name: 'Ravi Kumar', phone: '9822000001', source: 'Website' } });
  await as(leads, 'post', '/leads', { body: { name: 'Meena', phone: '9822000002', source: 'Phone call' } });
  await as(leads, 'post', '/leads', { body: { name: 'Import guy', phone: '9822000003', source: 'Instagram' } });
  const enr = async (p) => (await runInBusiness(1, () => pool.query(`SELECT * FROM coexistence.follow_up_enrollments WHERE phone=$1 AND sequence_id=$2`, [p, sq.id]))).rows[0];
  check('New Website/Phone-call leads auto-enrolled; other sources not', !!(await enr('919822000001')) && !!(await enr('919822000002')) && !(await enr('919822000003')));
  s0 = sent.length;
  let out = await runInBusiness(1, () => F.runDue());
  check('Step 1: inside 24 h window → free text with name; outside → approved template', JSON.stringify(to('919822000001', s0)) === JSON.stringify(['Thanks Ravi! Any questions?']) && JSON.stringify(to('919822000002', s0)) === JSON.stringify(['[tpl followup_tpl]']), JSON.stringify(out));
  const e2 = await enr('919822000002');
  check('Next step scheduled 1 day later; history recorded', e2.step_index === 1 && Math.round((new Date(e2.next_run_at) - Date.now()) / 3600000) === 24 && e2.history[0].result === 'sent');
  await runInBusiness(1, () => pool.query(`UPDATE coexistence.follow_up_enrollments SET next_run_at = NOW() - INTERVAL '1 minute' WHERE sequence_id=$1`, [sq.id]));
  // Ravi replies before step 2 → stopped; Meena gets step 2 → completed
  await post([text('919822000001', 'yes send prices')]);
  s0 = sent.length; out = await runInBusiness(1, () => F.runDue());
  const e1 = await enr('919822000001'); const e2b = await enr('919822000002');
  check('Customer replied → sequence stopped before step 2', e1.status === 'stopped' && e1.stop_reason === 'customer replied' && to('919822000001', s0).length === 0);
  check('Others continue: step 2 template sent → completed', e2b.status === 'completed' && JSON.stringify(to('919822000002', s0)) === JSON.stringify(['[tpl followup_tpl]']));
  // Lead won → stops; opt-out
  r = await as(fu, 'post', '/follow-ups/:id/enroll', { params: { id: String(sq.id) }, body: { phones: ['9822000004', '9822000005'] } });
  check('Manual enrol by phone', r.body.enrolled === 2);
  const { rows: [lw] } = await runInBusiness(1, () => pool.query(`INSERT INTO coexistence.leads (name, phone, status) VALUES ('Won guy','919822000006','new') RETURNING id`));
  await as(fu, 'post', '/follow-ups/:id/enroll', { params: { id: String(sq.id) }, body: { leadIds: [lw.id] } });
  await as(leads, 'put', '/leads/:id', { params: { id: String(lw.id) }, body: { status: 'won' } });
  check('Lead marked won → its follow-up stops', (await enr('919822000006')).status === 'stopped' && /won/.test((await enr('919822000006')).stop_reason));
  await post([text('919822000004', 'STOP')]);
  const { rows: [oc] } = await runInBusiness(1, () => pool.query(`SELECT opted_out FROM coexistence.contacts WHERE contact_number='919822000004'`));
  r = await as(fu, 'post', '/follow-ups/:id/enroll', { params: { id: String(sq.id) }, body: { phones: ['9822000004'] } });
  check('Customer sends STOP → opted out, follow-ups stopped, cannot be enrolled again', oc.opted_out === true && (await enr('919822000004')).status === 'stopped' && r.body.enrolled === 0 && /opted out/.test(r.body.skipped[0].reason));
  await post([text('919822000004', 'START')]);
  const { rows: [oc2] } = await runInBusiness(1, () => pool.query(`SELECT opted_out FROM coexistence.contacts WHERE contact_number='919822000004'`));
  check('START subscribes again', oc2.opted_out === false);
  // Template not approved → failed step (no retry), shown in history
  const sq2 = (await as(fu, 'post', '/follow-ups', { body: { name: 'Bad tpl', steps: [{ delayValue: 0, delayUnit: 'minutes', template: 'draft_tpl' }], workingHours: { enabled: false } } })).body.sequence;
  await as(fu, 'post', '/follow-ups/:id/enroll', { params: { id: String(sq2.id) }, body: { phones: ['9822000007'] } });
  await runInBusiness(1, () => F.runDue());
  const bf = (await runInBusiness(1, () => pool.query(`SELECT status, history FROM coexistence.follow_up_enrollments WHERE sequence_id=$1`, [sq2.id]))).rows[0];
  check('Unapproved template → enrolment failed with the reason in history', bf.status === 'failed' && /not approved/.test(bf.history[0].error));
  // Working hours respected by enrolment
  const sq3 = (await as(fu, 'post', '/follow-ups', { body: { name: 'Office hours', steps: [{ delayValue: 0, delayUnit: 'minutes', template: 'followup_tpl' }], workingHours: { enabled: true, start: '00:00', end: '00:01', days: [] } } })).body.sequence;
  await as(fu, 'post', '/follow-ups/:id/enroll', { params: { id: String(sq3.id) }, body: { phones: ['9822000008'] } });
  const wq = (await runInBusiness(1, () => pool.query(`SELECT next_run_at FROM coexistence.follow_up_enrollments WHERE sequence_id=$1`, [sq3.id]))).rows[0];
  check('Enrolment outside working hours waits for the next working slot', new Date(wq.next_run_at) > new Date(Date.now() + 60000));
  r = await as(fu, 'get', '/follow-ups/:id/enrollments', { params: { id: String(sq.id) } });
  check('Enrolments list shows status, step, history', r.body.enrollments.length >= 5 && r.body.enrollments.some(x => x.history.length));
  const bOut = await runInBusiness(2, () => F.runDue());
  const { rows: [bl] } = await runInBusiness(2, () => pool.query(`SELECT COUNT(*)::int n FROM coexistence.follow_up_enrollments`));
  check('Shop B sees and sends none of Shop A\'s follow-ups', bl.n === 0 && bOut.sent === 0);

  const failed = results.filter(x => !x).length;
  console.log(`\n${results.length - failed}/${results.length} engine/follow-up checks passed`);
  await pool.end(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e.stack, e.sql || ''); process.exit(2); });
