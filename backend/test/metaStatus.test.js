const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const orig = Module._load;
Module._load = function (req, ...rest) { return req === '../db' ? { query: async () => ({ rows: [] }) } : orig.call(this, req, ...rest); };
const { describe, fromError, paymentOf } = require('../src/services/metaStatus');
Module._load = orig;

const sip = { error_code: 138024, error_description: 'WhatsApp Business calling cannot use SIP because it is not enabled', possible_solution: 'x' };
const pay = { error_code: 141006, error_description: 'There is an error with the payment method. This will block business initiated conversations.', possible_solution: 'add' };
const make = (entities, overall = 'AVAILABLE', extra = {}) => ({ status: 'CONNECTED', quality_rating: 'GREEN', health_status: { can_send_message: overall, entities }, ...extra });

test('all available is ok, with no reasons', () => {
  const r = describe(make([{ entity_type: 'PHONE_NUMBER', can_send_message: 'AVAILABLE' }]));
  assert.equal(r.level, 'ok'); assert.deepEqual(r.reasons, []);
});
test('calling problems are not message problems', () => {
  const r = describe(make([{ entity_type: 'APP', can_send_message: 'AVAILABLE', can_receive_call_sip: 'BLOCKED', errors: [sip] }]));
  assert.equal(r.level, 'ok'); assert.equal(r.reasons.length, 0);
});
test('payment error blocks only what the business starts, and comes first', () => {
  const r = describe(make([
    { entity_type: 'PHONE_NUMBER', can_send_message: 'LIMITED', errors: [sip], additional_info: ['Your display name has not been approved yet. Your message limit will increase after the display name is approved.'] },
    { entity_type: 'WABA', can_send_message: 'BLOCKED', errors: [pay] }], 'BLOCKED'));
  assert.equal(r.level, 'partial');
  assert.deepEqual(r.reasons.map(x => x.code), [141006, 'NAME']);
});
test('payment and another block together is fully blocked', () => {
  const r = describe(make([{ entity_type: 'WABA', can_send_message: 'BLOCKED', errors: [pay, { error_code: 1, error_description: 'Policy violation' }] }], 'BLOCKED'));
  assert.equal(r.level, 'blocked');
});
test('a block without a reason is still shown', () => {
  assert.equal(describe(make([{ entity_type: 'BUSINESS', can_send_message: 'BLOCKED' }], 'BLOCKED')).level, 'blocked');
  assert.equal(describe(make([], 'BLOCKED')).reasons.length, 1);
});
test('only a name or quality warning is limited', () => {
  assert.equal(describe(make([], 'AVAILABLE', { quality_rating: 'RED' })).level, 'limited');
  assert.equal(describe(make([], 'AVAILABLE', { status: 'BANNED' })).level, 'blocked');
});
test('payment: active, not active, or not known', () => {
  const state = (s) => paymentOf(s).state;
  assert.equal(state(describe(make([{ entity_type: 'WABA', can_send_message: 'BLOCKED', errors: [pay] }], 'BLOCKED'))), 'problem');
  assert.equal(state(describe(make([{ entity_type: 'WABA', can_send_message: 'BLOCKED', errors: [pay, { error_code: 1, error_description: 'Policy violation' }] }], 'BLOCKED'))), 'problem');
  assert.equal(state(describe(make([{ entity_type: 'WABA', can_send_message: 'AVAILABLE' }]))), 'active');
  assert.equal(state(describe(make([], 'AVAILABLE', { quality_rating: 'RED' }))), 'active');
  assert.equal(state(fromError(401, { code: 190, message: 'x' })), 'unknown'); // Meta blocks everything and says nothing about payment
  assert.equal(state(null), 'unknown');
});
test('errors from Meta itself', () => {
  assert.match(fromError(400, { code: 200, message: 'API access blocked.' }, '12').reasons[0].link, /apps\/12\//);
  assert.equal(fromError(401, { code: 190, message: 'expired' }).reasons[0].code, 190);
  assert.equal(fromError(500, { code: 2, message: 'Service unavailable' }), null); // busy: says nothing about the number
  assert.equal(fromError(400, { code: 80007, message: 'rate limit' }), null);
});
