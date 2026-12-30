const test = require('node:test');
const assert = require('node:assert');
const F = require('../src/features');
test('every category has valid options, and OTP only opens nothing else', () => {
  for (const c of F.CATEGORIES) assert.deepEqual(new Set(F.cleanFeatures(c.features)), new Set(c.features), c.key);
  const otp = F.CATEGORIES.find(c => c.key === 'otp').features;
  for (const p of ['/chats', '/leads', '/chatbots', '/broadcasts', '/customers', '/templates', '/records', '/dashboard']) assert.equal(F.routeAllowed('GET', p, otp), p === '/chats', p); // /chats is no address of the server
  assert.equal(F.routeAllowed('POST', '/otp-panel/apps', otp), true); assert.equal(F.routeAllowed('GET', '/otp-panel/codes', ['chats']), false);
  assert.ok(!F.featureCatalog().some(f => f.key === 'otp'));
});
