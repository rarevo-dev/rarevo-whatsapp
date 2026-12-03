// Marketing message categories: normalising, similarity, detecting repeated
// wording across customers, and matching a message to a saved category.
const test = require('node:test');
const assert = require('node:assert');
const { normalize, similarity, matchCategory, detectFormats, keywordHit } = require('../src/services/messageCategories');

test('normalize drops case, emoji, punctuation, links and long numbers', () => {
  assert.strictEqual(normalize('Hi!! I want the PRICE 😊'), 'hi i want the price');
  assert.strictEqual(normalize('See https://shop.in/x?y=1 now'), 'see url now');
  assert.strictEqual(normalize('call 9876543210 pls'), 'call num pls');
  assert.strictEqual(normalize(''), '');
  assert.strictEqual(normalize(null), '');
});

test('similarity compares against the longer message', () => {
  assert.strictEqual(similarity('Hello, I want to know more about jute bags', 'hello i want to know more about jute bags'), 1);
  assert.ok(similarity('Hello! I want to know more about jute bags', 'Hello I want to know more about this jute bag offer') >= 0.6);
  assert.ok(similarity('hi', 'Hello I want to know more about jute bags') < 0.2);
  assert.strictEqual(similarity('', 'x y'), 0);
});

test('keywordHit matches whole words and phrases only', () => {
  assert.ok(keywordHit(normalize('What is the price?'), 'price'));
  assert.ok(keywordHit(normalize('need bulk order quote'), 'bulk order'));
  assert.ok(!keywordHit(normalize('priceless'), 'price'));
});

test('matchCategory: similar wording, exact, keywords and priority', () => {
  const cats = [
    { id: 1, match_mode: 'similar', threshold: 0.8, samples: ['Hello! I want to know more about jute bags'], keywords: [] },
    { id: 2, match_mode: 'keywords', samples: [], keywords: ['refund', 'not received'] },
    { id: 3, match_mode: 'exact', samples: ['JB-QR offer'], keywords: [] },
    { id: 4, active: false, match_mode: 'similar', samples: ['hello i want to know more about jute bags'], keywords: [] },
  ];
  assert.deepStrictEqual(matchCategory('hello i want to know more about jute bags 🙂', cats).id, 1);
  assert.strictEqual(matchCategory('My order was not received yet', cats).id, 2);
  assert.strictEqual(matchCategory('jb qr OFFER', cats).id, 3);
  assert.strictEqual(matchCategory('ok', cats), null);
  assert.strictEqual(matchCategory('Yes', cats), null);
  // two categories hit with the same score → higher priority wins
  const two = [{ id: 'a', keywords: ['price'], priority: 0 }, { id: 'b', keywords: ['price'], priority: 5 }];
  assert.strictEqual(matchCategory('price please', two).id, 'b');
});

test('detectFormats groups the same pre-filled text sent by many customers', () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push({ text: i % 2 ? 'Hello! Can I get more info on this?' : 'Hello! Can I get more info on this', contact: '91' + i, at: '2026-12-0' + (1 + (i % 3)) + 'T10:00:00Z', fromAd: i < 4 });
  for (let i = 0; i < 2; i++) rows.push({ text: 'Do you deliver to Pune city', contact: '80' + i });
  rows.push({ text: 'yes', contact: '1' }, { text: 'ok', contact: '2' }, { text: 'ok', contact: '3' }, { text: 'ok', contact: '4' });
  const f = detectFormats(rows, { minContacts: 3 });
  assert.strictEqual(f.length, 1, 'only the repeated pre-filled message, not short words or 2-customer texts');
  assert.strictEqual(f[0].contacts, 6);
  assert.strictEqual(f[0].messages, 6);
  assert.strictEqual(f[0].fromAd, 4);
  assert.strictEqual(f[0].variantCount, 2);
  assert.ok(f[0].first < f[0].last);
});

test('detectFormats merges near-identical wording and counts each customer once', () => {
  const rows = [
    { text: 'Hi I am interested in your jute bags offer', contact: 'a' },
    { text: 'hi, I am interested in your jute bags offer!!', contact: 'b' },
    { text: 'Hi I am interested in your jute bag offer', contact: 'c' },
    { text: 'Hi I am interested in your jute bags offer', contact: 'a' },
  ];
  const f = detectFormats(rows, { minContacts: 3, threshold: 0.8 });
  assert.strictEqual(f.length, 1);
  assert.strictEqual(f[0].contacts, 3);
  assert.strictEqual(f[0].messages, 4);
});
