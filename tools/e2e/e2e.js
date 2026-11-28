// End-to-end run of the real backend code (migrations, chatbots routes, Meta webhook,
// automation engine, send queue) on a real Postgres. Only Redis/BullMQ, Express
// and the Meta Graph API are stood in for. Usage: node e2e.js <backend dir>
const path = require('path');
const B = process.argv[2];
process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key';
process.env.NODE_ENV = 'test';
const R = (p) => require(path.join(B, 'src', p));
// Any other npm package that isn't installed (AI SDKs etc., unused here) → inert stub.
const Module = require('module');
const origResolve = Module._resolveFilename;
const STUB = path.join(__dirname, 'stub.js');
Module._resolveFilename = function (req, ...a) {
  try { return origResolve.call(this, req, ...a); }
  catch (e) { if (!req.startsWith('.') && !req.startsWith('/')) return STUB; throw e; }
};

// ── Fake Meta Graph API ─────────────────────────────────────────────
const sent = [];
let wam = 0;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  let body = {};
  try { body = opts.body ? JSON.parse(opts.body) : {}; } catch {}
  let out = { success: true };
  if (/graph\.facebook\.com/.test(u) && /\/messages$/.test(u)) {
    const id = `wamid.TEST${++wam}`;
    sent.push({ id, to: body.to, type: body.type, body });
    out = { messaging_product: 'whatsapp', contacts: [{ wa_id: body.to }], messages: [{ id }] };
  }
  return { ok: true, status: 200, headers: new Map(), json: async () => out, text: async () => JSON.stringify(out) };
};

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const A_NUM = '919000000001', A_PNID = 'PNID_A', B_NUM = '919000000002', B_PNID = 'PNID_B';
let mid = 0;
function payload(pnid, num, msgs = [], statuses = []) {
  return { object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: { display_phone_number: num, phone_number_id: pnid },
    contacts: msgs.map(m => ({ wa_id: m.from, profile: { name: 'Cust ' + m.from.slice(-3) } })),
    ...(msgs.length ? { messages: msgs } : {}), ...(statuses.length ? { statuses } : {}) } }] }] };
}
const text = (from, body, extra = {}) => ({ from, id: `wamid.IN${++mid}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body }, ...extra });
const tap = (from, title, ctxId) => ({ from, id: `wamid.IN${++mid}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'interactive',
  interactive: { type: 'button_reply', button_reply: { id: 'btn', title } }, context: { from: A_NUM, id: ctxId } });
const status = (id, st, to) => ({ id, status: st, timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: to });

