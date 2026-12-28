// "Ask a question" and "Save answers" blocks: collect checked answers in a chat
// (name, phone, email, number, date, several options, file) and keep them in Rarevo.
const { readAnswer, nextDays } = require('./answers');
const { choiceOptions, isFiller } = require('./extraNodes');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { safeTz } = require('../util/timezone');

const MAX_TRIES = 1; // one short reminder, then the "Other" exit
const key = (s) => String(s || '').replace(/[^a-z0-9_]/gi, '_').toLowerCase();

async function businessTz() {
  const id = getBusinessId();
  if (!id) return safeTz();
  const { rows } = await runAsPlatform(() => require('../db').query('SELECT timezone FROM coexistence.businesses WHERE id = $1', [id]));
  return safeTz(rows[0] && rows[0].timezone);
}

/** Address staff open to see a customer's file (needs their Rarevo login). */
function fileLink(messageId) {
  const base = String(process.env.APP_URL || process.env.PUBLIC_BASE_URL || process.env.CORS_ORIGIN || '').split(',')[0].trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base) || !messageId) return '';
  return `${base}/api/media/${encodeURIComponent(messageId)}?businessId=${getBusinessId() || ''}`;
}

/** Remember an answer for {{variables}}, the Sheet block and the Save answers block. */
function remember(context, node, value, extra = {}) {
  context.vars = context.vars || {};
  const k = key(node.saveAs);
  if (k) context.vars[k] = extra.link || value;
  const list = Array.isArray(context.vars.__answers) ? context.vars.__answers.filter(a => a.node !== node.id && (!k || a.key !== k)) : [];
  list.push({ node: node.id, key: k, label: String(node.label || node.saveAs || node.question || 'Answer').replace(/_/g, ' ').slice(0, 80), value, ...extra });
  context.vars.__answers = list.slice(-60);
}

async function executeAskNode(client, executionId, node, context, { executeMessageNode }) {
  const hintKey = `__ask_hint_${node.id}`;
  const hint = context.vars && context.vars[hintKey];
  let body = String(node.question || '').trim();
  let msg;
  if (node.answerType === 'multi') {
    body = `${body}\n\n${choiceOptions(node).map((o, i) => `${i + 1}. ${o.title}`).join('\n')}\n\nReply with one or more numbers, for example 1,2`;
  }
  if (hint) msg = { directType: 'text', directData: { body: hint } }; // only the reminder, not the question again
  else if (node.answerType === 'date' && node.showDays !== false && node.dateRule !== 'past' && node.dateRule !== 'any') {
    msg = { directType: 'list', directData: { body: `${body}\n\nChoose a day or type a date.`, button_text: 'Choose a day',
      sections: [{ title: 'Next days', rows: nextDays(await businessTz(), { closed: node.closedDays || [] }) }] } };
  } else msg = { directType: 'text', directData: { body: node.optional ? `${body}\n\n(Type skip to leave this out.)` : body } };
  return executeMessageNode(client, executionId, { ...node, type: 'message', messageMode: 'direct', ...msg,
    waitForReply: true, waitTimeoutHours: node.waitTimeoutHours || 24 }, context);
}

/** The customer replied to an Ask block. Returns the exit to follow: default | again | other, or wait (say nothing). */
async function resolveAskReply(client, node, context, record, { early = false } = {}) {
  context.vars = context.vars || {};
  // Another "Hi", or a message sent before the question arrived, is not an answer: stay silent and keep waiting.
  if (early || (!record.media_url && isFiller(context.message_body))) return { handle: 'wait' };
  const triesKey = `__ask_tries_${node.id}`; const hintKey = `__ask_hint_${node.id}`;
  const r = readAnswer(node, { text: context.message_body, messageType: record.message_type, hasMedia: !!record.media_url, fileName: record.media_filename }, { tz: await businessTz() });
  if (r.ok) {
    delete context.vars[triesKey]; delete context.vars[hintKey];
    const file = node.answerType === 'file' && r.value ? { messageId: record.message_id, link: fileLink(record.message_id) } : {};
    remember(context, node, r.value, file);
    if (node.answerType === 'name' && r.value && node.updateContact !== false) {
      await client.query(
        `INSERT INTO coexistence.contacts (wa_number, contact_number, name, updated_at) VALUES ($1,$2,$3,NOW())
         ON CONFLICT (wa_number, contact_number) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()`,
        [record.wa_number, record.contact_number, r.value]);
      context.contact = { tags: [], custom_fields: {}, contact_number: record.contact_number, ...(context.contact || {}), name: r.value };
    }
    return { handle: 'default', value: r.value };
  }
  const tries = parseInt(context.vars[triesKey] || '0', 10);
  if (tries < MAX_TRIES) { context.vars[triesKey] = String(tries + 1); context.vars[hintKey] = r.hint; return { handle: 'again' }; }
  delete context.vars[triesKey]; delete context.vars[hintKey];
  return { handle: 'other' };
}

async function executeSaveNode(client, executionId, node, context, { logStep }) {
  const answers = ((context.vars && context.vars.__answers) || []).map(({ node: _n, ...a }) => a);
  const form = String(node.formName || 'Answers').trim().slice(0, 80);
  const { rows: ex } = await client.query('SELECT automation_id FROM coexistence.automation_executions WHERE id = $1', [executionId]);
  const { rows } = await client.query(
    `INSERT INTO coexistence.flow_submissions (form_name, automation_id, execution_id, wa_number, contact_number, contact_name, answers)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (execution_id, form_name) DO UPDATE SET answers = EXCLUDED.answers, contact_name = EXCLUDED.contact_name
     RETURNING id`,
    [form, ex[0] ? ex[0].automation_id : null, executionId, context.trigger_data && context.trigger_data.wa_number, context.contact_number,
      (context.contact && (context.contact.name || context.contact.profile_name)) || null, JSON.stringify(answers)]);
  return logStep(client, executionId, node, { form, answers }, { submissionId: Number(rows[0].id) }, 'success');
}

module.exports = { executeAskNode, resolveAskReply, executeSaveNode, remember };
