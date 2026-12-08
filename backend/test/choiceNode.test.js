const test = require('node:test');
const assert = require('node:assert');
const { matchChoice, resolveChoiceReply, validateWorkflow } = require('../src/engine/extraNodes');

const opts = [{ id: 'a', title: 'Bags' }, { id: 'b', title: 'Website' }, { id: 'c', title: 'Hiring' }, { id: 'd', title: 'Talk to support' }];

test('matches number, tapped title, typed words', () => {
  assert.equal(matchChoice(opts, '4').id, 'd');
  assert.equal(matchChoice(opts, ' 2. ').id, 'b');
  assert.equal(matchChoice(opts, 'option 3').id, 'c');
  assert.equal(matchChoice(opts, '1️⃣').id, 'a');
  assert.equal(matchChoice(opts, 'Talk to support').id, 'd');
  assert.equal(matchChoice(opts, 'i want bags please').id, 'a');
  assert.equal(matchChoice(opts, '9'), null);
  assert.equal(matchChoice(opts, 'hello'), null);
});

test('reply picks the option exit and saves {{choice}}', () => {
  const ctx = { message_body: '4', vars: {} };
  const r = resolveChoiceReply({ id: 'n1', options: opts, saveAs: 'interest' }, ctx);
  assert.equal(r.handle, 'opt_d');
  assert.equal(ctx.vars.choice, 'Talk to support');
  assert.equal(ctx.vars.choice_number, '4');
  assert.equal(ctx.vars.interest, 'Talk to support');
});

test('wrong answer asks again twice, then goes to other', () => {
  const ctx = { message_body: 'xyz', vars: {} };
  const node = { id: 'n1', options: opts };
  assert.equal(resolveChoiceReply(node, ctx).handle, 'again');
  assert.equal(resolveChoiceReply(node, ctx).handle, 'again');
  assert.equal(resolveChoiceReply(node, ctx).handle, 'other');
});

test('validation knows choice and sheet blocks', () => {
  const cfg = { nodes: [
    { id: 't', type: 'trigger', triggerKind: 'newContact' },
    { id: 'c', type: 'choice', question: '', options: [{ id: 'x', title: 'One' }] },
    { id: 's', type: 'sheet', columns: [] },
  ], edges: [{ id: 'e1', from: 't', to: 'c' }, { id: 'e2', from: 'c', to: 's', fromHandle: 'opt_x' }] };
  const { errors } = validateWorkflow(cfg);
  const msgs = errors.map(e => e.message).join(' | ');
  assert.match(msgs, /type the question/);
  assert.match(msgs, /at least 2 options/);
  assert.match(msgs, /Google account/);
  assert.doesNotMatch(msgs, /Unknown block/);
});
