const test = require('node:test');
const assert = require('node:assert/strict');
const { parseChatExport, zonedToUtc } = require('../src/util/chatExport');

test('Android export: day first, no seconds, notices skipped, long messages kept whole', () => {
  const { messages, senders } = parseChatExport([
    '17/12/2026, 2:06\u202fpm - Messages and calls are end-to-end encrypted. Learn more.',
    '17/12/2026, 2:06\u202fpm - Asha: Hi, price?',
    '17/12/2026, 2:07\u202fpm - Rarevo India: Rs 500',
    'Delivery: free',
    '18/12/2026, 12:05\u202fam - Asha: <Media omitted>',
  ].join('\n'));
  assert.deepEqual(senders, ['Asha', 'Rarevo India']);
  assert.equal(messages.length, 3);
  assert.equal(messages[0].timestamp.toISOString(), '2026-12-17T08:36:00.000Z');
  assert.equal(messages[1].body, 'Rs 500\nDelivery: free');
  assert.equal(messages[2].media, true);
  assert.equal(messages[2].timestamp.toISOString(), '2026-12-17T18:35:00.000Z');
});

test('iPhone export: brackets, seconds and hidden marks', () => {
  const { messages } = parseChatExport('[05/12/26, 9:01:07 AM] +91 98765 43210: Hello\r\n\u200e[05/12/26, 9:02:00 AM] Rarevo: \u200eimage omitted');
  assert.equal(messages[0].sender, '+91 98765 43210');
  assert.equal(messages[0].timestamp.toISOString(), '2026-12-05T03:31:07.000Z');
  assert.equal(messages[1].media, true);
});

test('month-first and 24-hour files', () => {
  assert.equal(parseChatExport('12/28/26, 14:06 - A: x').messages[0].timestamp.toISOString(), '2026-12-28T08:36:00.000Z');
  assert.equal(parseChatExport('28.12.26, 14:06 - A: x').messages[0].timestamp.toISOString(), '2026-12-28T08:36:00.000Z');
});

test('a line inside a message that merely starts with a date is not a new message', () => {
  assert.equal(parseChatExport('28/12/2026, 14:06 - A: dates:\n29/12/2026, 10:00 slot').messages.length, 1);
});

test('text that is not a chat gives no messages', () => {
  assert.equal(parseChatExport('name,phone\nA,1').messages.length, 0);
});

test('daylight saving zones', () => {
  assert.equal(zonedToUtc(2026, 7, 1, 12, 0, 0, 'Europe/London').toISOString(), '2026-07-01T11:00:00.000Z');
  assert.equal(zonedToUtc(2026, 12, 1, 12, 0, 0, 'Europe/London').toISOString(), '2026-12-01T12:00:00.000Z');
});
