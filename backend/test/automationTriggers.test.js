// Trigger routing: Meta ad > New contact > Keyword > Any message, multi-keywords,
// run limits, and status receipts never starting an automation. DB is stubbed.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const state = { automations: [], incomingCount: 1, priorRuns: 0, todayRuns: 0, executed: [] };
const fakeClient = {
  async query(sql, params) {
    if (/FROM coexistence\.chatbots/.test(sql)) return { rows: state.automations };
    if (/AS earlier_chat/.test(sql)) return { rows: [{ stored: true, earlier_chat: state.incomingCount > 1, known_contact: !!state.known, known_lead: false }] };
    if (/created_at >= date_trunc/.test(sql)) return { rows: [{ n: state.todayRuns }] };
    if (/WHERE automation_id = \$1 AND contact_number = \$2/.test(sql)) return { rows: state.priorRuns ? [{ x: 1 }] : [] };
    if (/INSERT INTO coexistence\.automation_executions/.test(sql)) { state.executed.push(params[0]); return { rows: [{ id: state.executed.length, automation_id: params[0] }] }; }
    if (/INSERT INTO coexistence\.automation_execution_steps/.test(sql)) return { rows: [{ id: 1 }] };
    return { rows: [] };
  },
  release() {},
};
const dbPath = path.join(__dirname, '../src/db.js');
require.cache[require.resolve(dbPath)] = { id: dbPath, filename: dbPath, loaded: true, exports: { connect: async () => fakeClient, query: fakeClient.query } };
const engine = require('../src/engine/automationEngine');

const bot = (id, trigger) => ({ id, name: `a${id}`, status: 'active', config: { nodes: [{ id: 't', type: 'trigger', ...trigger }], edges: [] } });
const msg = (body, extra = {}) => ({ direction: 'incoming', message_type: 'text', message_body: body, wa_number: '91999', contact_number: '91888', message_id: 'm1', ...extra });
const reset = (automations, o = {}) => Object.assign(state, { automations, incomingCount: 5, priorRuns: 0, todayRuns: 0, executed: [] }, o);

test('multiple comma keywords', () => {
  const t = { keyword: 'hi, price , book', matchType: 'exact' };
  assert.deepStrictEqual(engine.keywordList(t), ['hi', 'price', 'book']);
  assert.strictEqual(engine.matchesAnyKeyword('PRICE', t), 'price');
  assert.strictEqual(engine.matchesAnyKeyword('hello', t), null);
});

test('ad referral fires ad automation and beats welcome + keyword', async () => {
  reset([bot(1, { triggerKind: 'newContact' }), bot(2, { triggerKind: 'keyword', keyword: 'hi' }), bot(3, { triggerKind: 'adClick' })], { incomingCount: 1 });
  await engine.evaluateTriggers(msg('hi', { referral: { source_id: 'AD1' } }));
  assert.deepStrictEqual(state.executed, [3]);
});

test('ad prefilled text fires even without referral; ad-ID filter respected', async () => {
  reset([bot(3, { triggerKind: 'adClick', keyword: 'want to know more' })]);
  await engine.evaluateTriggers(msg('Hi! I want to know more'));
  assert.deepStrictEqual(state.executed, [3]);
  reset([bot(4, { triggerKind: 'adClick', adIds: 'AD9', requireAdReferral: true })]);
  await engine.evaluateTriggers(msg('x', { referral: { source_id: 'AD1' } }));
  assert.deepStrictEqual(state.executed, []);
});

test('new contact welcome fires only on first message, then keyword', async () => {
  reset([bot(1, { triggerKind: 'newContact' }), bot(2, { triggerKind: 'keyword', keyword: 'hi' })], { incomingCount: 1 });
  await engine.evaluateTriggers(msg('hi'));
  assert.deepStrictEqual(state.executed, [1]);
  reset(state.automations, { incomingCount: 3 });
  await engine.evaluateTriggers(msg('hi'));
  assert.deepStrictEqual(state.executed, [2]);
});

test('a contact known before this message is not new, even on their first message', async () => {
  reset([bot(1, { triggerKind: 'newContact' })], { incomingCount: 1, known: true });
  await engine.evaluateTriggers(msg('hi'));
  state.known = false;
  assert.deepStrictEqual(state.executed, []);
});

