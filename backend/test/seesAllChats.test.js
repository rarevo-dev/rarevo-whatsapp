const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
// access.js requires ../db (pg); stub it so this unit test runs without the database driver.
const origLoad = Module._load;
Module._load = function (req, parent, ...rest) {
  if (req === '../db' && parent && /middleware/.test(parent.filename)) return { query: async () => ({ rows: [] }) };
  return origLoad.call(this, req, parent, ...rest);
};
const { seesAllChats } = require('../src/middleware/access');
Module._load = origLoad;

test('platform admin sees all chats', () => assert.equal(seesAllChats({ user: { role: 'admin' } }), true));
test('business manager and supervisor see all chats', () => {
  assert.equal(seesAllChats({ user: { role: 'user' }, businessRole: 'business_manager', businessActions: new Set() }), true);
  assert.equal(seesAllChats({ user: { role: 'user' }, businessRole: 'supervisor', businessActions: new Set() }), true);
});
test('member with chats.assign sees the unassigned queue', () =>
  assert.equal(seesAllChats({ user: { role: 'user' }, businessRole: 'support_agent', businessActions: new Set(['chats.assign']) }), true));
test('member without chats.assign is limited to assigned chats', () =>
  assert.equal(seesAllChats({ user: { role: 'user' }, businessRole: 'support_agent', businessActions: new Set(['chats.view']) }), false));
test('no business context means no blanket access', () =>
  assert.equal(seesAllChats({ user: { role: 'user' } }), false));
