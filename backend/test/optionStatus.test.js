const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const orig = Module._load;
Module._load = function (req, ...rest) { return req === '../db' ? { query: async () => ({ rows: [] }) } : orig.call(this, req, ...rest); };
const { decide } = require('../src/services/optionStatus');
const { tierSize, sumPoints, usageView } = require('../src/services/metaBilling');
Module._load = orig;
const good = { connected: true, meta: { level: 'ok', reasons: [] }, approvedTemplates: 2, otpTemplate: true, otpConnected: true, activeAutomations: 1, automations: 1, activeAgents: 1, agents: 1, aiModels: 1, activeFollowUps: 1, followUps: 1, freeUsed: 5, shopProducts: true, shopSite: true, shopUpi: true };
const pay = { level: 'partial', reasons: [{ title: 'Payment problem', fix: 'Add a card', link: 'https://x', blocks: true }] };

test('everything set up works', () => assert.ok(Object.values(decide(good)).every(o => o.state === 'ok')));
test('payment problem stops broadcasts and codes, not replies or customer lists', () => {
  const o = decide({ ...good, meta: pay });
  assert.equal(o['bulk-message'].state, 'off'); assert.match(o['bulk-message'].why, /Payment problem/); assert.equal(o['bulk-message'].fix, 'Add a card');
  assert.equal(o.integrations.state, 'off'); assert.equal(o['follow-ups'].state, 'limited');
  for (const k of ['chats', 'chatbot-builder', 'contacts', 'leads', 'reports']) assert.equal(o[k].state, 'ok', k);
});
test('payment problem with the free replies used up stops replies too', () => assert.equal(decide({ ...good, meta: pay, freeUsed: 1000 }).chats.state, 'off'));
test('blocked, paused or no number stops all messages; lists still open', () => {
  for (const f of [{ meta: { level: 'blocked', reasons: [] } }, { connected: false }, { paused: true }, { dailyLimitReached: true }]) {
    const o = decide({ ...good, ...f }); assert.equal(o.chats.state, 'off'); assert.equal(o['bulk-message'].state, 'off'); assert.equal(o.contacts.state, 'ok');
    assert.ok(o.chats.why && o.chats.fix);
  }
});
test('missing pieces are named', () => {
  const o = decide({ connected: true, meta: { level: 'ok' } });
  for (const k of ['bulk-message', 'chatbot-builder', 'ai-agent-builder', 'follow-ups', 'integrations']) { assert.equal(o[k].state, 'setup', k); assert.ok(o[k].fix, k); }
  assert.match(decide({ ...good, approvedTemplates: 0, waitingTemplates: 1 })['bulk-message'].why, /waiting/);
});
test('limits and usage from Meta', () => {
  assert.deepEqual(['TIER_250', 'TIER_10K', 'TIER_UNLIMITED', null].map(tierSize), [250, 10000, 'unlimited', null]);
  const r = sumPoints([{ pricing_category: 'SERVICE', pricing_type: 'FREE_CUSTOMER_SERVICE', volume: 5, cost: 0 }, { pricing_category: 'SERVICE', pricing_type: 'FREE_ENTRY_POINT', volume: 9, cost: 0 }, { pricing_category: 'MARKETING', pricing_type: 'REGULAR', volume: 10, cost: 8.631 }]);
  assert.equal(r.freeReplies, 5); assert.equal(r.cost, 8.63); assert.equal(r.by.marketing.delivered, 10); assert.equal(r.by.service.free, 14);
});

test('usage on the Businesses page belongs to this month, in the business time zone', () => {
  const a = { metaBilling: { month: '2026-12', freeReplies: 34, tier: 'TIER_10K', cost: 0 } };
  const u = usageView(a, 'Asia/Kolkata', new Date('2026-12-31T18:00:00Z'));
  assert.equal(u.freeLeft, 966); assert.equal(u.limit, 10000); assert.equal(u.renewsOn, '2027-01-01');
  assert.equal(usageView(a, 'Asia/Kolkata', new Date('2026-12-31T18:31:00Z')), null); // already January in India
  assert.equal(usageView({ metaBilling: null }, 'Asia/Kolkata'), null);
  assert.equal(usageView({ metaBilling: { ...a.metaBilling, freeReplies: 1200 } }, 'Asia/Kolkata', new Date('2026-12-05T00:00:00Z')).freeLeft, 0);
});
