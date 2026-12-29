// Real handlers for the automation blocks that used to be log-only:
// API call, Human handoff, AI step, Sub-flow, timed Delay, plus workflow validation.
// They share the engine's logStep/resolveVariables (passed in to avoid a require cycle).
const dns = require('dns').promises;
const net = require('net');
const pool = require('../db');
const { safeCell } = require('../util/spreadsheet');

// ── Validation ────────────────────────────────────────────────────────────
const KNOWN = new Set(['trigger', 'message', 'condition', 'delay', 'action', 'api', 'handoff', 'ai', 'subflow', 'choice', 'sheet', 'ask', 'save', 'shop']);
/** Returns { errors: [{nodeId, message}], warnings: [...] } */
function validateWorkflow(config, { automationId, otherIds = [] } = {}) {
  const errors = []; const warnings = [];
  const nodes = Array.isArray(config && config.nodes) ? config.nodes : [];
  const edges = Array.isArray(config && config.edges) ? config.edges : [];
  const byId = new Map(nodes.map(n => [n.id, n]));
  const triggers = nodes.filter(n => n.type === 'trigger');
  if (triggers.length === 0) errors.push({ message: 'Add a trigger (what starts this automation).' });
  if (triggers.length > 1) errors.push({ message: 'Only one trigger is allowed per automation.' });
  for (const n of nodes) {
    const label = n.title || n.type;
    if (!KNOWN.has(n.type)) errors.push({ nodeId: n.id, message: `Unknown block type "${n.type}".` });
    if (n.type === 'trigger' && (n.triggerKind || 'keyword') === 'keyword' && !String(n.keyword || '').trim()) errors.push({ nodeId: n.id, message: 'Keyword trigger needs a keyword.' });
    if (n.type === 'message') {
      const dd = n.directData || {};
      if ((n.messageMode || 'template') === 'template' ? !n.templateId : !(dd.body || dd.url || dd.mediaLibraryId || dd.buttons || dd.sections || dd.latitude)) errors.push({ nodeId: n.id, message: `"${label}": message has no content or template.` });
    }
    if (n.type === 'condition') {
      if (!(n.rules || []).length) errors.push({ nodeId: n.id, message: `"${label}": add at least one rule.` });
      if (!edges.some(e => e.from === n.id && (e.fromHandle === 'yes' || e.fromHandle === 'no'))) warnings.push({ nodeId: n.id, message: `"${label}": neither the Yes nor the No branch is connected.` });
    }
    if (n.type === 'delay' && (n.delayMode || 'duration') === 'duration' && !(parseInt(n.waitValue, 10) > 0)) errors.push({ nodeId: n.id, message: `"${label}": enter how long to wait.` });
    if (n.type === 'api') {
      const url = String(n.apiUrl || n.url || '');
      if (!/^https?:\/\//i.test(url.replace(/\{\{[^}]+\}\}/g, 'x'))) errors.push({ nodeId: n.id, message: `"${label}": enter a full http(s) URL.` });
    }
    if (n.type === 'subflow') {
      const fid = String(n.flowId || '');
      if (!fid) errors.push({ nodeId: n.id, message: `"${label}": choose the automation to run.` });
      else if (automationId && fid === String(automationId)) errors.push({ nodeId: n.id, message: `"${label}": an automation cannot run itself.` });
      else if (otherIds.length && !otherIds.map(String).includes(fid)) errors.push({ nodeId: n.id, message: `"${label}": the selected automation no longer exists.` });
    }
    if (n.type === 'choice') {
      const opts = choiceOptions(n);
      if (!String(n.question || '').trim()) errors.push({ nodeId: n.id, message: `"${label}": type the question.` });
      if (opts.length < 2) errors.push({ nodeId: n.id, message: `"${label}": add at least 2 options.` });
      if (opts.length > 10) errors.push({ nodeId: n.id, message: `"${label}": at most 10 options.` });
      opts.forEach((o, i) => { if (!edges.some(e => e.from === n.id && e.fromHandle === `opt_${o.id}`)) warnings.push({ nodeId: n.id, message: `"${label}": option ${i + 1} (${o.title}) is not connected.` }); });
    }
    if (n.type === 'ask') {
      if (!String(n.question || '').trim()) errors.push({ nodeId: n.id, message: `"${label}": type the question.` });
      if (n.answerType === 'multi' && choiceOptions(n).length < 2) errors.push({ nodeId: n.id, message: `"${label}": add at least 2 options.` });
      if (!edges.some(e => e.from === n.id && (e.fromHandle || 'default') === 'default')) warnings.push({ nodeId: n.id, message: `"${label}": nothing happens after the answer. Connect the next step.` });
    }
    if (n.type === 'save' && !String(n.formName || '').trim()) errors.push({ nodeId: n.id, message: `"${label}": type a name for the list.` });
    if (n.type === 'sheet') {
      if (!n.googleAccountId || !n.spreadsheetId || !n.sheetName) errors.push({ nodeId: n.id, message: `"${label}": choose the Google account, sheet and tab.` });
      if (!(n.columns || []).some(c => String(c || '').trim())) errors.push({ nodeId: n.id, message: `"${label}": add at least one column.` });
    }
    if (n.type === 'action' && !(n.actions || []).length) warnings.push({ nodeId: n.id, message: `"${label}": no actions configured.` });
  }
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) errors.push({ message: 'A connection points to a block that no longer exists.' });
  }
  // Reachability + loops (the walker stops at repeated nodes, so a loop would silently end the flow).
  if (triggers.length === 1) {
    const seen = new Set(); const stack = new Set(); let loop = false;
    const dfs = (id) => { if (stack.has(id)) { loop = true; return; } if (seen.has(id)) return; seen.add(id); stack.add(id); edges.filter(x => x.from === id).forEach(x => dfs(x.to)); stack.delete(id); };
    dfs(triggers[0].id);
    if (loop) errors.push({ message: 'The flow loops back on itself. Remove the connection that goes back to an earlier block.' });
    nodes.filter(n => !seen.has(n.id)).forEach(n => warnings.push({ nodeId: n.id, message: `"${n.title || n.type}" is not connected to the trigger and will never run.` }));
  }
  return { errors, warnings };
}

