const test = require('node:test');
const assert = require('node:assert/strict');
const { readAnswer, nextDays } = require('../src/engine/answers');
const { LIBRARY, build } = require('../src/library/automations');
const { validateWorkflow } = require('../src/engine/extraNodes');

const at = { tz: 'Asia/Kolkata', now: new Date('2026-12-28T20:00:00Z') }; // already 29 Dec in India (Tuesday)
const read = (node, text, more = {}) => readAnswer(node, { text, messageType: 'text', ...more }, at);
const val = (type, text, extra) => { const r = read({ answerType: type, ...extra }, text); return r.ok ? r.value : null; };

test('name', () => {
  assert.equal(val('name', 'My name is  Asha Rao.'), 'Asha Rao');
  assert.equal(val('name', 'స్వాతి'), 'స్వాతి');
  for (const bad of ['hi', 'menu', '12345', 'price?', 'I want to know the price of your website']) assert.equal(val('name', bad), null, bad);
});
test('phone and email', () => {
  assert.equal(val('phone', '98765 43210'), '919876543210');
  assert.equal(val('phone', '+91 98765-43210'), '919876543210');
  assert.equal(val('phone', '12345'), null);
  assert.equal(val('email', 'it is Asha@Gmail.com.'), 'asha@gmail.com');
  assert.equal(val('email', 'asha@gmail'), null);
});
test('number with limits', () => {
  assert.equal(val('number', 'Rs 25,000'), '25000');
  assert.equal(val('number', '3 years', { min: 0, max: 60 }), '3');
  assert.equal(val('number', '99', { min: 0, max: 60 }), null);
  assert.equal(val('number', 'ten'), null);
});
test('dates are day first, real and not in the past', () => {
  assert.equal(val('date', '31/12/2026'), '31 Dec 2026');
  assert.equal(val('date', 'Tue, 29 Dec 2026'), '29 Dec 2026');
  assert.equal(val('date', 'tomorrow'), '30 Dec 2026');
  assert.equal(val('date', 'friday'), '1 Jan 2027');
  assert.equal(val('date', '5 jan'), '5 Jan 2027');
  assert.equal(val('date', '31/02/2027'), null);
  assert.equal(val('date', '28/12/2026'), null);
  assert.equal(val('date', '3/1/2027', { closedDays: [0] }), null);
  assert.equal(val('date', '25/12/2000', { dateRule: 'past' }), '25 Dec 2000');
});
test('several options', () => {
  const o = { options: [{ title: 'Web' }, { title: 'SEO' }, { title: 'Ads' }] };
  assert.equal(val('multi', '3, 1', o), 'Web, Ads');
  assert.equal(val('multi', 'seo and ads', o), 'SEO, Ads');
  assert.equal(val('multi', '1,4', o), null);
});
test('file and skip', () => {
  assert.equal(read({ answerType: 'file' }, 'cv.pdf', { messageType: 'document', hasMedia: true, fileName: 'cv.pdf' }).value, 'cv.pdf');
  assert.equal(read({ answerType: 'file' }, 'later').ok, false);
  assert.equal(read({ answerType: 'text' }, 'Voice message', { messageType: 'audio', hasMedia: true }).ok, false);
  assert.deepEqual(read({ answerType: 'email', optional: true }, 'skip'), { ok: true, value: '' });
});
test('day list skips closed days and fits WhatsApp limits', () => {
  const d = nextDays(at.tz, { closed: [0], now: at.now });
  assert.equal(d.length, 7);
  assert.ok(d.every(x => !x.title.startsWith('Sun') && x.title.length <= 24));
});
test('every ready-made flow is valid, with and without a sheet', () => {
  for (const item of LIBRARY) for (const sheet of [null, { googleAccountId: 1, spreadsheetId: 's', sheetName: 't' }]) {
    const { errors, warnings } = validateWorkflow(build(item, { sheet }));
    assert.deepEqual([errors, warnings], [[], []], item.key);
    for (const n of build(item).nodes.filter(x => x.type === 'choice')) for (const o of n.options || []) assert.ok(o.title.length <= 24, o.title);
  }
});

test('words match whole words only', () => {
  const { hasAnyWord } = require('../src/engine/automationEngine');
  assert.equal(hasAnyWord('Hi, I saw you on WhatsApp and I am happy', 'app, website'), false);
  assert.equal(hasAnyWord('need an APP!', 'app, website'), true);
  assert.equal(hasAnyWord('need digital-marketing', 'digital marketing'), true);
  assert.equal(hasAnyWord('hello', ''), false);
});

test('new-customer flow: every option leads somewhere and only existing tags are used', () => {
  const item = LIBRARY.find(i => i.key === 'new_customer');
  const cfg = build(item, { tags: ['WEBSITE'] });
  for (const n of cfg.nodes.filter(x => x.type === 'choice')) for (const h of [...n.options.map(o => `opt_${o.id}`), 'other']) {
    assert.ok(cfg.edges.some(e => e.from === n.id && e.fromHandle === h), `${n.id} ${h}`);
  }
  const tags = cfg.nodes.flatMap(n => n.actions || []).filter(a => a.kind === 'Add Tag').map(a => a.value);
  assert.deepEqual([...new Set(tags)], ['WEBSITE']);
  assert.equal(cfg.nodes[0].runLimit, 'once');
});
