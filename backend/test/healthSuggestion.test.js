const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const orig = Module._load;
Module._load = function (req, parent, ...rest) {
  if (req === '../db') return { query: async () => ({ rows: [] }) };
  if (req === '../tenant') return { runAsPlatform: (fn) => fn() };
  return orig.call(this, req, parent, ...rest);
};
const { suggestion, CATEGORIES } = require('../src/services/healthIssues');
Module._load = orig;

test('maps Meta error codes to fixes', () => {
  assert.match(suggestion('message', '[131047] Re-engagement message'), /24 hours/);
  assert.match(suggestion('message', '[132001] Template name does not exist'), /approved template/);
  assert.match(suggestion('number', 'Error validating access token', 'invalid_token'), /token/);
});
test('falls back per category', () => {
  assert.match(suggestion('template', 'REJECTED: INVALID_FORMAT'), /resubmit|submit again/);
  assert.match(suggestion('automation', 'something'), /Executions/);
});
test('has the error categories the Errors page shows', () => {
  const keys = CATEGORIES.map(c => c.key);
  for (const k of ['number', 'message', 'automation', 'template']) assert.ok(keys.includes(k), k);
  assert.strictEqual(new Set(keys).size, keys.length, 'no duplicate categories');
});