test('status receipts never trigger', async () => {
  reset([bot(2, { triggerKind: 'keyword', keyword: 'read', matchType: 'contains' })]);
  await engine.evaluateTriggers(msg('Status: read', { message_type: 'status', direction: 'outgoing' }));
  assert.deepStrictEqual(state.executed, []);
});

test('run limits: once, cooldown, daily cap', async () => {
  reset([bot(2, { triggerKind: 'keyword', keyword: 'hi', runLimit: 'once' })], { priorRuns: 1 });
  await engine.evaluateTriggers(msg('hi'));
  assert.deepStrictEqual(state.executed, []);
  reset([bot(2, { triggerKind: 'keyword', keyword: 'hi', runLimit: 'cooldown', cooldownHours: 24 })], { priorRuns: 1 });
  await engine.evaluateTriggers(msg('hi'));
  assert.deepStrictEqual(state.executed, []);
  reset([bot(2, { triggerKind: 'keyword', keyword: 'hi', dailyCap: 5 })], { todayRuns: 5 });
  await engine.evaluateTriggers(msg('hi'));
  assert.deepStrictEqual(state.executed, []);
  reset([bot(2, { triggerKind: 'keyword', keyword: 'hi', runLimit: 'cooldown', dailyCap: 5 })], { todayRuns: 2 });
  await engine.evaluateTriggers(msg('hi'));
  assert.deepStrictEqual(state.executed, [2]);
});

test('several keyword automations match → only the best one replies (exact beats contains)', async () => {
  reset([bot(5, { triggerKind: 'keyword', keyword: 'price, rate', matchType: 'contains' }), bot(6, { triggerKind: 'keyword', keyword: 'price list', matchType: 'exact' })]);
  await engine.evaluateTriggers(msg('price list'));
  assert.deepStrictEqual(state.executed, [6]);
  reset(state.automations);
  await engine.evaluateTriggers(msg('your price?'));
  assert.deepStrictEqual(state.executed, [5]);
});

test('no keyword match and no fallback → no reply', async () => {
  reset([bot(5, { triggerKind: 'keyword', keyword: 'price', matchType: 'contains' })]);
  const r = await engine.evaluateTriggers(msg('are you open sunday'));
  assert.deepStrictEqual(state.executed, []);
  assert.strictEqual(r.length, 0);
});

test('message category trigger: fires for its categories, beats welcome + keyword, any-category works', async () => {
  reset([bot(1, { triggerKind: 'newContact' }), bot(2, { triggerKind: 'keyword', keyword: 'hello' }), bot(5, { triggerKind: 'category', categoryIds: ['7'] })], { incomingCount: 1 });
  await engine.evaluateTriggers(msg('hello want jute bags', { category_id: 7, category_name: 'Jute ad' }));
  assert.deepStrictEqual(state.executed, [5]);
  reset([bot(5, { triggerKind: 'category', categoryIds: ['8'] }), bot(2, { triggerKind: 'keyword', keyword: 'hello' })]);
  await engine.evaluateTriggers(msg('hello', { category_id: 7 }));
  assert.deepStrictEqual(state.executed, [2], 'other category → falls through to keyword');
  reset([bot(6, { triggerKind: 'category' })]);
  await engine.evaluateTriggers(msg('x', { category_id: 3 }));
  assert.deepStrictEqual(state.executed, [6], 'no categories chosen = every category');
  reset([bot(6, { triggerKind: 'category' })]);
  await engine.evaluateTriggers(msg('x'));
  assert.deepStrictEqual(state.executed, [], 'uncategorised message never fires a category trigger');
});

test('category linked to an automation runs it; ad trigger still wins first', async () => {
  reset([bot(9, { triggerKind: 'keyword', keyword: 'zzz' })]);
  await engine.evaluateTriggers(msg('hello', { category_id: 4, category_automation_id: 9 }));
  assert.deepStrictEqual(state.executed, [9]);
  reset([bot(3, { triggerKind: 'adClick' }), bot(9, { triggerKind: 'keyword', keyword: 'zzz' })]);
  await engine.evaluateTriggers(msg('hello', { referral: { source_id: 'AD1' }, category_id: 4, category_automation_id: 9 }));
  assert.deepStrictEqual(state.executed, [3]);
});