// ── API call (with SSRF protection, timeout, retries) ─────────────────────
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:') && privateIp(l.slice(7));
}
async function assertPublicUrl(url) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http(s) URLs are allowed');
  if (process.env.AUTOMATION_API_ALLOW_PRIVATE === 'true') return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => privateIp(a.address))) throw new Error(`Blocked: ${host} is a private/internal address`);
  return u;
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function executeAPINode(client, executionId, node, context, { logStep, resolveVariables }) {
  const method = String(node.method || 'POST').toUpperCase();
  const url = resolveVariables(String(node.apiUrl || node.url || ''), context);
  const headers = {};
  const rawHeaders = node.headers || {};
  for (const [k, v] of Object.entries(Array.isArray(rawHeaders) ? Object.fromEntries(rawHeaders.map(h => [h.key, h.value])) : rawHeaders)) {
    if (k) headers[k] = resolveVariables(String(v), context);
  }
  let body;
  if (method !== 'GET' && method !== 'HEAD' && node.body) {
    body = resolveVariables(String(node.body), context);
    if (/^\s*[[{]/.test(body)) { try { JSON.parse(body); } catch { body = null; } if (body && !Object.keys(headers).some(h => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json'; }
  }
  const retries = Math.min(5, Math.max(0, parseInt(node.retries ?? 2, 10)));
  const timeoutMs = Math.min(30000, Math.max(1000, parseInt(node.timeoutMs || 15000, 10)));
  let attempt = 0; let last = null;
  while (attempt <= retries) {
    attempt++;
    try {
      await assertPublicUrl(url);
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
      const started = Date.now();
      const res = await fetch(url, { method, headers, body: body || undefined, signal: ctl.signal, redirect: 'manual' });
      clearTimeout(t);
      const text = await res.text();
      let data = text; try { data = JSON.parse(text); } catch { /* keep text */ }
      last = { ok: res.status >= 200 && res.status < 300, status: res.status, ms: Date.now() - started, data: typeof data === 'string' ? data.slice(0, 4000) : data };
      if (last.ok || (res.status < 500 && res.status !== 429)) break; // retry only 5xx / 429
    } catch (err) {
      last = { ok: false, status: 0, error: err.name === 'AbortError' ? `Timed out after ${timeoutMs} ms` : err.message };
      if (/^Blocked|Only http/.test(err.message)) break;
    }
    if (attempt <= retries) await sleep(Math.min(8000, 500 * 2 ** (attempt - 1)));
  }
  // Save the response for later steps: {{api_http}}, {{api_ok}}, and each top-level field as {{api_<field>}} (prefix = "Save as")
  context.vars = context.vars || {};
  const prefix = String(node.saveAs || 'api').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
  context.vars[`${prefix}_http`] = String(last.status);   // HTTP status code; response fields below keep their own names
  context.vars[`${prefix}_ok`] = last.ok ? 'yes' : 'no';
  if (last.data && typeof last.data === 'object') {
    for (const [k, v] of Object.entries(last.data).slice(0, 50)) if (v == null || typeof v !== 'object') context.vars[`${prefix}_${k}`.toLowerCase()] = String(v ?? '');
  } else if (last.data != null) context.vars[`${prefix}_body`] = String(last.data).slice(0, 1000);
  const failed = !last.ok;
  const step = await logStep(client, executionId, node, { method, url, headers: Object.keys(headers), body: body ? String(body).slice(0, 2000) : null, retries },
    { ...last, attempts: attempt, saved: Object.keys(context.vars).filter(k => k.startsWith(prefix + '_')) },
    failed && node.onError === 'stop' ? 'error' : 'success', failed ? (last.error || `HTTP ${last.status}`) : null);
  await client.query(`UPDATE coexistence.automation_execution_steps SET attempts = $2 WHERE id = $1`, [step.id, attempt]).catch(() => {});
  step.__branch = failed ? 'error' : 'success';
  if (failed && node.onError === 'stop') step.__fail = `API call failed: ${last.error || 'HTTP ' + last.status}`;
  return step;
}

// ── Human handoff ─────────────────────────────────────────────────────────
async function executeHandoffNode(client, executionId, node, context, { logStep }) {
  const wa = context.trigger_data && context.trigger_data.wa_number; const phone = context.contact_number;
  const ids = (Array.isArray(node.assigned) ? node.assigned : []).map(Number).filter(Boolean);
  const { getBusinessId, runAsPlatform } = require('../tenant');
  const bid = getBusinessId();
  // "Talk to Support": offer the chat to the chosen members (or the whole team) at once;
  // the first to press Accept gets it and it opens for them (services/chatRequests.js).
  if ((node.assignMode || 'specific') === 'first_accept') {
    if (!wa || !phone) {
      return logStep(client, executionId, node, { assigned: ids, mode: 'first_accept' }, { error: 'No conversation to hand off' }, 'error', 'No conversation to hand off');
    }
    const reason = [node.internalNote, context.trigger_data && context.trigger_data.message_body && `Last message: "${String(context.trigger_data.message_body).slice(0, 200)}"`]
      .filter(Boolean).join(' · ') || 'Customer asked to talk to support';
    const { request, created } = await require('../services/chatRequests').openRequest({
      waNumber: wa, contactNumber: phone, reason, source: 'automation', candidateUserIds: ids,
    });
    const output = { mode: 'first_accept', requestId: request ? request.id : null, alreadyWaiting: !created, aiPaused: true,
      message: created ? 'Offered to the team: first to accept gets the chat' : 'Already waiting for a team member' };
    return logStep(client, executionId, node, { assigned: ids, mode: 'first_accept' }, output, 'success');
  }
  // Eligible = chosen people (or everyone who can reply to chats) who are active in this business.
  const { rows: members } = await runAsPlatform(() => pool.query(
    `SELECT u.id, u.display_name AS name, m.role FROM coexistence.business_members m JOIN coexistence.forgecrm_users u ON u.id = m.user_id
      WHERE m.business_id = $1 AND m.is_active AND u.is_active
        AND ($2::bigint[] = '{}' OR u.id = ANY($2::bigint[]))
        AND m.role NOT IN ('analyst','campaign_manager')
      ORDER BY u.id`, [bid, ids]));
  let pick = null;
  if (members.length) {
    if ((node.assignMode || 'specific') === 'least_busy' || node.assignMode === 'round_robin' || node.assignMode === 'round-robin') {
      const { rows: load } = await client.query(
        `SELECT assigned_user_id AS id, COUNT(*)::int n FROM coexistence.contacts WHERE assigned_user_id = ANY($1::bigint[]) GROUP BY 1`, [members.map(m => m.id)]);
      const n = Object.fromEntries(load.map(r => [r.id, r.n]));
      pick = [...members].sort((a, b) => (n[a.id] || 0) - (n[b.id] || 0) || a.id - b.id)[0];
    } else pick = members[0];
  }
  let output;
  if (!wa || !phone) output = { error: 'No conversation to hand off' };
  else {
    await client.query(
      `INSERT INTO coexistence.contacts (wa_number, contact_number, assigned_user_id, agent_paused, updated_at) VALUES ($1,$2,$3,TRUE,NOW())
       ON CONFLICT (wa_number, contact_number) DO UPDATE SET assigned_user_id = COALESCE(EXCLUDED.assigned_user_id, coexistence.contacts.assigned_user_id), agent_paused = TRUE, updated_at = NOW()`,
      [wa, phone, pick ? pick.id : null]);
    output = { assignedTo: pick ? { id: Number(pick.id), name: pick.name } : null, priority: node.priority || 'normal', note: node.internalNote || null,
      aiPaused: true, message: pick ? `Handed to ${pick.name}` : 'No active agent available: left unassigned, AI paused' };
  }
  // Tell the person (in-app always; e-mail when "Email to team member" is on). If nobody could be
  // picked, the business's admins are told that a customer is waiting.
  if (!output.error) {
    const who = (context.contact && (context.contact.name || context.contact.profile_name)) || phone;
    const n = node.notify || {};
    const r = await require('../services/notifications').notify({ businessId: bid, userIds: pick ? [pick.id] : [], roles: pick ? [] : ['business_admin', 'business_manager', 'manager', 'supervisor'],
      kind: 'handoff', severity: (node.priority === 'high' || node.priority === 'urgent') ? 'warning' : 'info',
      title: pick ? `Customer handed to you: ${who}` : `Customer waiting for a person: ${who}`,
      body: [node.internalNote && `Note: ${node.internalNote}`, context.trigger_data && context.trigger_data.message_body && `Last message: "${String(context.trigger_data.message_body).slice(0, 300)}"`, `Priority: ${node.priority || 'normal'}`].filter(Boolean).join('\n'),
      link: `customer/${phone}`, email: n.email !== false, dedupeKey: `handoff:${executionId}` });
    output.notified = { people: r.created, emailed: r.emailed, emailNotConfigured: r.emailSkipped > 0 };
  }
  return logStep(client, executionId, node, { assigned: ids, mode: node.assignMode || 'specific' }, output, output.error ? 'error' : 'success', output.error || null);
}

// ── AI step (uses the workspace AI model registry) ────────────────────────
async function executeAINode(client, executionId, node, context, { logStep, resolveVariables }) {
  const { decrypt } = require('../util/crypto');
  const { rows } = await client.query(
    `SELECT id, provider, api_key_encrypted, available_models FROM coexistence.ai_models WHERE ($1::int IS NULL OR id = $1) ORDER BY id LIMIT 1`,
    [node.aiModelId ? Number(node.aiModelId) : null]).catch(() => ({ rows: [] }));
  const m = rows[0];
  const TASKS = {
    lead_qualification: 'Decide if this customer is a qualified lead. Reply with one word: hot, warm or cold.',
    intent: 'Classify the customer message intent in one or two words (e.g. price, order_status, support, complaint, other).',
    reply: 'Write a short, friendly WhatsApp reply (max 3 sentences) to the customer.',
    extract: 'Extract the requested information from the message. Reply with just the value or "unknown".',
    summary: 'Summarise the conversation in one sentence.',
  };
  const system = `${TASKS[node.aiTask] || TASKS.reply}\n${node.aiGoal ? 'Goal: ' + resolveVariables(node.aiGoal, context) : ''}\n${node.aiContext ? 'Business context: ' + resolveVariables(node.aiContext, context) : ''}`.trim();
  const userMsg = `Customer (${(context.contact && (context.contact.name || context.contact.profile_name)) || context.contact_number}) wrote: ${context.message_body || ''}`;
  const saveKey = String(node.aiSaveTo || 'ai_result').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
  context.vars = context.vars || {};
  let result = null; let error = null;
  if (!m) error = 'No AI model configured (Admin Settings → AI Models)';
  else {
    try {
      const provider = require('../llm').getProvider(m.provider);
      const model = node.aiModel || (Array.isArray(m.available_models) && m.available_models[0] && (m.available_models[0].id || m.available_models[0])) || undefined;
      const out = await provider.runWithTools({ systemPrompt: system, messages: [{ role: 'user', content: userMsg }], tools: [], onToolCall: async () => null, onStep: async () => {}, model, apiKey: decrypt(m.api_key_encrypted), maxIterations: 1 });
      result = String(out.finalText || '').trim().slice(0, 2000);
      if (!result) error = 'The AI returned an empty answer';
    } catch (e) { error = e.message; }
  }
  if (result) context.vars[saveKey] = result;
  else if ((node.aiFallback || 'continue') === 'continue') context.vars[saveKey] = '';
  const step = await logStep(client, executionId, node, { task: node.aiTask, provider: m && m.provider, saveTo: saveKey }, { result, error, savedAs: `{{${saveKey}}}` },
    error && node.aiFallback === 'stop' ? 'error' : 'success', error);
  step.__branch = error ? 'error' : 'success';
  if (error && node.aiFallback === 'stop') step.__fail = `AI step failed: ${error}`;
  return step;
}

// ── Timed delay (durable: the run is paused and resumed by the scheduler) ──
const UNIT = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 };
const MAX_DELAY_MS = 90 * 86400000;
function computeResumeAt(node, now = new Date(), tz = 'Asia/Kolkata') {
  const mode = node.delayMode || 'duration';
  if (mode === 'duration') {
    const ms = Math.min(MAX_DELAY_MS, Math.max(0, parseInt(node.waitValue, 10) || 0) * (UNIT[node.waitUnit] || UNIT.minutes));
    return new Date(now.getTime() + ms);
  }
  if (mode === 'until' || mode === 'time') { // next HH:MM in the business time zone
    const [h, mi] = String(node.untilTime || node.waitTime || '09:00').split(':').map(Number);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(p => [p.type, p.value]));
    const localNowMin = Number(parts.hour) * 60 + Number(parts.minute);
    let addMin = (h * 60 + (mi || 0)) - localNowMin; if (addMin <= 0) addMin += 1440;
    return new Date(Math.floor(now.getTime() / 60000) * 60000 + addMin * 60000);
  }
  if (mode === 'date' && node.waitDate) { const d = new Date(node.waitDate); if (!isNaN(d)) return d; }
  return new Date(now.getTime());
}

async function executeDelayNode(client, executionId, node, context, { logStep }) {
  const { rows } = await client.query(`SELECT timezone FROM coexistence.businesses WHERE id = coexistence.current_business_id()`).catch(() => ({ rows: [] }));
  const resumeAt = computeResumeAt(node, new Date(), (rows[0] && rows[0].timezone) || 'Asia/Kolkata');
  const ms = resumeAt.getTime() - Date.now();
  const step = await logStep(client, executionId, node, { delayMode: node.delayMode || 'duration', waitValue: node.waitValue, waitUnit: node.waitUnit },
    { resumeAt: resumeAt.toISOString(), waitMs: Math.max(0, ms), note: ms > 1000 ? `Waiting until ${resumeAt.toISOString()}` : 'No wait needed' }, 'success');
  if (ms > 1000) {
    await client.query(
      `UPDATE coexistence.automation_executions SET status='paused', pause_kind='delay', awaiting_node_id=$2, paused_at=NOW(), resume_at=$3,
              expires_at=$3::timestamptz + INTERVAL '7 days', wa_number=COALESCE(wa_number,$4), context=$5 WHERE id=$1`,
      [executionId, node.id, resumeAt.toISOString(), context.trigger_data && context.trigger_data.wa_number, JSON.stringify({ vars: context.vars || {} })]);
    step.__pauseExecution = true;
  }
  return step;
}

// ── Sub-flow ──────────────────────────────────────────────────────────────
async function executeSubflowNode(client, executionId, node, context, { logStep, executeAutomation }) {
  const depth = (context.__depth || 0) + 1;
  if (depth > 3) return logStep(client, executionId, node, {}, { error: 'Sub-flows nested too deep (max 3)' }, 'error', 'Sub-flows nested too deep (max 3)');
  const { rows } = await client.query(`SELECT id, name, status, trigger_type, config FROM coexistence.chatbots WHERE id = $1`, [node.flowId]);
  const sub = rows[0];
  if (!sub) return logStep(client, executionId, node, { flowId: node.flowId }, { error: 'Automation not found' }, 'error', 'Automation not found');
  const subCtx = { ...context, __depth: depth, trigger_type: 'subflow', vars: { ...(context.vars || {}) }, __parentExecutionId: executionId };
  const exec = await executeAutomation(client, sub, subCtx);
  const { rows: st } = exec ? await client.query(`SELECT status, error_message FROM coexistence.automation_executions WHERE id = $1`, [exec.id]) : { rows: [] };
  if ((node.waitMode || 'await') === 'await') Object.assign(context.vars = context.vars || {}, subCtx.vars || {});
  const status = st[0] ? st[0].status : 'error';
  return logStep(client, executionId, node, { flowId: node.flowId, name: sub.name }, { subExecutionId: exec && exec.id, subStatus: status, error: st[0] && st[0].error_message },
    status === 'error' ? 'error' : 'success', status === 'error' ? `Sub-flow "${sub.name}" failed` : null);
}

// ── Choice (ask a question with options 1..10, branch on the answer) ──────
function choiceOptions(node) {
  return (Array.isArray(node.options) ? node.options : [])
    .map((o, i) => ({ id: String((o && o.id) || `o${i + 1}`), title: String((o && o.title) || '').trim(), words: String((o && o.words) || '') }))
    .filter(o => o.title);
}
// Which option did the customer pick? Accepts a button/list tap (its title), the
// number ("4", "4.", "option 4", "4️⃣"), or the option's words typed out.
function matchChoice(options, text) {
  const t = String(text || '').toLowerCase().replace(/️|⃣/g, '').trim();
  if (!t) return null;
  const norm = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const nt = norm(t);
  const exact = options.find(o => norm(o.title) === nt);
  if (exact) return exact;
  const num = nt.match(/^(?:option |no |number )?(\d{1,2})$/);
  if (num) return options[parseInt(num[1], 10) - 1] || null;
  // Other words that mean the same option ("yeah" for Yes), only when they point to one option.
  const alias = options.filter(o => (o.words || '').split(',').some(w => norm(w) && (` ${nt} `).includes(` ${norm(w)} `)));
  if (alias.length === 1) return alias[0];
  const inside = options.filter(o => norm(o.title).length >= 3 && (` ${nt} `).includes(` ${norm(o.title)} `));
  return inside.length === 1 ? inside[0] : null;
}
async function executeChoiceNode(client, executionId, node, context, { executeMessageNode }) {
  const opts = choiceOptions(node).slice(0, 10);
  if (opts.length === 0) throw new Error('Choice: no options');
  const question = String(node.question || '').trim();
  const style = node.showAs || 'auto';
  let msg;
  if (context.vars && context.vars[`__choice_tries_${node.id}`]) {
    // Reminder after an unclear answer: short, and never the same question again.
    msg = { directType: 'text', directData: { body: `Please choose one, or type its number:\n\n${opts.map((o, i) => `${i + 1}. ${o.title}`).join('\n')}` } };
  } else if (style === 'text') {
    msg = { directType: 'text', directData: { body: `${question}\n\n${opts.map((o, i) => `${i + 1}. ${o.title}`).join('\n')}\n\nReply with the number.` } };
  } else if ((style === 'buttons' || style === 'auto') && opts.length <= 3) {
    msg = { directType: 'quick_reply', directData: { body: question, buttons: opts.map(o => ({ id: o.id, title: o.title.slice(0, 20) })) } };
  } else {
    msg = { directType: 'list', directData: { body: question, button_text: String(node.menuLabel || 'Choose').slice(0, 20),
      sections: [{ title: 'Options', rows: opts.map(o => ({ id: o.id, title: o.title.slice(0, 24) })) }] } };
  }
  return executeMessageNode(client, executionId, { ...node, type: 'message', messageMode: 'direct', ...msg,
    waitForReply: true, waitTimeoutHours: node.waitTimeoutHours || 24 }, context);
}
/** Greetings, "ok" and lone signs or emoji: never an answer, never a reason to repeat a question. */
const FILLER = /^(h+i+|h+e+y+|hell+o+|hel+o+|hlo+|hai+|hola|namaste|namaskar(am)?|ok+|okay|k|sir|madam|mam|bro|good (morning|afternoon|evening|night)|gm|gn)( (h+i+|hell+o+|there|sir|madam|mam|bro|team|rarevo|good (morning|afternoon|evening)))*$/;
function isFiller(text) {
  const t = String(text || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  return !t || FILLER.test(t);
}
// Called on the customer's reply to a Choice. Returns the edge handle to follow,
// 'again' for one short reminder, 'wait' to stay silent, or 'other'.
function resolveChoiceReply(node, context, { early = false } = {}) {
  const opts = choiceOptions(node);
  const pick = matchChoice(opts, context.message_body);
  context.vars = context.vars || {};
  const triesKey = `__choice_tries_${node.id}`;
  if (pick) {
    const n = opts.indexOf(pick) + 1;
    context.vars.choice = pick.title; context.vars.choice_number = String(n);
    const key = String(node.saveAs || '').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    if (key) context.vars[key] = pick.title;
    delete context.vars[triesKey];
    return { handle: `opt_${pick.id}`, pick, number: n };
  }
  // Another "Hi", or a message sent before the question arrived: not an answer, so say nothing and keep waiting.
  if (early || isFiller(context.message_body)) return { handle: 'wait' };
  // Typed something of their own ("around 30000"): keep it and go on instead of asking again.
  const typed = String(context.message_body || '').trim();
  if (node.keepTyped && typed) { delete context.vars[triesKey]; return { handle: 'other', typed: typed.slice(0, 500) }; }
  const tries = parseInt(context.vars[triesKey] || '0', 10);
  if (node.askAgain !== false && tries < 1) { context.vars[triesKey] = String(tries + 1); return { handle: 'again' }; }
  delete context.vars[triesKey];
  return { handle: 'other' };
}

// ── Google Sheet: add one row ─────────────────────────────────────────────
async function executeSheetNode(client, executionId, node, context, { logStep, resolveVariables }) {
  // A customer's text must never run as a formula in the sheet; a value nobody gave stays empty.
  const values = (node.columns || []).map(c => safeCell(resolveVariables(String(c == null ? '' : c), context).replace(/\{\{[a-zA-Z0-9_]+\}\}/g, '')));
  const input = { spreadsheet: node.spreadsheetName || node.spreadsheetId, tab: node.sheetName, values };
  try {
    if (!node.googleAccountId || !node.spreadsheetId || !node.sheetName) throw new Error('Google sheet not chosen');
    const googleSheets = require('../services/googleSheets');
    const out = await googleSheets.append({ credentialId: node.googleAccountId, spreadsheetId: node.spreadsheetId, sheetName: node.sheetName, args: { values } });
    const step = await logStep(client, executionId, node, input, { ok: true, updatedRange: out && (out.updatedRange || out.range) }, 'success');
    step.__branch = 'success';
    return step;
  } catch (err) {
    const step = await logStep(client, executionId, node, input, { ok: false }, 'error', `Google Sheet: ${err.message}`);
    step.__branch = 'error';
    return step; // the flow carries on (or follows a drawn "error" connection)
  }
}

module.exports = { isFiller, matchChoice, choiceOptions, executeChoiceNode, resolveChoiceReply, executeSheetNode, validateWorkflow, executeAPINode, executeHandoffNode, executeAINode, executeDelayNode, executeSubflowNode, computeResumeAt, privateIp, assertPublicUrl };
