const test = require('node:test');
const assert = require('node:assert');
const OH = require('../src/services/officeHours');

const days = (on, open = '09:00', close = '18:00') => Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map(k => [k, { on, open, close }]));
const ist = (iso) => new Date(iso + '+05:30');

test('office hours off → always open', () => {
  assert.strictEqual(OH.isOpen({ enabled: false }, ist('2026-12-08T03:00:00')), true);
});

test('weekday 09–18 in IST', () => {
  const s = { enabled: true, timezone: 'Asia/Kolkata', days: days(true) };
  assert.strictEqual(OH.isOpen(s, ist('2026-12-08T10:00:00')), true);
  assert.strictEqual(OH.isOpen(s, ist('2026-12-08T08:59:00')), false);
  assert.strictEqual(OH.isOpen(s, ist('2026-12-08T18:00:00')), false);
});

test('closed day and default Sunday off', () => {
  const s = OH.normalize({ enabled: true, timezone: 'Asia/Kolkata' });
  assert.strictEqual(s.days['0'].on, false);
  assert.strictEqual(OH.isOpen(s, ist('2026-12-06T11:00:00')), false); // Sunday
});

test('overnight shift 22:00–02:00 covers after midnight', () => {
  const s = { enabled: true, timezone: 'Asia/Kolkata', days: days(true, '22:00', '02:00') };
  assert.strictEqual(OH.isOpen(s, ist('2026-12-08T23:30:00')), true);
  assert.strictEqual(OH.isOpen(s, ist('2026-12-09T01:30:00')), true);
  assert.strictEqual(OH.isOpen(s, ist('2026-12-09T03:00:00')), false);
});

test('nextOpen finds the next morning', () => {
  const s = { enabled: true, timezone: 'Asia/Kolkata', days: days(true) };
  const n = OH.nextOpen(s, ist('2026-12-08T20:00:00'));
  assert.strictEqual(n.toISOString(), ist('2026-12-09T09:00:00').toISOString());
});

test('bad input is cleaned', () => {
  const s = OH.normalize({ enabled: true, timezone: 'Not/AZone', days: { 1: { on: true, open: '25:00', close: 'x' } }, closedMessage: '  ' });
  assert.strictEqual(s.timezone, 'Asia/Kolkata');
  assert.strictEqual(s.days['1'].open, '09:00');
  assert.strictEqual(s.closedMessage, OH.DEFAULT_MESSAGE);
});
