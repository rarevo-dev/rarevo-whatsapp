const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const F = require('../src/features');
const { ACTIONS, effectiveBusinessActions } = require('../src/permissions');

test('no list chosen: nothing is limited', () => {
  const all = effectiveBusinessActions('business_admin', null);
  assert.equal(F.capActions(all, null), all);
  assert.equal(F.routeAllowed('POST', '/broadcasts', null), true);
});
test('only approved options keep their actions', () => {
  const a = F.capActions(effectiveBusinessActions('business_admin', null), ['chats']);
  assert.ok(a.has('chats.reply'));
  for (const no of ['customers.view', 'automations.view', 'campaigns.send', 'whatsapp.connect', 'integrations.manage', 'team.manage']) assert.ok(!a.has(no), no);
});
test('an option never adds what the role does not have', () => {
  assert.deepEqual([...F.capActions(new Set(['chats.view']), F.FEATURES.map(f => f.key))], ['chats.view']);
});
test('options that share an action are told apart', () => {
  const only = ['contacts'];
  assert.equal(F.routeAllowed('GET', '/leads', only), false);
  assert.equal(F.routeAllowed('GET', '/LEADS/5', only), false);
  assert.equal(F.routeAllowed('GET', '/records', only), false);
  assert.equal(F.routeAllowed('GET', '/saved-contacts', only), true);
  assert.equal(F.routeAllowed('GET', '/templates', ['bulk-message']), true);
  assert.equal(F.routeAllowed('POST', '/templates', ['bulk-message']), false);
  assert.equal(F.routeAllowed('GET', '/reports/team', ['business-team']), true);
  assert.equal(F.routeAllowed('GET', '/reports/business', ['business-team']), false);
  assert.equal(F.routeAllowed('PUT', '/contact-fields/3', only), false);
  assert.equal(F.routeAllowed('GET', '/contact-fields', only), true);
});
test('a list is cleaned: unknown names refused, needed options added', () => {
  assert.equal(F.cleanFeatures(['chats', 'nope']), null);
  assert.equal(F.cleanFeatures('chats'), null);
  assert.deepEqual(F.cleanFeatures(['support-desk', 'support-desk']), ['chats', 'support-desk', 'support', 'business-team']);
  assert.deepEqual(F.visibleFeatures(['chats', 'pipelines']), ['chats']); // an option that was removed
  for (const p of F.PRESETS) assert.deepEqual(new Set(F.cleanFeatures(p.features)), new Set(p.features), p.key);
});
test('definitions match the permissions, the menu and the database default', () => {
  for (const f of F.FEATURES) for (const a of f.actions) assert.ok(ACTIONS.includes(a), `${f.key}: ${a}`);
  const menu = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/Sidebar.jsx'), 'utf8');
  const ids = [...menu.matchAll(/\{ id: '([^']+)', label/g)].map(m => m[1]).filter(id => !['about', 'services'].includes(id)); // open to every business
  assert.ok(ids.length > 15);
  for (const id of ids) {
    const f = F.FEATURES.find(x => x.key === id);
    assert.ok(f, `no option for menu page ${id}`);
    const need = menu.match(new RegExp(`id: '${id}'[^\\n]*need: \\[([^\\]]*)\\]`))[1];
    assert.ok(f.actions.some(a => need.includes(`'${a}'`)), `${id} would never show in the menu`);
  }
  const sql = fs.readFileSync(path.join(__dirname, '../../db/migrations/085_business_options.sql'), 'utf8');
  assert.deepEqual(JSON.parse(sql.match(/DEFAULT '(\[.*?\])'/)[1]), F.DEFAULT_FEATURES);
});