(async () => {
  const pool = R('db.js');
  const { runMigrations } = R('db/migrate.js');
  const { runInBusiness } = R('tenant.js');
  const { encrypt } = R('util/crypto.js');

  // 1. migrations (twice: must be idempotent)
  await runMigrations(pool);
  await runMigrations(pool);
  const { rows: mig } = await pool.query('SELECT count(*)::int AS n FROM coexistence.schema_migrations');
  check('All migrations apply on a fresh database (and re-run cleanly)', mig[0].n >= 67, `${mig[0].n} applied`);

  // 2. two businesses, one WhatsApp number each
  await pool.query(`INSERT INTO coexistence.businesses (id, name, slug, status) VALUES (1,'Rarevo','rarevo','active'),(2,'Other','other','active') ON CONFLICT (id) DO UPDATE SET status='active'`);
  await pool.query(`SELECT setval('coexistence.businesses_id_seq', 10)`);
  const tok = encrypt('TEST_TOKEN');
  for (const [bid, num, pnid] of [[1, A_NUM, A_PNID], [2, B_NUM, B_PNID]]) {
    await pool.query(`INSERT INTO coexistence.whatsapp_accounts (business_id, display_name, display_phone_number, phone_number_id, waba_id, access_token_encrypted, is_default, is_active)
                      VALUES ($1,$2,$3,$4,'WABA',$5,TRUE,TRUE)`, [bid, 'Num ' + bid, num, pnid, tok]);
  }

  // 3. create automations through the real POST /chatbots route (business 1),
  //    with exactly the configs the New Automation window builds.
  const { router: bots } = R('routes/chatbots.js');
  const { router: hook } = R('routes/webhook.js');
  R('queue/sendQueue.js').startSendWorker();
  let n = 0; const uid = () => 'n' + (++n);
  const trig = (kind, keyword = '', matchType = 'exact', extra = {}) => ({ id: uid(), type: 'trigger', triggerKind: kind, keyword, matchType, caseSensitive: false, onlyFirstEver: true, skipIfInFlow: true, ...extra });
  const textN = (b) => ({ id: uid(), type: 'message', messageMode: 'direct', directType: 'text', directData: { body: b } });
  const btnN = (b, btns) => ({ id: uid(), type: 'message', messageMode: 'direct', directType: 'quick_reply', directData: { body: b, buttons: btns.map((t, i) => ({ id: `btn_${i}`, title: t })) } });
  const flow = (a, b) => ({ nodes: [a, b], edges: [{ from: a.id, to: b.id, fromHandle: 'default' }] });
  const create = (name, trigger_type, config) => runInBusiness(1, () => bots.call('post', '/chatbots', { user: { id: 1, role: 'admin' }, body: { name, status: 'active', trigger_type, config } })).then(r => r.body);

  // Same configs the New Automation window now builds: no limits (reply every time).
  const ad = await create('Meta ad leads', 'adClick', flow(trig('adClick', 'Hi! I want to know more', 'contains', { runLimit: 'always' }), btnN('Thanks for clicking our ad! Pick one:', ['Bags', 'Marketing', 'Website'])));
  const welcome = await create('Welcome new customers', 'newContact', flow(trig('newContact', '', 'exact', { runLimit: 'always' }), btnN('Welcome to Rarevo!', ['Bags', 'Marketing', 'Website'])));
  const btnBags = await create('Button: Bags', 'keyword', flow(trig('keyword', 'Bags'), textN('We make laptop and travel bags.')));
  const hi = await create('Hi reply', 'keyword', flow(trig('keyword', 'hi, hello', 'exact'), textN('Hello! How can we help you?')));
  const price = await create('Price', 'keyword', flow(trig('keyword', 'price, rate, cost', 'contains'), textN('Our prices start at Rs 999.')));
  const priceList = await create('Price list', 'keyword', flow(trig('keyword', 'price list', 'exact'), textN('Here is our full price list: rarevo.in/prices')));
  check('Create automations via API (Meta ad, Welcome, button, 3 keyword replies; no Any-message fallback)', [ad, welcome, btnBags, hi, price, priceList].every(x => x && x.id));

  const post = (p) => hook.call('post', '/webhook/whatsapp', { body: p, headers: {} });
  const lastTo = (to, since) => sent.slice(since).filter(s => s.to === to);
  const bodyOf = (o) => o.body.interactive?.body?.text || o.body.text?.body || o.type;
  const C1 = '919811111111', C2 = '919822222222', C3 = '919833333333';
  const outcomeOf = async (id) => (await runInBusiness(1, () => pool.query(`SELECT auto_outcome FROM coexistence.chat_history WHERE message_id=$1`, [id]))).rows[0]?.auto_outcome;

  // Ad click (new customer) → exactly one reply: the ad reply with buttons
  let s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [text(C1, 'Hi! I want to know more', { referral: { source_id: 'AD123', source_type: 'ad', headline: 'Bag sale' } })]));
  let out = lastTo(C1, s0);
  check('Ad click → ONE reply (ad buttons), welcome not sent too', out.length === 1 && out[0].type === 'interactive' && out[0].body.interactive.action.buttons.length === 3, out.map(bodyOf).join(' | '));
  const adMsgId = out[0] && out[0].id;

  await post(payload(A_PNID, A_NUM, [], [status(adMsgId, 'delivered', C1)]));
  await post(payload(A_PNID, A_NUM, [], [status(adMsgId, 'read', C1)]));
  const { rows: st } = await runInBusiness(1, () => pool.query(`SELECT status, sent_at, delivered_at, read_at FROM coexistence.chat_history WHERE message_id=$1`, [adMsgId]));
  check('Reply timeline recorded: sent → delivered → read (with times)', st[0].status === 'read' && st[0].sent_at && st[0].delivered_at && st[0].read_at);

  s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [tap(C1, 'Bags', adMsgId)]));
  out = lastTo(C1, s0);
  check('Tap "Bags" → Bags reply', out.length === 1 && /bags/i.test(bodyOf(out[0])), out.map(bodyOf).join(' | '));

  s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [text(C1, 'Hi! I want to know more')]));
  out = lastTo(C1, s0);
  check('Same ad text again → replied again (no limit)', out.length === 1 && out[0].type === 'interactive');

  // Meta re-delivers the same webhook → must not reply twice
  s0 = sent.length;
  const dup = text(C2, 'hello');
  await post(payload(A_PNID, A_NUM, [dup]));
  await post(payload(A_PNID, A_NUM, [dup]));
  out = lastTo(C2, s0);
  check('New customer "hello" → welcome; same webhook delivered twice → still ONE reply', out.length === 1 && bodyOf(out[0]) === 'Welcome to Rarevo!', out.map(bodyOf).join(' | '));

  s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [text(C2, 'hi')]));
  await post(payload(A_PNID, A_NUM, [text(C2, 'Hi')]));
  out = lastTo(C2, s0);
  check('"hi" then "Hi" again → "Hello!" reply each time (2 messages, 2 replies)', out.length === 2 && out.every(o => /How can we help/.test(bodyOf(o))), out.map(bodyOf).join(' | '));

  s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [text(C2, 'what is the RATE for 100 bags?')]));
  out = lastTo(C2, s0);
  check('Keyword anywhere in the message ("rate") → price reply', out.length === 1 && /999/.test(bodyOf(out[0])));

  s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [text(C2, 'price list')]));
  out = lastTo(C2, s0);
  check('"price list" matches 2 automations → only ONE reply (the exact "Price list")', out.length === 1 && /full price list/.test(bodyOf(out[0])), out.map(bodyOf).join(' | '));

  s0 = sent.length;
  const rnd = text(C2, 'are you open on sunday');
  await post(payload(A_PNID, A_NUM, [rnd]));
  out = lastTo(C2, s0);
  check('Random message (no keyword) → NO reply, logged as "no match"', out.length === 0 && await outcomeOf(rnd.id) === 'no_match');

  s0 = sent.length;
  await post(payload(A_PNID, A_NUM, [text(C3, 'hi! i want to know more about bags')]));
  out = lastTo(C3, s0);
  check('Ad prefilled text without Meta referral → ad reply', out.length === 1 && out[0].type === 'interactive');

  s0 = sent.length;
  await post(payload(B_PNID, B_NUM, [text('919844444444', 'Hi! I want to know more', { referral: { source_id: 'AD123' } })]));
  check('Other business number → no Rarevo automation fires (isolation)', sent.length === s0);

  // Meta rejects a reply → failed shows in status
  const realFetch = global.fetch;
  global.fetch = async (u, o) => /\/messages$/.test(String(u)) ? { ok: false, status: 400, headers: new Map(), json: async () => ({ error: { message: 'Recipient not in allowed list', code: 131030 } }), text: async () => '{"error":{"message":"Recipient not in allowed list","code":131030}}' } : realFetch(u, o);
  const bad = text('919855555555', 'price?');
  await post(payload(A_PNID, A_NUM, [bad]));
  global.fetch = realFetch;

  // Live activity
  const act = await runInBusiness(1, () => bots.call('get', '/automation-activity', { user: { id: 1, role: 'admin' }, query: { filter: 'all', limit: '50' } })).then(x => x.body);
  const byId = Object.fromEntries(act.rows.map(r => [r.message_id, r]));
  const adRow = act.rows.find(r => r.reply_id === adMsgId);
  check('Live activity: replied row shows automation, reply text, read status, processing + reply delay',
    adRow && adRow.automation_name === 'Meta ad leads' && adRow.reply_status === 'read' && adRow.processing_sec != null && adRow.reply_sec != null,
    adRow && `processing ${adRow.processing_sec}s, reply ${adRow.reply_sec}s, status ${adRow.reply_status}`);
  check('Live activity: random message shows "no match", duplicate not listed twice', byId[rnd.id] && byId[rnd.id].outcome === 'no_match' && act.rows.filter(r => r.message_id === dup.id).length === 1);
  const badRow = byId[bad.id];
  check('Live activity: Meta-rejected reply shows Failed with reason', badRow && badRow.reply_status === 'failed' && /allowed list/i.test(badRow.reply_error || ''), badRow && `${badRow.reply_status}: ${badRow.reply_error}`);
  const nm = await runInBusiness(1, () => bots.call('get', '/automation-activity', { user: { id: 1, role: 'admin' }, query: { filter: 'no_match' } })).then(x => x.body);
  check('Live activity filters + 24h counts', nm.rows.every(r => r.outcome === 'no_match') && act.counts_24h.no_match === 1 && act.counts_24h.replied >= 8, JSON.stringify(act.counts_24h));

  const stats = await runInBusiness(1, () => bots.call('get', '/chatbot-stats', { user: { id: 1, role: 'admin' }, query: { days: '7' } })).then(x => x.body.stats);
  const adS = stats[ad.id] || {};
  check('Stats: ad runs/customers/from ads/sent/delivered/read/button taps/avg reply time',
    adS.runs === 3 && adS.contacts === 2 && adS.from_ads === 3 && adS.sent === 3 && adS.delivered === 1 && adS.read === 1 && adS.button_taps === 1 && adS.avg_reply_sec != null, JSON.stringify(adS));
  const wS = stats[welcome.id] || {};
  const { rows: fst } = await runInBusiness(1, () => pool.query(`SELECT s.wa_message_status FROM coexistence.automation_execution_steps s JOIN coexistence.chat_history ch ON ch.message_id = s.wa_message_id WHERE ch.message_id = $1`, [badRow && badRow.reply_id]));
  check('Stats: failed reply counted (new customer → Welcome) and step marked failed', wS.failed === 1 && fst[0] && fst[0].wa_message_status === 'failed', JSON.stringify({ runs: wS.runs, failed: wS.failed, step: fst[0] && fst[0].wa_message_status }));

  if (global.__jobErrors && global.__jobErrors.length) console.log('send job errors:', global.__jobErrors);
  const failed = results.filter(x => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  await pool.end();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e.stack, e.sql || ''); process.exit(2); });
