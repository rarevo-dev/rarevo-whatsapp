const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const orig = Module._load;
Module._load = function (req, parent, ...rest) {
  if (req === '../db') return { query: async () => ({ rows: [] }) };
  return orig.call(this, req, parent, ...rest);
};
const { classifyMetaError } = require('../src/services/accountHealth');
Module._load = orig;
const e = (status, code) => ({ status, metaError: code == null ? null : { code } });

test('token problems mark the number', () => assert.equal(classifyMetaError(e(401, 190)), 'invalid_token'));
test('rate limits are rate_limited', () => assert.equal(classifyMetaError(e(400, 80007)), 'rate_limited'));
test('one bad request does NOT mark the number', () => {
  assert.equal(classifyMetaError(e(400, 100)), null);        // Invalid parameter (e.g. template edit)
  assert.equal(classifyMetaError(e(400, 132001)), null);     // template does not exist
  assert.equal(classifyMetaError(e(400, 131047)), null);     // 24-hour window
});
test('account-level problems mark the number', () => {
  assert.equal(classifyMetaError(e(400, 133010)), 'unknown_error'); // not registered
  assert.equal(classifyMetaError(e(500, null)), 'unknown_error');
});
