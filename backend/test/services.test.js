const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { SERVICES, cleanServices } = require('../src/library/services');
const { KINDS } = require('../src/routes/appMessages');
const { TEMPLATES } = require('../src/library/templates');

test('the home page, the form and the server know the same services', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../frontend/src/serviceList.js'), 'utf8').split('export const CONNECT')[0];
  assert.deepEqual([...src.matchAll(/key: '([a-z]+)', label: '([^']+)'/g)].map(m => [m[1], m[2]]), Object.entries(SERVICES));
});
test('only known services are kept, once', () => {
  assert.deepEqual(cleanServices(['otp', 'otp', 'x', null, 'constructor', 'ai']), ['otp', 'ai']);
  assert.deepEqual(cleanServices('otp'), []);
});
test('every ready-made message exists and each of its places has a name', () => {
  for (const [k, v] of Object.entries(KINDS)) {
    if (!v.ready) continue;
    const t = TEMPLATES.find(x => x.key === v.ready); assert.ok(t, k);
    assert.deepEqual([...new Set(t.body.match(/\{\{(\d+)\}\}/g).map(x => x.replace(/\D/g, '')))].sort(), Object.keys(v.fields).sort(), k);
    assert.equal(t.category === 'MARKETING', !!v.promo, k);
  }
});
