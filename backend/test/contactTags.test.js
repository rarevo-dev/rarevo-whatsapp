const test = require('node:test');
const assert = require('node:assert');
const { stampTags, withTag } = require('../src/services/contactTags');

test('stampTags keeps old dates and stamps new tags', () => {
  const prev = [{ id: 'a', category_id: 'c1', addedAt: '2026-12-01T00:00:00.000Z' }, { id: 'old', category_id: 'c3' }];
  const next = stampTags(prev, [{ id: 'a', category_id: 'c1' }, { id: 'b', category_id: 'c2' }, { id: 'old', category_id: 'c3' }]);
  assert.strictEqual(next[0].addedAt, '2026-12-01T00:00:00.000Z');
  assert.ok(next[1].addedAt && Date.now() - Date.parse(next[1].addedAt) < 5000);
  assert.strictEqual(next[2].addedAt, null); // existed before dates were tracked
});

test('withTag replaces the tag in the same category and dates it', () => {
  const { tags, changed } = withTag([{ id: 'x', category_id: 'c1' }, { id: 'y', category_id: 'c2' }], { id: 'z', name: 'Paid', color: '#000', category_id: 'c1' });
  assert.strictEqual(changed, true);
  assert.deepStrictEqual(tags.map(t => t.id).sort(), ['y', 'z']);
  assert.ok(tags.find(t => t.id === 'z').addedAt);
  assert.strictEqual(withTag(tags, { id: 'z', category_id: 'c1' }).changed, false);
});
