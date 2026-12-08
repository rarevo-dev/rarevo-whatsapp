const test = require('node:test');
const assert = require('node:assert');
const { suggestTags, cleanKeywords } = require('../src/routes/categories');

const TAGS = [
  { id: 'h', name: 'HIRING', category_id: 'c1', keywords: ['job', 'intern'] },
  { id: 'b', name: 'BAGS', category_id: 'c2', keywords: ['bag', 'purse'] },
  { id: 'b2', name: 'SHOES', category_id: 'c2', keywords: ['shoe'] },
];

test('suggests the tag whose keyword is in the messages', () => {
  const s = suggestTags(TAGS, ['Is there any job for web developer intern?'], []);
  assert.deepStrictEqual(s.map(x => x.id), ['h']);
  assert.deepStrictEqual(s[0].matched.sort(), ['intern', 'job']);
});

test('matches whole words only, any case', () => {
  assert.strictEqual(suggestTags(TAGS, ['jobless people'], []).length, 0);
  assert.strictEqual(suggestTags(TAGS, ['Need a BAG please'], [])[0].id, 'b');
});

test('skips tags the contact already has and keeps one per category', () => {
  assert.strictEqual(suggestTags(TAGS, ['job'], [{ id: 'h' }]).length, 0);
  const s = suggestTags(TAGS, ['bag', 'purse', 'shoe'], []);
  assert.deepStrictEqual(s.map(x => x.id), ['b']);
});

test('cleanKeywords trims, lowercases and dedupes', () => {
  assert.deepStrictEqual(cleanKeywords(' Job, job ,Intern,,'), ['job', 'intern']);
  assert.strictEqual(cleanKeywords(undefined), null);
});
