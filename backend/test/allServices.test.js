const test = require('node:test');
const assert = require('node:assert');
const { buildAllServices, SERVICES } = require('../src/library/allServices');
const cfg = buildAllServices({ tags: ['WEBSITE', 'MARKETING'] });
const node = (id) => cfg.nodes.find(n => n.id === id);

test('every option fits on WhatsApp and is not cut', () => {
  for (const n of cfg.nodes.filter(x => x.type === 'choice')) {
    assert.ok(n.options.length >= 2 && n.options.length <= 10, n.id);
    assert.equal(new Set(n.options.map(o => o.title)).size, n.options.length, n.id);
    for (const o of n.options) assert.ok([...o.title].length <= (n.options.length <= 3 ? 20 : 24), `${n.id}: ${o.title}`);
  }
});
test('every option leads somewhere, every step exists and can be reached', () => {
  const ids = new Set(cfg.nodes.map(n => n.id)); assert.equal(ids.size, cfg.nodes.length);
  for (const e of cfg.edges) assert.ok(ids.has(e.from) && ids.has(e.to), `${e.from} -> ${e.to}`);
  for (const n of cfg.nodes.filter(x => x.type === 'choice')) for (const h of [...n.options.map(o => `opt_${o.id}`), 'other']) assert.equal(cfg.edges.filter(e => e.from === n.id && e.fromHandle === h).length, 1, `${n.id} ${h}`);
  const seen = new Set(); const go = (id) => { if (seen.has(id)) return; seen.add(id); cfg.edges.filter(e => e.from === id).forEach(e => go(e.to)); }; go('start');
  assert.deepEqual(cfg.nodes.filter(n => !seen.has(n.id)).map(n => n.id), []);
});
test('no service asks more than five taps and the name', () => {
  const longest = (id) => { const n = node(id); const own = ['choice', 'ask'].includes(n.type) ? 1 : 0; const next = cfg.edges.filter(e => e.from === id).map(e => longest(e.to)); return own + (next.length ? Math.max(...next) : 0); };
  for (const s of SERVICES) assert.ok(1 + longest(`set_${s.key}`) <= 6, s.key);
});

const { buildThreeButtons } = require('../src/library/threeButtons');
for (const start of ['new', 'hi']) test(`3 buttons (${start}): never a list, nothing cut, no dead ends`, () => {
  const c = buildThreeButtons({ tags: ['WEBSITE', 'MARKETING'], start }); const ids = new Set(c.nodes.map(n => n.id)); assert.equal(ids.size, c.nodes.length);
  for (const n of c.nodes.filter(x => x.type === 'choice')) {
    assert.ok(n.options.length <= 3, n.id); for (const o of n.options) assert.ok([...o.title].length <= 20, `${n.id}: ${o.title}`);
    for (const h of [...n.options.map(o => `opt_${o.id}`), 'other']) assert.equal(c.edges.filter(e => e.from === n.id && e.fromHandle === h).length, 1, `${n.id} ${h}`);
  }
  for (const e of c.edges) assert.ok(ids.has(e.from) && ids.has(e.to), `${e.from} -> ${e.to}`);
  const seen = new Set(); const go = (id) => { if (!seen.has(id)) { seen.add(id); c.edges.filter(e => e.from === id).forEach(e => go(e.to)); } }; go('start');
  assert.deepEqual([...ids].filter(id => !seen.has(id)), []);
});
