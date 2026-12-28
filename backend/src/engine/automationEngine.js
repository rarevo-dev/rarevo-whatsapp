const pool = require('../db');

// audience = { mode: 'all' | 'only' | 'except', tagIds: [...] } on the trigger node.
function audienceAllows(audience, contactTags) {
  const mode = audience && audience.mode;
  const ids = (audience && Array.isArray(audience.tagIds) ? audience.tagIds : []).map(String);
  if (!mode || mode === 'all' || ids.length === 0) return true;
  const has = (Array.isArray(contactTags) ? contactTags : []).some(t => t && ids.includes(String(t.id)));
  return mode === 'only' ? has : mode === 'except' ? !has : true;
}

/* ══════════════════════════════════════════════════════════════════════
   Minimal Automation Execution Engine
   Evaluates keyword triggers and walks the automation graph,
   logging every step to automation_executions / automation_execution_steps.
   ══════════════════════════════════════════════════════════════════════ */

// ─── Helpers ─────────────────────────────────────────────────────────

function normalizeText(text) {
  return (text || '').toLowerCase().trim();
}

function matchesKeyword(messageBody, keyword, matchType, caseSensitive) {
  if (!messageBody || !keyword) return false;
  const msg = caseSensitive ? messageBody.trim() : normalizeText(messageBody);
  const kw = caseSensitive ? keyword.trim() : normalizeText(keyword);
  if (!kw) return false;
  switch (matchType) {
    case 'contains': return msg.includes(kw);
    case 'starts': return msg.startsWith(kw);
    case 'exact':
    default:
      return msg === kw;
  }
}

// A trigger may hold several keywords: an array (`keywords`) or one string with
// comma / new-line separated phrases ("hi, hello, price"). Any one matching fires.
function keywordList(triggerNode) {
  const raw = Array.isArray(triggerNode.keywords) && triggerNode.keywords.length
    ? triggerNode.keywords
    : String(triggerNode.keyword || '').split(/[,\n]/);
  return raw.map(k => String(k || '').trim()).filter(Boolean);
}

function matchesAnyKeyword(messageBody, triggerNode) {
  const matchType = triggerNode.matchType || 'exact';
  const cs = !!triggerNode.caseSensitive;
  return keywordList(triggerNode).find(k => matchesKeyword(messageBody, k, matchType, cs)) || null;
}

// Stringify any value for {{var}} interpolation. Primitives become their plain
// string form; objects/arrays go through JSON.stringify so the user at least
// sees readable JSON instead of `[object Object]`.
function _stringifyForInterpolation(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}

// Normalize a Rarevo field name into a {{variable}} token key.
// MUST stay identical to fieldVarKey() in the frontend AutomationBuilderView.jsx
// so the token the picker inserts is the token we resolve here.
// "Date of Birth" -> "date_of_birth", "city" -> "city", "lead_score" -> "lead_score".
function fieldVarKey(name) {
  return String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function resolveVariables(text, context) {
  if (!text) return text;
  const contact = context.contact || {};
  // Lower-case the lookup map so `{{Name}}`, `{{NAME}}`, `{{name}}` all resolve.
  // Custom-field keys keep their original case at storage time but match
  // case-insensitively against the template tokens.
  // {{name}} prefers the captured name but falls back to the WhatsApp profile
  // name so greetings still render for contacts we haven't formally captured.
  // (Conditions use the RAW captured name via getFieldValue — see below.)
  const displayName = contact.name || contact.profile_name || '';
  const lookup = {
    name: displayName,
    first_name: displayName.split(' ')[0] || '',
    contact_number: contact.contact_number || context.contact_number || '',
    phone: contact.contact_number || context.contact_number || '',
    // The customer's latest message — after a "wait for reply" step this is their answer.
    reply: context.message_body || '',
    message: context.message_body || '',
    date: new Date().toLocaleString('en-IN', { timeZone: process.env.TZ || 'Asia/Kolkata' }),
  };
  // Map field id -> name so DB-loaded custom_fields (keyed by id, e.g. cf-city)
  // can be referenced by their normalized field name (e.g. {{city}}).
  const nameById = {};
  for (const fd of (context.field_defs || [])) { if (fd && fd.id) nameById[fd.id] = fd.name; }
  Object.entries(contact.custom_fields || {}).forEach(([k, v]) => {
    const sval = _stringifyForInterpolation(v);
    const lk = String(k).toLowerCase();
    // Built-ins win over custom fields with the same key, so AI extractions
    // can't clobber the canonical contact data.
    if (lookup[lk] === undefined || lookup[lk] === '') {
      lookup[lk] = sval;
    }
    // Also register under the field's normalized name when the key is a field id.
    const fname = nameById[k];
    if (fname) {
      const nk = fieldVarKey(fname);
      if (nk && (lookup[nk] === undefined || lookup[nk] === '')) lookup[nk] = sval;
    }
  });
  // Values saved by API / AI steps ({{api_status}}, {{ai_result}}, ...).
  for (const [k, v] of Object.entries(context.vars || {})) {
    const lk = String(k).toLowerCase();
    if (lookup[lk] === undefined || lookup[lk] === '') lookup[lk] = _stringifyForInterpolation(v);
  }
  return String(text).replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key) => {
    const lk = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(lookup, lk) ? lookup[lk] : match;
  });
}

function resolveTemplateVariables(templateBody, bindings, context) {
  if (!templateBody) return templateBody;
  let result = templateBody;
  // Handle {{1}}, {{2}} etc. via bindings
  if (bindings) {
    Object.entries(bindings).forEach(([key, val]) => {
      const varNum = key.replace('var', '');
      const resolved = resolveVariables(val, context);
      result = result.replace(new RegExp(`\\{\\{${varNum}\\}\\}`, 'g'), resolved);
    });
  }
  return result;
}

// ─── Condition Evaluation ────────────────────────────────────────────

// Current weekday + hour in IST (UTC+5:30), for the Time condition source.
function istNow() {
  const ist = new Date(Date.now() + (5 * 60 + 30) * 60000);
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  return { weekday: days[ist.getUTCDay()], hour: ist.getUTCHours() };
}

function getFieldValue(source, field, context) {
  const contact = context.contact || {};
  const cf = contact.custom_fields || {};
  if (source === 'custom' || source === 'system') {
    if (field === 'name') return contact.name || '';
    if (field === 'contact_number' || field === 'phone') return contact.contact_number || context.contact_number || '';
    if (/^(last[_ ]?message|message)$/i.test(field)) return context.message_body || '';
    // The customer's first message, their latest one and every answer so far.
    if (field === 'everything_said') {
      const v = context.vars || {};
      return [v.__first_message, context.message_body, ...((v.__answers || []).map(a => a.value))].filter(Boolean).join(' \n ');
    }
    // Everything else (incl. lead_score) lives in the custom_fields JSONB, keyed by name;
    // values saved by API / AI steps are available too.
    return cf[field] ?? (context.vars && context.vars[String(field).toLowerCase()]) ?? '';
  }
  if (source === 'tags') {
    // contact.tags is an array of {id,name,...} objects (the shape the rest of
    // the app stores); also tolerate legacy plain-string entries. Match by name,
    // case-insensitive — `includes(field)` on the raw objects never matched.
    const names = (contact.tags || []).map(t => (typeof t === 'string' ? t : (t && t.name) || ''));
    return names.some(n => String(n).toLowerCase() === String(field).toLowerCase()) ? field : '';
  }
  if (source === 'time') {
    const { weekday, hour } = istNow();
    if (/hour/i.test(field)) return hour;
    if (/day/i.test(field)) return weekday;
    // "Current time" → business hours = Mon–Sat 09:00–18:00 IST.
    return (weekday !== 'sunday' && hour >= 9 && hour < 18) ? 'business' : 'after-hours';
  }
  if (source === 'vars' || source === 'variable') return (context.vars && context.vars[String(field).toLowerCase()]) ?? '';
  if (source === 'bot') {
    if (/intent/i.test(field)) return cf['last_intent'] ?? cf['intent'] ?? '';
    if (/state/i.test(field)) return cf['bot_state'] ?? '';
    return cf[field] ?? '';
  }
  return '';
}

/** Whole words or phrases only, separated by commas: "app" is not found inside "WhatsApp" or "happy". */
function hasAnyWord(text, words) {
  const norm = (s) => ` ${String(s ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
  const t = norm(text);
  return String(words || '').split(/[,\n]/).some(w => norm(w).trim() && t.includes(norm(w)));
}

function evaluateRule(rule, context) {
  const { source, field, op, value } = rule;
  const fieldValue = getFieldValue(source, field, context);
  const compareValue = value !== undefined ? value : '';
  const strField = String(fieldValue ?? '').toLowerCase();
  const strCompare = String(compareValue).toLowerCase();

  switch (op) {
    case 'equals': return strField === strCompare;
    case 'not equals': return strField !== strCompare;
    case 'contains': return strField.includes(strCompare);
    case 'not contains': return !strField.includes(strCompare);
    case 'starts with': return strField.startsWith(strCompare);
    case 'ends with': return strField.endsWith(strCompare);
    case 'is empty': return strField === '';
    case 'is not empty': return strField !== '';
    case 'greater than': return Number(fieldValue) > Number(compareValue);
    case 'less than': return Number(fieldValue) < Number(compareValue);
    case 'has any word': return hasAnyWord(fieldValue, compareValue);
    case 'has tag': return strField !== '';
    case 'not has tag': return strField === '';
    case 'is true': return String(fieldValue).toLowerCase() === 'true' || fieldValue === true;
    case 'is false': return String(fieldValue).toLowerCase() === 'false' || fieldValue === false;
    default: return false;
  }
}

function evaluateConditions(node, context) {
  const rules = node.rules || [];
  if (rules.length === 0) return true;
  const matchMode = node.matchMode || 'all';
  const results = rules.map(r => evaluateRule(r, context));
  if (matchMode === 'any') return results.some(Boolean);
  return results.every(Boolean);
}

// ─── Step Logger ─────────────────────────────────────────────────────

async function logStep(client, executionId, node, input, output, status, errorMessage, waMessageId, waMessageStatus) {
  const { rows } = await client.query(
    `INSERT INTO coexistence.automation_execution_steps
     (execution_id, node_id, node_type, node_name, input_data, output_data, status, completed_at, error_message, wa_message_id, wa_message_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING *`,
    [
      executionId,
      node.id,
      node.type,
      node.title || node.name || `${node.type} node`,
      JSON.stringify(input || {}),
      JSON.stringify(output || {}),
      status,
      status === 'running' ? null : new Date().toISOString(),
      errorMessage || null,
      waMessageId || output?.whatsapp?.message_id || output?.waMessageId || null,
      waMessageStatus || output?.whatsapp?.status || output?.deliveryStatus || null,
    ]
  );
  return rows[0];
}

async function updateExecutionStatus(client, executionId, status, errorMessage) {
  await client.query(
    `UPDATE coexistence.automation_executions
     SET status = $1, completed_at = $2, error_message = $3
     WHERE id = $4`,
    [status, new Date().toISOString(), errorMessage || null, executionId]
  );
}

// ─── Node Handlers ───────────────────────────────────────────────────

async function executeTriggerNode(client, executionId, node, context) {
  const td = context.trigger_data || {};
  const isStatusTrigger = context.message_type === 'status' || td.status === 'read' || td.status === 'delivered' || td.status === 'sent';

  const output = {
    triggerKind: node.triggerKind,
    keyword: node.keyword,
    matchType: node.matchType,
    whatsapp: {
      direction: isStatusTrigger ? 'status_update' : 'incoming',
      message_id: td.message_id,
      from: context.contact_number,
      to: td.wa_number,
      message_type: context.message_type,
      message_body: context.message_body,
      timestamp: td.timestamp,
      wa_number: td.wa_number,
      phone_number_id: td.phone_number_id,
      contact_name: context.contact?.name,
      media_url: td.media_url,
      media_mime_type: td.media_mime_type,
      status: td.status || 'received',
      // Full raw webhook data for complete API visibility
      raw: {
        message_id: td.message_id,
        phone_number_id: td.phone_number_id,
        wa_number: td.wa_number,
        contact_number: context.contact_number,
        status: td.status,
        timestamp: td.timestamp,
        message_type: context.message_type,
        message_body: context.message_body,
        media_url: td.media_url,
        media_mime_type: td.media_mime_type,
        conversation: td.conversation || null,
        pricing: td.pricing || null,
        errors: td.errors || null,
      },
    },
    contact: context.contact || { contact_number: context.contact_number },
    referral: td.referral || null,
  };

  return logStep(client, executionId, node, { triggerKind: node.triggerKind }, output, 'success', null, td.message_id, td.status || 'received');
}

async function executeMessageNode(client, executionId, node, context) {
  const mode = node.messageMode || 'template';
  let output;

  if (mode === 'template') {
    const { rows: tplRows } = await client.query(
      'SELECT name, body, category, language, buttons, header_type, header_text, footer FROM coexistence.message_templates WHERE id = $1',
      [node.templateId]
    ).catch(() => ({ rows: [] }));
    const template = tplRows[0] || null;
    const resolvedBody = template ? resolveTemplateVariables(template.body, node.bindings, context) : null;

    // Real Meta send via the shared outbound queue. We resolve the account
    // by the wa_number that received the trigger (the BDA's WhatsApp number).
    const { resolveAccount, insertPendingRow } = require('../services/messageSender');
    const { enqueueSend } = require('../queue/sendQueue');
    const fromPhone = context.trigger_data?.wa_number;
    const { account, error: accErr } = await resolveAccount({
      accountId: node.whatsappAccountId,
      fromPhoneNumber: fromPhone,
    });
    if (accErr || !account) {
      throw new Error(`automation message: ${accErr || 'no account for ' + (node.whatsappAccountId || fromPhone)}`);
    }
    const localId = await insertPendingRow({
      account, toNumber: context.contact_number, messageType: 'template',
      messageBody: resolvedBody || template?.body || `Template: ${template?.name}`,
      templateMeta: template ? {
        header_type: template.header_type || 'NONE',
        header_text: template.header_text || null,
        footer: template.footer || null,
        buttons: Array.isArray(template.buttons) ? template.buttons : (template.buttons || []),
      } : null,
    });
    // Build body parameters from node.bindings, RESOLVING variables so a binding
    // like {"1":"{{name}}"} sends the contact's actual name (not the literal
    // token). Meta rejects empty params, so fall back to a single space.
    const bindings = node.bindings || {};
    const keys = Object.keys(bindings).sort((a, b) => +a - +b);
    const components = keys.length > 0
      ? [{ type: 'body', parameters: keys.map(k => ({ type: 'text', text: resolveVariables(String(bindings[k] || ''), context) || ' ' })) }]
      : [];
    // Consume any pending delay set by an upstream Delay node (BullMQ holds the job).
    const tplDelayMs = context.__pendingSendDelayMs || 0;
    await enqueueSend({
      kind: 'template',
      accountId: account.id,
      to: String(context.contact_number).replace(/\D/g, ''),
      localMessageId: localId,
      payload: { name: template?.name, languageCode: template?.language || 'en', components },
    }, { delayMs: tplDelayMs });
    context.__pendingSendDelayMs = 0;

    output = {
      mode: 'template',
      templateId: node.templateId,
      templateName: template?.name,
      templateCategory: template?.category,
      templateLanguage: template?.language,
      bindings,
      resolvedBody,
      to: context.contact_number,
      contactName: context.contact?.name,
      deliveryStatus: 'queued',
      note: 'Enqueued to sendQueue',
      whatsapp: {
        message_id: localId,
        from: fromPhone,
        to: context.contact_number,
        message_type: 'template',
        status: 'sending',
        timestamp: new Date().toISOString(),
      },
    };
  } else {
    const dd = node.directData || {};
    const resolvedBody = resolveVariables(dd.body, context);
    const directType = node.directType || 'text';

    // Dynamic API: not a WhatsApp message — perform a raw HTTP call to a
    // third-party endpoint and log the response on the execution step.
    // No chat_history row is created and the send queue is not involved.
    if (directType === 'dynamic_api') {
      const endpoint = resolveVariables(dd.endpoint, context);
      if (!endpoint || !/^https?:\/\//i.test(endpoint)) {
        throw new Error('automation dynamic_api: endpoint URL must start with http:// or https://');
      }
      const method = String(dd.method || 'POST').toUpperCase();
      const allowedMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
      if (!allowedMethods.has(method)) {
        throw new Error(`automation dynamic_api: unsupported method ${method}`);
      }

      let parsedHeaders = {};
      if (dd.headers && String(dd.headers).trim()) {
        try {
          parsedHeaders = JSON.parse(resolveVariables(dd.headers, context));
          if (!parsedHeaders || typeof parsedHeaders !== 'object' || Array.isArray(parsedHeaders)) {
            throw new Error('headers JSON must be an object');
          }
        } catch (err) {
          throw new Error(`automation dynamic_api: invalid headers JSON — ${err.message}`);
        }
      }

      const resolvedBodyTemplate = resolveVariables(dd.body, context);
      let requestBody;
      if (method !== 'GET' && resolvedBodyTemplate) {
        const looksJson = parsedHeaders['Content-Type']?.toLowerCase().includes('json')
          || parsedHeaders['content-type']?.toLowerCase().includes('json')
          || resolvedBodyTemplate.trim().startsWith('{')
          || resolvedBodyTemplate.trim().startsWith('[');
        if (looksJson) {
          // Validate JSON shape so the user finds out at design time, not from
          // a remote 400. Re-stringify to normalize whitespace.
          try {
            requestBody = JSON.stringify(JSON.parse(resolvedBodyTemplate));
          } catch (err) {
            throw new Error(`automation dynamic_api: body template is not valid JSON — ${err.message}`);
          }
          if (!parsedHeaders['Content-Type'] && !parsedHeaders['content-type']) {
            parsedHeaders['Content-Type'] = 'application/json';
          }
        } else {
          requestBody = resolvedBodyTemplate;
        }
      }

      const startedAt = Date.now();
      const controller = new AbortController();
      const timeoutMs = 15000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let httpStatus = null;
      let respText = '';
      let respJson = null;
      let httpErr = null;
      try {
        const res = await fetch(endpoint, {
          method,
          headers: parsedHeaders,
          body: requestBody,
          signal: controller.signal,
        });
        httpStatus = res.status;
        respText = await res.text();
        if (respText.length > 4096) respText = respText.slice(0, 4096) + '…(truncated)';
        try { respJson = JSON.parse(respText); } catch { /* not JSON, leave null */ }
      } catch (err) {
        httpErr = err.name === 'AbortError'
          ? `request timed out after ${timeoutMs}ms`
          : (err.message || String(err));
      } finally {
        clearTimeout(timer);
      }
      const elapsedMs = Date.now() - startedAt;

      const apiOutput = {
        mode: 'direct',
        directType: 'dynamic_api',
        request: { method, url: endpoint, headers: parsedHeaders, body: requestBody || null },
        response: { status: httpStatus, body: respJson || respText || null },
        elapsedMs,
        error: httpErr,
        note: httpErr ? 'HTTP request failed' : (httpStatus >= 200 && httpStatus < 300 ? 'HTTP request succeeded' : 'HTTP returned non-2xx'),
      };

      const ok = !httpErr && httpStatus >= 200 && httpStatus < 300;
      const onError = String(dd.onError || 'continue').toLowerCase();
      if (!ok && onError === 'fail') {
        return logStep(client, executionId, node, { directType: 'dynamic_api' }, apiOutput, 'error', httpErr || `HTTP ${httpStatus}`);
      }
      return logStep(client, executionId, node, { directType: 'dynamic_api' }, apiOutput, 'success');
    }

    // Direct (free-form) message — only allowed inside 24h window. We don't
    // enforce the window in the engine because triggers usually fire on
    // recent inbound messages (the customer just messaged, so the window is
    // open). If Meta rejects it, the sendQueue marks the row failed.
    const { resolveAccount, insertPendingRow } = require('../services/messageSender');
    const { enqueueSend } = require('../queue/sendQueue');
    const fromPhone = context.trigger_data?.wa_number;
    const { account, error: accErr } = await resolveAccount({
      accountId: node.whatsappAccountId,
      fromPhoneNumber: fromPhone,
    });
    if (accErr || !account) {
      throw new Error(`automation direct message: ${accErr || 'no account for ' + (node.whatsappAccountId || fromPhone)}`);
    }
    const STORED_TYPE_MAP = { quick_reply: 'interactive', list: 'interactive', product: 'interactive', catalog: 'interactive', contact: 'contacts' };
    const storedMessageType = STORED_TYPE_MAP[directType] || directType;
    const localId = await insertPendingRow({
      account, toNumber: context.contact_number, messageType: storedMessageType, messageBody: resolvedBody,
    });
    let kind = 'text';
    // Any text body containing a URL gets a WhatsApp link-preview card (same as
    // the dedicated 'link' type), so links typed into a plain text node preview too.
    let payload = { body: resolvedBody, previewUrl: /https?:\/\/\S+/i.test(resolvedBody || '') };
    if (directType === 'quick_reply') {
      const rawButtons = Array.isArray(dd.buttons) ? dd.buttons : [];
      const buttons = rawButtons
        .map((b, i) => {
          const title = String(b?.title || b?.text || '').trim();
          if (!title) return null;
          const id = String(b?.id || `btn_${i}`).slice(0, 256);
          return { type: 'reply', reply: { id, title: title.slice(0, 20) } };
        })
        .filter(Boolean)
        .slice(0, 3);
      if (buttons.length === 0) {
        throw new Error('automation quick_reply: at least one button title required');
      }
      kind = 'interactive';
      const headerText = resolveVariables(dd.header, context);
      const interactive = {
        type: 'button',
        body: { text: resolvedBody || '' },
        action: { buttons },
      };
      if (headerText && headerText.trim()) {
        interactive.header = { type: 'text', text: String(headerText).slice(0, 60) };
      }
      payload = { interactive };
    } else if (directType === 'list') {
      // Meta interactive list limits:
      //   max 10 rows TOTAL across the entire message (not per section)
      //   max 10 sections
      //   row.id required, unique across message, ≤200 chars
      //   row.title required, ≤24 chars
      //   row.description optional, ≤72 chars
      //   section.title ≤24 chars (required when ≥2 sections)
      //   action.button required, ≤20 chars
      const rawSections = Array.isArray(dd.sections) ? dd.sections : [];
      const seenIds = new Set();
      let rowBudget = 10;
      const sections = [];
      for (let si = 0; si < rawSections.length && rowBudget > 0 && sections.length < 10; si++) {
        const s = rawSections[si] || {};
        const rawRows = Array.isArray(s.rows) ? s.rows : [];
        const rows = [];
        for (let ri = 0; ri < rawRows.length && rowBudget > 0; ri++) {
          const r = rawRows[ri] || {};
          const title = String(r.title || '').trim();
          if (!title) continue;
          let id = String(r.id || '').trim() || `s${si}_r${ri}`;
          id = id.slice(0, 200);
          // Dedupe ID across the whole message (Meta requires uniqueness)
          let unique = id;
          let n = 1;
          while (seenIds.has(unique)) unique = `${id.slice(0, 196)}_${n++}`;
          seenIds.add(unique);
          const row = { id: unique, title: title.slice(0, 24) };
          const desc = r.description ? String(r.description).trim() : '';
          if (desc) row.description = desc.slice(0, 72);
          rows.push(row);
          rowBudget--;
        }
        if (rows.length === 0) continue;
        sections.push({
          title: String(s.title || '').slice(0, 24),
          rows,
        });
      }
      if (sections.length === 0) {
        throw new Error('automation list: at least one section with a non-empty row title is required');
      }
      if (!resolvedBody || !resolvedBody.trim()) {
        throw new Error('automation list: body text is required by Meta');
      }
      // Meta requires section.title when there are 2+ sections
      if (sections.length > 1) {
        sections.forEach((sec, idx) => {
          if (!sec.title) sec.title = `Section ${idx + 1}`;
        });
      } else {
        // Single-section: title is optional, drop empty to avoid "title must not be empty"
        if (!sections[0].title) delete sections[0].title;
      }
      const buttonLabel = String(dd.button_text || dd.buttonLabel || 'Select').trim().slice(0, 20) || 'Select';
      kind = 'interactive';
      const headerText = resolveVariables(dd.header, context);
      const interactive = {
        type: 'list',
        body: { text: resolvedBody || '' },
        action: {
          button: buttonLabel,
          sections,
        },
      };
      if (headerText && headerText.trim()) {
        interactive.header = { type: 'text', text: String(headerText).slice(0, 60) };
      }
      payload = { interactive };
    } else if (directType === 'location') {
      const lat = String(dd.latitude ?? '').trim();
      const lon = String(dd.longitude ?? '').trim();
      if (!lat || !lon || Number.isNaN(Number(lat)) || Number.isNaN(Number(lon))) {
        throw new Error('automation location: latitude and longitude are required and must be numeric');
      }
      kind = 'location';
      payload = {
        latitude: Number(lat),
        longitude: Number(lon),
        name: resolveVariables(dd.name, context) || undefined,
        address: resolveVariables(dd.address, context) || undefined,
      };
    } else if (directType === 'contact' || directType === 'contacts') {
      const fullName = String(resolveVariables(dd.name, context) || '').trim();
      const first = String(resolveVariables(dd.first_name, context) || '').trim();
      const last = String(resolveVariables(dd.last_name, context) || '').trim();
      const formatted = fullName || [first, last].filter(Boolean).join(' ').trim();
      if (!formatted) {
        throw new Error('automation contact: name is required (formatted_name)');
      }
      const phoneRaw = String(resolveVariables(dd.phone, context) || '').trim();
      // wa_id must be digits only (country code + number, no '+', no spaces).
      // If '+' or any separator is included, Meta cannot resolve the contact
      // and the recipient sees "Invite to WhatsApp" instead of "Message".
      const waId = phoneRaw.replace(/\D/g, '');
      // Keep a clean E.164-style display value for the `phone` field.
      const phoneDisplay = phoneRaw.startsWith('+') ? `+${waId}` : (waId ? `+${waId}` : phoneRaw);
      const contactCard = {
        name: {
          formatted_name: formatted,
          ...(first ? { first_name: first } : (fullName ? { first_name: fullName.split(/\s+/)[0] } : {})),
          ...(last ? { last_name: last } : (fullName && fullName.split(/\s+/).length > 1 ? { last_name: fullName.split(/\s+/).slice(1).join(' ') } : {})),
        },
      };
      if (waId) {
        const phoneType = String(dd.phone_type || 'CELL').toUpperCase();
        const allowed = new Set(['CELL', 'HOME', 'WORK', 'MAIN', 'IPHONE']);
        contactCard.phones = [{
          phone: phoneDisplay,
          type: allowed.has(phoneType) ? phoneType : 'CELL',
          wa_id: waId,
        }];
      }
      const email = String(resolveVariables(dd.email, context) || '').trim();
      if (email) contactCard.emails = [{ email, type: 'WORK' }];
      const org = String(resolveVariables(dd.org, context) || '').trim();
      if (org) contactCard.org = { company: org };
      kind = 'contacts';
      payload = { contacts: [contactCard] };
    } else if (directType === 'product') {
      const catalogId = String(resolveVariables(dd.catalog_id, context) || '').trim();
      const productId = String(resolveVariables(dd.product_retailer_id, context) || '').trim();
      if (!catalogId || !productId) {
        throw new Error('automation product: catalog_id and product_retailer_id are required');
      }
      kind = 'interactive';
      const interactive = {
        type: 'product',
        body: resolvedBody ? { text: resolvedBody.slice(0, 1024) } : undefined,
        action: { catalog_id: catalogId, product_retailer_id: productId },
      };
      // Meta tolerates missing body for single-product but it's recommended; drop if empty
      if (!interactive.body) delete interactive.body;
      payload = { interactive };
    } else if (directType === 'catalog') {
      const catalogId = String(resolveVariables(dd.catalog_id, context) || '').trim();
      if (!resolvedBody || !resolvedBody.trim()) {
        throw new Error('automation catalog: body text is required by Meta');
      }
      kind = 'interactive';
      const interactive = {
        type: 'catalog_message',
        body: { text: resolvedBody.slice(0, 1024) },
        action: { name: 'catalog_message' },
      };
      if (catalogId) {
        interactive.action.parameters = { thumbnail_product_retailer_id: catalogId };
      }
      payload = { interactive };
    } else if (directType === 'link') {
      // Link message = text with preview_url enabled. We append the URL to
      // the body if the body doesn't already contain it, so WhatsApp can
      // generate the preview card client-side.
      const linkUrl = resolveVariables(dd.url, context) || '';
      if (!linkUrl) throw new Error('automation link: url is required');
      const bodyWithUrl = resolvedBody && resolvedBody.includes(linkUrl)
        ? resolvedBody
        : (resolvedBody ? `${resolvedBody}\n\n${linkUrl}` : linkUrl);
      kind = 'text';
      payload = { body: bodyWithUrl, previewUrl: true };
    } else if (['image', 'video', 'audio', 'document', 'sticker'].includes(directType)) {
      kind = 'media';
      if (dd.mediaLibraryId) {
        const { syncMediaToAccount } = require('../routes/mediaLibrary');
        const { rows: mRows } = await client.query(
          `SELECT * FROM coexistence.media_library WHERE id = $1 AND deleted_at IS NULL`,
          [dd.mediaLibraryId]
        );
        if (mRows.length) {
          const media = mRows[0];
          const { rows: sRows } = await client.query(
            `SELECT * FROM coexistence.media_meta_sync WHERE media_id = $1 AND account_id = $2`,
            [media.id, account.id]
          );
          let sync = sRows[0];
          const needsSync = !sync || sync.status !== 'synced' || !sync.meta_media_id || (sync.expires_at && new Date(sync.expires_at) <= new Date());
          if (needsSync) {
            sync = await syncMediaToAccount(media.id, account.id);
            sync = {
              meta_media_id: sync.metaMediaId,
              expires_at: sync.expiresAt,
              status: sync.status,
            };
          }
          payload = {
            type: directType,
            mediaId: sync.meta_media_id,
            caption: resolveVariables(dd.caption, context),
            filename: resolveVariables(dd.filename, context),
          };
          // Mirror the library file to local disk so the chat bubble can
          // play/preview it via /api/media/:messageId — otherwise outbound
          // media sticks on "Downloading…" (media_status never becomes 'stored').
          // Best-effort: a failure here must not block the Meta send.
          try {
            const { getObjectBuffer } = require('../util/pgStorage');
            const { persistOutboundBuffer } = require('../services/mediaDownloader');
            const buf = await getObjectBuffer(media.storage_key);
            const ext = (media.original_name || '').split('.').pop()?.toLowerCase() || (media.mime_type || '').split('/')[1] || 'bin';
            const acctDigits = String(context.trigger_data?.wa_number || '').replace(/\D/g, '');
            const { absPath, size } = persistOutboundBuffer({ accountPhoneDigits: acctDigits, messageId: localId, buffer: buf, ext });
            await client.query(
              `UPDATE coexistence.chat_history
                  SET media_storage_path = $1, media_status = 'stored', media_size_bytes = $2,
                      media_mime_type = COALESCE(media_mime_type, $3), media_filename = $4, media_downloaded_at = NOW()
                WHERE message_id = $5`,
              [absPath, size, media.mime_type, media.original_name, localId]
            );
          } catch (mErr) {
            console.error('[engine] mirror library media to chat failed:', mErr.message);
          }
        } else {
          payload = {
            type: directType,
            link: resolveVariables(dd.url, context),
            caption: resolveVariables(dd.caption, context),
            filename: resolveVariables(dd.filename, context),
          };
        }
      } else {
        payload = {
          type: directType,
          link: resolveVariables(dd.url, context),
          caption: resolveVariables(dd.caption, context),
          filename: resolveVariables(dd.filename, context),
        };
      }
    }
    // Consume any pending delay set by an upstream Delay node (BullMQ holds the job).
    const directDelayMs = context.__pendingSendDelayMs || 0;
    await enqueueSend({
      kind, accountId: account.id,
      to: String(context.contact_number).replace(/\D/g, ''),
      localMessageId: localId, payload,
    }, { delayMs: directDelayMs });
    context.__pendingSendDelayMs = 0;

    output = {
      mode: 'direct',
      directType,
      resolvedBody,
      resolvedUrl: resolveVariables(dd.url, context),
      resolvedCaption: resolveVariables(dd.caption, context),
      resolvedFilename: resolveVariables(dd.filename, context),
      mediaLibraryId: dd.mediaLibraryId || null,
      to: context.contact_number,
      contactName: context.contact?.name,
      deliveryStatus: 'queued',
      note: 'Enqueued to sendQueue',
      whatsapp: {
        message_id: localId,
        from: fromPhone,
        to: context.contact_number,
        message_type: directType,
        status: 'sending',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const waMsgId = output.apiResponse?.message_id || output.whatsapp?.message_id || null;
  const waStatus = output.apiResponse?.status || output.deliveryStatus || null;
  const step = await logStep(client, executionId, node, { mode, to: context.contact_number }, output, 'success', null, waMsgId, waStatus);
  // The send worker may already have swapped the local id for Meta's wamid.
  const localSentId = output && output.whatsapp && output.whatsapp.message_id;
  if (localSentId) {
    try { await require('../services/messageSender').linkStepsToWamid(localSentId); } catch (e) { /* non-fatal */ }
  }

  // If this message is configured to wait for the customer's reply before
  // continuing, flip the execution to 'paused' and signal the walker to exit.
  // The resume path (in webhook.js → resumeAutomation) will pick up from the
  // children of this node when the customer's next inbound message arrives.
  if (node.waitForReply === true) {
    const hours = Math.max(1, parseInt(node.waitTimeoutHours || 24, 10));
    await client.query(
      `UPDATE coexistence.automation_executions
          SET status='paused',
              awaiting_node_id=$1,
              paused_at=NOW(),
              expires_at=NOW() + ($2 || ' hours')::INTERVAL,
              wa_number=$3, pause_kind='reply', context=$5
        WHERE id=$4`,
      [node.id, String(hours), context.trigger_data?.wa_number || null, executionId, JSON.stringify({ vars: context.vars || {} })]
    );
    step.__pauseExecution = true;
  }
  return step;
}

async function executeConditionNode(client, executionId, node, context) {
  const matched = evaluateConditions(node, context);
  const output = { matched, matchMode: node.matchMode || 'all', rulesEvaluated: (node.rules || []).length };
  return logStep(client, executionId, node, { rules: node.rules || [] }, output, 'success');
}

const X = require('./extraNodes');
const F = require('./formNodes');
const H = () => ({ logStep, resolveVariables, executeAutomation, executeMessageNode });
async function executeDelayNode(client, executionId, node, context) { return X.executeDelayNode(client, executionId, node, context, H()); }

// Action kinds that don't have a real side-effect handler in this build.
// We keep them as honest, accurately-labelled log entries rather than faking a
// success — so the execution log tells the operator exactly what did NOT happen.
const ACTION_STUB_NOTES = {};

async function executeActionNode(client, executionId, node, context) {
  const actions = node.actions || [];
  const waNumber     = context.trigger_data?.wa_number;
  const contactNumber = context.contact_number;
  const results = [];
  let stepStatus = 'success';
  let contactMutated = false; // emit one contact-saved SSE at the end if true

  for (const a of actions) {
    const base = { kind: a.kind, value: a.value };
    try {
      if (a.kind === 'Update Lead Status' || a.kind === 'Create Lead' || a.kind === 'Start Sequence' || a.kind === 'End Sequence' || a.kind === 'Pause Sequence'
          || a.kind === 'Subscribe Contact' || a.kind === 'Unsubscribe Contact' || a.kind === 'Update Lead Score') {
        const r = await require('../services/followUps').applyAutomationAction(client, a, context, resolveVariables);
        results.push({ ...base, ...r });
        if (r.status === 'error') stepStatus = 'error';
        continue;
      }
      if (a.kind === 'Save Answer') {
        // "Name = value": kept like an answer the customer gave ({{name}}, Applications page, sheet).
        const raw = String(a.value || ''); const ix = raw.indexOf('=');
        const label = (ix >= 0 ? raw.slice(0, ix) : '').trim(); const value = resolveVariables(raw.slice(ix + 1).trim(), context);
        if (!label || !value) { results.push({ ...base, status: 'error', error: 'Write it as Name = value' }); stepStatus = 'error'; continue; }
        F.remember(context, { id: `${node.id}:${label}`, saveAs: label, label }, value);
        results.push({ ...base, status: 'applied', note: `${label}: ${value}` });
        continue;
      }
      if (a.kind === 'Send Email') {
        // Real e-mail through SMTP. The address may use variables, e.g. {{email}}; several can be comma-separated.
        const { sendMail, EMAIL_RE } = require('../util/mailer');
        const to = resolveVariables(String(a.value || ''), context).split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
        const bad = to.filter(x => !EMAIL_RE.test(x));
        if (!to.length || bad.length) { results.push({ ...base, status: 'error', error: bad.length ? `Not an e-mail address: ${bad.join(', ')}` : 'No e-mail address' }); stepStatus = 'error'; continue; }
        const who = (context.contact && (context.contact.name || context.contact.profile_name)) || contactNumber || 'a customer';
        const appUrl = String(process.env.APP_URL || '').replace(/\/+$/, '');
        const text = [`Automation "${node.title || 'Automation'}" ran for ${who}${contactNumber ? ` (+${contactNumber})` : ''}.`,
          context.trigger_data && context.trigger_data.message_body ? `\nCustomer said: "${String(context.trigger_data.message_body).slice(0, 1000)}"` : '',
          appUrl && contactNumber ? `\nOpen the customer: ${appUrl}/#/customer/${contactNumber}` : ''].join('\n');
        const r = await sendMail({ to, subject: a.subject ? resolveVariables(String(a.subject), context) : `WhatsApp: ${who}`, text });
        if (r.ok) results.push({ ...base, status: 'applied', note: `E-mail sent to ${to.join(', ')}` });
        else { results.push({ ...base, status: r.skipped ? 'skipped' : 'error', error: r.error, note: r.skipped ? 'E-mail is not configured on this server (SMTP settings)' : undefined }); if (!r.skipped) stepStatus = 'error'; }
        continue;
      }
      if (a.kind === 'Assign to BDA' || a.kind === 'Assign to Agent') {
        // a.value may be a literal user id, or a template like "{{assigned_bda_id}}"
        // when the action is configured in "By variable" mode. Resolve first.
        const rawValue = resolveVariables(String(a.value || ''), context).trim();
        const userId = parseInt(rawValue, 10);
        if (!userId) {
          results.push({ ...base, status: 'error', error: 'no user selected' });
          stepStatus = 'error';
          continue;
        }
        if (!waNumber || !contactNumber) {
          results.push({ ...base, status: 'error', error: 'context missing wa_number or contact_number' });
          stepStatus = 'error';
          continue;
        }
        // Verify the user exists, is active, and is a bda_sales / admin
        const { rows: uRows } = await client.query(
          `SELECT id, display_name, role, is_active FROM coexistence.forgecrm_users WHERE id = $1`,
          [userId]
        );
        if (uRows.length === 0) {
          results.push({ ...base, status: 'error', error: `user ${userId} not found` });
          stepStatus = 'error';
          continue;
        }
        const u = uRows[0];
        if (u.is_active === false) {
          results.push({ ...base, status: 'error', error: `user ${u.display_name} is disabled` });
          stepStatus = 'error';
          continue;
        }

        // UPSERT — creates the contact row if it doesn't exist yet (new chats
        // won't have a row until someone saves). Preserves existing name/tags
        // if the row was already there.
        const { rows: cRows } = await client.query(
          `INSERT INTO coexistence.contacts (wa_number, contact_number, assigned_user_id, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (wa_number, contact_number) DO UPDATE
             SET assigned_user_id = EXCLUDED.assigned_user_id, updated_at = NOW()
           RETURNING wa_number, contact_number, assigned_user_id`,
          [waNumber, contactNumber, userId]
        );
        results.push({
          ...base,
          status: 'applied',
          assignedTo: { id: u.id, displayName: u.display_name, role: u.role },
          contact: cRows[0],
        });

      } else if (a.kind === 'Add Tag') {
        // a.value holds the tag NAME (from the builder dropdown). Resolve it to
        // the canonical {id,name,color,category_id} object so the contact's
        // tags JSONB matches the shape the rest of the app expects.
        const tagName = String(a.value || '').trim();
        if (!tagName) { results.push({ ...base, status: 'error', error: 'no tag selected' }); stepStatus = 'error'; continue; }
        if (!waNumber || !contactNumber) { results.push({ ...base, status: 'error', error: 'context missing wa_number or contact_number' }); stepStatus = 'error'; continue; }
        const { rows: tagRows } = await client.query(
          `SELECT id, name, color, category_id FROM coexistence.tags WHERE LOWER(name) = LOWER($1) LIMIT 1`,
          [tagName]
        );
        if (tagRows.length === 0) { results.push({ ...base, status: 'error', error: `tag "${tagName}" not found` }); stepStatus = 'error'; continue; }
        const tag = tagRows[0];
        // One tag per category (a new one replaces the old one in that category), dated.
        // Creates the contact row for brand-new chats; only the tags column is touched.
        const { tags: newTags, changed } = await require('../services/contactTags').applyTag(client, waNumber, contactNumber, tag);
        const already = !changed;
        context.contact = context.contact || {};
        context.contact.tags = newTags;
        if (!already) contactMutated = true;
        results.push({ ...base, status: already ? 'skipped' : 'applied', tag: { id: tag.id, name: tag.name }, note: already ? 'Contact already had this tag' : 'Tag added' });

      } else if (a.kind === 'Remove Tag') {
        const tagName = String(a.value || '').trim();
        if (!tagName) { results.push({ ...base, status: 'error', error: 'no tag selected' }); stepStatus = 'error'; continue; }
        if (!waNumber || !contactNumber) { results.push({ ...base, status: 'error', error: 'context missing wa_number or contact_number' }); stepStatus = 'error'; continue; }
        const { rows: cur } = await client.query(
          `SELECT tags FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2`,
          [waNumber, contactNumber]
        );
        if (cur.length === 0) { results.push({ ...base, status: 'skipped', note: 'No contact row — nothing to remove' }); continue; }
        const existing = cur[0].tags || [];
        // Match by id where resolvable, and always by name (case-insensitive) so
        // legacy tag entries with a different/missing id still get removed.
        const { rows: tagRows } = await client.query(
          `SELECT id FROM coexistence.tags WHERE LOWER(name) = LOWER($1) LIMIT 1`, [tagName]
        );
        const tagId = tagRows[0] && tagRows[0].id;
        const newTags = existing.filter(t => !(t && (String(t.name || '').toLowerCase() === tagName.toLowerCase() || (tagId && t.id === tagId))));
        const removed = newTags.length !== existing.length;
        await client.query(
          `UPDATE coexistence.contacts SET tags = $3::jsonb, updated_at = NOW() WHERE wa_number = $1 AND contact_number = $2`,
          [waNumber, contactNumber, JSON.stringify(newTags)]
        );
        context.contact = context.contact || {};
        context.contact.tags = newTags;
        if (removed) contactMutated = true;
        results.push({ ...base, status: removed ? 'applied' : 'skipped', note: removed ? 'Tag removed' : 'Contact did not have this tag' });

      } else if (a.kind === 'Set Custom Field') {
        // a.value is "Field Name = value". The contacts.custom_fields JSONB is
        // keyed by the field DEFINITION id (e.g. cf-city), not the name — so we
        // resolve name → id. The value is variable-resolved ({{name}} etc.).
        const raw = String(a.value || '');
        const ix = raw.indexOf('=');
        const fieldName = (ix >= 0 ? raw.slice(0, ix) : raw).trim();
        const rawVal    = ix >= 0 ? raw.slice(ix + 1).trim() : '';
        if (!fieldName) { results.push({ ...base, status: 'error', error: 'no field selected' }); stepStatus = 'error'; continue; }
        if (!waNumber || !contactNumber) { results.push({ ...base, status: 'error', error: 'context missing wa_number or contact_number' }); stepStatus = 'error'; continue; }
        const { rows: fRows } = await client.query(
          `SELECT id, name FROM coexistence.contact_field_definitions WHERE LOWER(name) = LOWER($1) LIMIT 1`,
          [fieldName]
        );
        if (fRows.length === 0) { results.push({ ...base, status: 'error', error: `custom field "${fieldName}" not found` }); stepStatus = 'error'; continue; }
        const fieldId = fRows[0].id;
        const value = resolveVariables(rawVal, context);
        const { rows: cur } = await client.query(
          `SELECT custom_fields FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2`,
          [waNumber, contactNumber]
        );
        const cf = { ...((cur[0] && cur[0].custom_fields) || {}) };
        cf[fieldId] = value;
        await client.query(
          `INSERT INTO coexistence.contacts (wa_number, contact_number, custom_fields, updated_at)
           VALUES ($1, $2, $3::jsonb, NOW())
           ON CONFLICT (wa_number, contact_number) DO UPDATE
             SET custom_fields = EXCLUDED.custom_fields, updated_at = NOW()`,
          [waNumber, contactNumber, JSON.stringify(cf)]
        );
        context.contact = context.contact || {};
        context.contact.custom_fields = cf;
        contactMutated = true;
        results.push({ ...base, status: 'applied', field: { id: fieldId, name: fRows[0].name }, value, note: 'Custom field set' });

      } else if (a.kind === 'Clear Custom Field') {
        const fieldName = String(a.value || '').trim();
        if (!fieldName) { results.push({ ...base, status: 'error', error: 'no field selected' }); stepStatus = 'error'; continue; }
        if (!waNumber || !contactNumber) { results.push({ ...base, status: 'error', error: 'context missing wa_number or contact_number' }); stepStatus = 'error'; continue; }
        const { rows: fRows } = await client.query(
          `SELECT id, name FROM coexistence.contact_field_definitions WHERE LOWER(name) = LOWER($1) LIMIT 1`,
          [fieldName]
        );
        if (fRows.length === 0) { results.push({ ...base, status: 'error', error: `custom field "${fieldName}" not found` }); stepStatus = 'error'; continue; }
        const fieldId = fRows[0].id;
        const { rows: cur } = await client.query(
          `SELECT custom_fields FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2`,
          [waNumber, contactNumber]
        );
        if (cur.length === 0) { results.push({ ...base, status: 'skipped', note: 'No contact row — nothing to clear' }); continue; }
        const cf = { ...(cur[0].custom_fields || {}) };
        const had = Object.prototype.hasOwnProperty.call(cf, fieldId);
        delete cf[fieldId];
        await client.query(
          `UPDATE coexistence.contacts SET custom_fields = $3::jsonb, updated_at = NOW() WHERE wa_number = $1 AND contact_number = $2`,
          [waNumber, contactNumber, JSON.stringify(cf)]
        );
        context.contact = context.contact || {};
        context.contact.custom_fields = cf;
        if (had) contactMutated = true;
        results.push({ ...base, status: had ? 'applied' : 'skipped', field: { id: fieldId, name: fRows[0].name }, note: had ? 'Custom field cleared' : 'Field was already empty' });

      } else {
        // Honest stub — no real side-effect handler for this kind in this build.
        results.push({ ...base, status: 'logged', note: ACTION_STUB_NOTES[a.kind] || 'Action recorded; no side-effect handler in this build.' });
      }
    } catch (err) {
      results.push({ ...base, status: 'error', error: err.message });
      stepStatus = 'error';
    }
  }

  return logStep(client, executionId, node, { actions, contact: { waNumber, contactNumber } }, { results }, stepStatus);
}

async function executeHandoffNode(client, executionId, node, context) { return X.executeHandoffNode(client, executionId, node, context, H()); }
async function executeAINode(client, executionId, node, context) { return X.executeAINode(client, executionId, node, context, H()); }
async function executeAPINode(client, executionId, node, context) { return X.executeAPINode(client, executionId, node, context, H()); }
async function executeSubflowNode(client, executionId, node, context) { return X.executeSubflowNode(client, executionId, node, context, H()); }

// Executable node types. Trigger + Send Message are the linear core; Condition
// (yes/no branch), Smart Delay (non-blocking send delay), and Action (Add Tag /
// Remove Tag etc.) are dispatched by the walker too — see walkFrom for how a
// Condition's matched result selects the 'yes'/'no' outgoing edge.
// handoff/ai/api/subflow handlers remain defined but unwired (not in the
// builder palette); an unknown type is skipped by the walker, not failed.
const NODE_HANDLERS = {
  trigger: executeTriggerNode,
  message: executeMessageNode,
  condition: executeConditionNode,
  delay: executeDelayNode,
  action: executeActionNode,
  api: executeAPINode,
  handoff: executeHandoffNode,
  ai: executeAINode,
  subflow: executeSubflowNode,
  choice: (client, executionId, node, context) => X.executeChoiceNode(client, executionId, node, context, H()),
  sheet: (client, executionId, node, context) => X.executeSheetNode(client, executionId, node, context, H()),
  ask: (client, executionId, node, context) => F.executeAskNode(client, executionId, node, context, H()),
  save: (client, executionId, node, context) => F.executeSaveNode(client, executionId, node, context, H()),
};

// ─── Graph Walker ────────────────────────────────────────────────────

async function executeAutomation(client, automation, context, opts = {}) {
  const config = automation.config || {};
  const nodes = config.nodes || [];
  const edges = config.edges || [];

  context.vars = { ...(context.vars || {}) };
  if (context.vars.__first_message === undefined) context.vars.__first_message = (context.trigger_data && context.trigger_data.message_body) || context.message_body || '';
  if (nodes.length === 0) {
    console.log(`[engine] Automation ${automation.id} has no nodes`);
    return null;
  }

  // Create execution record
  const { rows } = await client.query(
    `INSERT INTO coexistence.automation_executions
     (automation_id, status, trigger_type, trigger_data, contact_number, started_at, wa_number, version, parent_execution_id, retry_of)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      automation.id,
      'running',
      context.trigger_type || 'keyword',
      JSON.stringify(context.trigger_data || {}),
      context.contact_number || null,
      new Date().toISOString(),
      (context.trigger_data && context.trigger_data.wa_number) || null,
      automation.version || null,
      context.__parentExecutionId || null,
      opts.retryOf || null,
    ]
  );
  const execution = rows[0];

  try {
    // Find trigger node
    const triggerNode = nodes.find(n => n.type === 'trigger');
    if (!triggerNode) {
      throw new Error('No trigger node found in automation');
    }

    let startNodeId; const visited = new Set();
    if (opts.startNodeId) {
      startNodeId = opts.startNodeId; // retry: start again at the block that failed
    } else {
      // Execute trigger, then walk from the block connected to it
      await executeTriggerNode(client, execution.id, triggerNode, context);
      const triggerEdges = edges.filter(e => e.from === triggerNode.id);
      startNodeId = triggerEdges.length > 0 ? triggerEdges[0].to : null;
      visited.add(triggerNode.id);
    }

    const result = await walkFrom(client, execution.id, nodes, edges, startNodeId, context, visited);

    if (!result.paused) {
      await updateExecutionStatus(client, execution.id, 'success');
    }
    return execution;

  } catch (err) {
    console.error(`[engine] Execution error for automation ${automation.id}:`, err.message);
    await updateExecutionStatus(client, execution.id, 'error', err.message);
    return execution;
  }
}

// Walks the graph DFS from startNodeId. Returns { paused: boolean } —
// paused=true means a node signalled `step.__pauseExecution`, in which case
// the walker exited without finishing and the caller should NOT mark the
// execution as success (the pausing handler already flipped it to 'paused').
async function walkFrom(client, executionId, nodes, edges, startNodeId, context, visited = new Set()) {
  let currentNodeId = startNodeId;
  while (currentNodeId && !visited.has(currentNodeId)) {
    visited.add(currentNodeId);
    const node = nodes.find(n => n.id === currentNodeId);
    if (!node) break;

    const handler = NODE_HANDLERS[node.type];
    let step = null;
    if (handler) {
      step = await handler(client, executionId, node, context);
      // A Message node with waitForReply pauses the execution; exit cleanly —
      // the handler already flipped the execution row to status='paused'.
      if (step && step.__pauseExecution) {
        return { paused: true };
      }
      if (step && step.__fail) throw new Error(step.__fail);
    } else {
      // Unknown / unwired node type (e.g. handoff/ai/api/subflow — defined but
      // not in the builder palette). Skip it and continue down the chain rather
      // than failing the whole run.
      await logStep(
        client, executionId, node, {},
        { note: `Skipped unsupported node type "${node.type}".` },
        'skipped'
      );
    }

    // Pick the outgoing edge. A Condition node routes to its 'yes' (matched) or
    // 'no' (not-matched) handle based on the evaluated result logged by
    // executeConditionNode; every other node follows its default edge (falling
    // back to the first edge so a node with only a branch handle still moves on).
    let fromHandle = 'default';
    if (node.type === 'condition' && step && step.output_data) {
      fromHandle = step.output_data.matched ? 'yes' : 'no';
    }
    const fromEdges = edges.filter(e => e.from === currentNodeId);
    // API / AI blocks: follow a "success" or "error" connection when one is drawn.
    if (step && step.__branch && fromEdges.some(e => e.fromHandle === step.__branch)) fromHandle = step.__branch;
    let nextEdge;
    if (fromHandle === 'default' || fromHandle === 'success' || fromHandle === 'error') {
      if (fromHandle !== 'default') { const ex = fromEdges.find(e => e.fromHandle === fromHandle); if (ex) { currentNodeId = ex.to; continue; } }
      // Blocks with success/error outcomes never fall into the other outcome's connection.
      const branchy = step && step.__branch;
      nextEdge = fromEdges.find(e => !e.fromHandle || e.fromHandle === 'default')
        || (branchy ? null : fromEdges.find(e => !['success', 'error', 'yes', 'no'].includes(e.fromHandle)) || (branchy ? null : fromEdges[0]))
        || null;
    } else {
      // A branch with no connected edge ends the flow (no fallback to default —
      // that would wrongly send the not-matched path down the matched branch).
      nextEdge = fromEdges.find(e => e.fromHandle === fromHandle) || null;
    }
    currentNodeId = nextEdge ? nextEdge.to : null;
  }
  return { paused: false };
}

// Resume a paused execution. Atomically claims the row (status=paused →
// running) so concurrent inbound messages can't double-resume. Walks the
// graph from the children of the node where it paused, using the new
// inbound `record` as context.message_body.
async function resumeAutomation(client, executionId, record) {
  // Atomic claim — only one caller wins
  const { rows: claimed } = await client.query(
    `UPDATE coexistence.automation_executions
        SET status='running'
      WHERE id=$1 AND status='paused' AND expires_at>NOW()
     RETURNING id, automation_id, awaiting_node_id, trigger_data, contact_number, pause_kind, context, wa_number, paused_at`,
    [executionId]
  );
  if (claimed.length === 0) {
    // Already claimed by another worker, or expired
    return null;
  }
  const execRow = claimed[0];

  // Load the latest automation config
  const { rows: botRows } = await client.query(
    `SELECT id, name, config FROM coexistence.chatbots WHERE id = $1`,
    [execRow.automation_id]
  );
  if (botRows.length === 0) {
    await updateExecutionStatus(client, executionId, 'error', 'Automation no longer exists');
    return null;
  }
  const config = botRows[0].config || {};
  const nodes = config.nodes || [];
  const edges = config.edges || [];

  // Timed delay finished (no inbound message): rebuild the context from the run itself.
  if (!record) {
    const td = execRow.trigger_data || {};
    record = { contact_number: execRow.contact_number, message_body: td.message_body || null, message_type: 'resume',
      message_id: td.message_id, wa_number: td.wa_number || execRow.wa_number, phone_number_id: td.phone_number_id, timestamp: new Date().toISOString() };
  }
  // Build context from the fresh inbound record (mirrors evaluateTriggers)
  const context = {
    vars: (execRow.context && execRow.context.vars) || {},
    contact_number: record.contact_number,
    message_body: record.message_body,
    message_type: record.message_type,
    trigger_type: 'resume',
    trigger_data: {
      message_id: record.message_id,
      wa_number: record.wa_number,
      phone_number_id: record.phone_number_id,
      timestamp: record.timestamp,
      media_url: record.media_url,
      media_mime_type: record.media_mime_type,
      status: record.status,
      conversation: record.conversation || null,
      pricing: record.pricing || null,
      errors: record.errors || null,
    },
  };

  // Re-hydrate contact info same as evaluateTriggers does
  try {
    const { rows: contactRows } = await client.query(
      `SELECT name, profile_name, tags, custom_fields FROM coexistence.contacts
        WHERE wa_number = $1 AND contact_number = $2`,
      [record.wa_number, record.contact_number]
    );
    if (contactRows.length > 0) {
      context.contact = {
        name: contactRows[0].name,
        profile_name: contactRows[0].profile_name,
        contact_number: record.contact_number,
        tags: contactRows[0].tags || [],
        custom_fields: contactRows[0].custom_fields || {},
      };
    }
  } catch (e) { /* non-fatal */ }

  // Field definitions let resolveVariables map custom_fields (id-keyed) back to
  // their {{normalized_name}} tokens.
  try {
    const { rows: fdRows } = await client.query(`SELECT id, name FROM coexistence.contact_field_definitions`);
    context.field_defs = fdRows;
  } catch (e) { context.field_defs = []; }

  // Find the node we paused at. For a Message node with waitForReply we
  // resume at its CHILDREN (the reply continues the flow). For an AI Agent
  // in conversational mode we resume AT THE SAME node — it needs to take the
  // next turn against the customer's new message.
  const pausedNode = nodes.find(n => n.id === execRow.awaiting_node_id);
  if (!pausedNode) {
    await updateExecutionStatus(client, executionId, 'error', `Paused node ${execRow.awaiting_node_id} no longer in automation config`);
    return null;
  }
  // Resume at the child of the paused node (a Message node with waitForReply).
  let nextEdges = edges.filter(e =>
    e.from === execRow.awaiting_node_id && (!e.fromHandle || e.fromHandle === 'default')
  );
  let startNodeId = nextEdges.length > 0 ? nextEdges[0].to : null;
  // Written before our question reached them (people often send two or three messages in a row).
  const early = record.message_type !== 'resume' && execRow.paused_at && Date.parse(record.timestamp) <= new Date(execRow.paused_at).getTime() + 2000;
  // Not an answer: put the run back exactly as it was, without sending anything.
  const keepWaiting = async () => {
    await client.query(`UPDATE coexistence.automation_executions SET status = 'paused' WHERE id = $1 AND status = 'running'`, [executionId]);
    return execRow;
  };
  // A Choice: follow the exit of the option the customer picked.
  if (pausedNode.type === 'choice' && record.message_type !== 'resume') {
    const r = X.resolveChoiceReply(pausedNode, context, { early });
    if (r.handle === 'wait') return keepWaiting();
    if (r.handle === 'again') startNodeId = pausedNode.id; // ask the same question again
    else {
      if ((r.pick || r.typed) && pausedNode.saveAs) F.remember(context, pausedNode, r.pick ? r.pick.title : r.typed);
      const ex = edges.find(e => e.from === pausedNode.id && e.fromHandle === r.handle);
      startNodeId = ex ? ex.to : null;
    }
    try {
      await logStep(client, executionId, { ...pausedNode, title: `${pausedNode.title || 'Choice'} — answer` },
        { reply: context.message_body }, r.pick ? { picked: r.pick.title, number: r.number } : { picked: null, next: r.handle === 'again' ? 'asked again' : r.typed ? 'typed answer kept' : 'other answer' }, 'success');
    } catch (e) { /* log only */ }
  }
  // An Ask block: check the answer, then go on, ask again, or take the "Other" exit.
  if (pausedNode.type === 'ask' && record.message_type !== 'resume') {
    const r = await F.resolveAskReply(client, pausedNode, context, record, { early });
    if (r.handle === 'wait') return keepWaiting();
    if (r.handle === 'again') startNodeId = pausedNode.id;
    else if (r.handle === 'other') { const ex = edges.find(e => e.from === pausedNode.id && e.fromHandle === 'other'); startNodeId = ex ? ex.to : null; }
    try {
      await logStep(client, executionId, { ...pausedNode, title: `${pausedNode.title || 'Ask'} — answer` },
        { reply: context.message_body }, r.handle === 'default' ? { saved: r.value } : { saved: null, next: r.handle === 'again' ? 'asked again' : 'other answer' }, 'success');
    } catch (e) { /* log only */ }
  }
  if (!startNodeId) {
    // Paused with nothing downstream — just close it out
    await client.query(
      `UPDATE coexistence.automation_executions
          SET status='success', awaiting_node_id=NULL, pause_kind=NULL, resume_at=NULL, completed_at=NOW()
        WHERE id=$1`,
      [executionId]
    );
    return execRow;
  }

  console.log(`[engine] Resuming execution=${executionId} automation=${execRow.automation_id} from node=${startNodeId}`);

  try {
    // visited Set deliberately empty — the resumed walk treats startNodeId
    // as fresh. Cycle protection still works because walkFrom adds each
    // node as it visits.
    await client.query(`UPDATE coexistence.automation_executions SET awaiting_node_id=NULL, pause_kind=NULL, resume_at=NULL WHERE id=$1`, [executionId]);
    const result = await walkFrom(client, executionId, nodes, edges, startNodeId, context);
    if (!result.paused) {
      await client.query(
        `UPDATE coexistence.automation_executions
            SET status='success', awaiting_node_id=NULL, completed_at=NOW()
          WHERE id=$1`,
        [executionId]
      );
    }
    return execRow;
  } catch (err) {
    console.error(`[engine] Resume error for execution ${executionId}:`, err.message);
    await client.query(
      `UPDATE coexistence.automation_executions
          SET status='error', awaiting_node_id=NULL, error_message=$2, completed_at=NOW()
        WHERE id=$1`,
      [executionId, err.message]
    );
    return execRow;
  }
}

// ─── Run limits ──────────────────────────────────────────────────────
// Set on the trigger node:
//   runLimit:   'always' (default) | 'once' (once per contact, ever) | 'cooldown'
//   cooldownHours: for 'cooldown', minimum hours between runs for the same contact
//   dailyCap:   max runs of this automation per day (all contacts, IST day); 0/empty = no cap
async function checkRunLimits(client, automation, triggerNode, contactNumber) {
  const mode = triggerNode.runLimit || 'always';
  try {
    if (mode === 'once' && contactNumber) {
      const { rows } = await client.query(
        `SELECT 1 FROM coexistence.automation_executions
          WHERE automation_id = $1 AND contact_number = $2 AND status <> 'cancelled' LIMIT 1`,
        [automation.id, contactNumber]);
      if (rows.length) return { ok: false, reason: 'already ran for this contact' };
    }
    if (mode === 'cooldown' && contactNumber) {
      const hours = Math.max(0.1, Number(triggerNode.cooldownHours) || 24);
      const { rows } = await client.query(
        `SELECT 1 FROM coexistence.automation_executions
          WHERE automation_id = $1 AND contact_number = $2 AND status <> 'cancelled'
            AND created_at > NOW() - ($3::numeric * INTERVAL '1 hour') LIMIT 1`,
        [automation.id, contactNumber, hours]);
      if (rows.length) return { ok: false, reason: `ran in the last ${hours}h for this contact` };
    }
    const cap = parseInt(triggerNode.dailyCap, 10);
    if (cap > 0) {
      const { rows } = await client.query(
        `SELECT COUNT(*)::int AS n FROM coexistence.automation_executions
          WHERE automation_id = $1 AND status <> 'cancelled'
            AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`,
        [automation.id]);
      if (rows[0].n >= cap) return { ok: false, reason: `daily cap ${cap} reached` };
    }
  } catch (e) {
    console.error('[engine] limit check failed (allowing run):', e.message);
  }
  return { ok: true };
}

// ─── Timed delays + retries ──────────────────────────────────────────
// Called every minute for each business (index.js scheduler).
async function resumeDueDelays(limit = 100) {
  const client = await pool.connect();
  let resumed = 0;
  try {
    const { rows } = await client.query(
      `SELECT id FROM coexistence.automation_executions
        WHERE status = 'paused' AND pause_kind = 'delay' AND resume_at <= NOW() ORDER BY resume_at LIMIT $1`, [limit]);
    for (const r of rows) {
      try { if (await resumeAutomation(client, r.id, null)) resumed++; }
      catch (e) { console.error(`[engine] delay resume ${r.id} failed:`, e.message); }
    }
  } finally { client.release(); }
  return resumed;
}

// Re-run a failed execution from the block that failed (same contact and trigger data).
async function retryExecution(executionId) {
  const client = await pool.connect();
  try {
    const { rows: ex } = await client.query(`SELECT * FROM coexistence.automation_executions WHERE id = $1`, [executionId]);
    const e = ex[0];
    if (!e) throw Object.assign(new Error('Execution not found'), { status: 404 });
    if (e.status !== 'error') throw Object.assign(new Error('Only failed runs can be retried'), { status: 409 });
    const { rows: st } = await client.query(
      `SELECT node_id FROM coexistence.automation_execution_steps WHERE execution_id = $1 AND status = 'error' ORDER BY id DESC LIMIT 1`, [executionId]);
    const { rows: bot } = await client.query(`SELECT id, name, status, trigger_type, config, version FROM coexistence.chatbots WHERE id = $1`, [e.automation_id]);
    if (!bot[0]) throw Object.assign(new Error('Automation no longer exists'), { status: 404 });
    const nodes = (bot[0].config && bot[0].config.nodes) || [];
    const startNodeId = st[0] && nodes.some(n => n.id === st[0].node_id) ? st[0].node_id : null;
    const td = e.trigger_data || {};
    const context = { contact_number: e.contact_number, message_body: td.message_body || null, message_type: 'retry', trigger_type: 'retry',
      trigger_data: td, vars: (e.context && e.context.vars) || {} };
    const { rows: c } = await client.query(`SELECT name, profile_name, tags, custom_fields FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2`, [td.wa_number || e.wa_number, e.contact_number]);
    if (c[0]) context.contact = { ...c[0], contact_number: e.contact_number };
    const run = await executeAutomation(client, bot[0], context, { startNodeId, retryOf: e.id });
    return run;
  } finally { client.release(); }
}

// ─── Trigger Evaluation ──────────────────────────────────────────────

/**
 * New = this is the first message in the chat (from either side) AND the person was not already
 * known: no contact saved, imported or written to earlier, and no earlier lead with this phone.
 * The few minutes of slack cover the contact and lead rows Rarevo makes for this very message.
 */
async function isNewCustomer(client, record) {
  const { rows } = await client.query(
    `WITH cur AS (SELECT id, timestamp, created_at FROM coexistence.chat_history WHERE message_id = $3)
     SELECT EXISTS (SELECT 1 FROM cur) AS stored,
       EXISTS (SELECT 1 FROM coexistence.chat_history h, cur WHERE h.wa_number = $1 AND h.contact_number = $2 AND h.id <> cur.id
                AND h.template_meta->>'otp' IS NULL -- a website login code is not a chat
                AND (h.timestamp, h.id) < (cur.timestamp, cur.id)) AS earlier_chat,
       EXISTS (SELECT 1 FROM coexistence.contacts c, cur WHERE c.contact_number = $2 AND c.created_at < cur.created_at - INTERVAL '3 minutes') AS known_contact,
       EXISTS (SELECT 1 FROM coexistence.leads l, cur WHERE RIGHT(regexp_replace(COALESCE(l.phone, ''), '\\D', '', 'g'), 10) = RIGHT($2, 10)
                AND l.created_at < cur.created_at - INTERVAL '3 minutes') AS known_lead`,
    [record.wa_number, record.contact_number, record.message_id]);
  const r = rows[0];
  return r.stored && !r.earlier_chat && !r.known_contact && !r.known_lead;
}

/** A person from the team wrote in the chat: a flow waiting for this customer's answer stops, so nobody talks over them. */
async function stopWaitingFlows(waNumber, contactNumber) {
  const { rowCount } = await pool.query(
    `UPDATE coexistence.automation_executions
        SET status = 'cancelled', awaiting_node_id = NULL, pause_kind = NULL, resume_at = NULL, completed_at = NOW(), error_message = 'Stopped: a team member replied'
      WHERE wa_number = $1 AND contact_number = $2 AND status = 'paused'`, [waNumber, contactNumber]);
  return rowCount;
}

async function evaluateTriggers(messageRecord) {
  const client = await pool.connect();
  const executions = [];

  try {
    // Fetch all active automations
    const { rows: automations } = await client.query(
      `SELECT id, name, status, trigger_type, config
       FROM coexistence.chatbots
       WHERE status = 'active'`
    );

    const context = {
      contact_number: messageRecord.contact_number,
      message_body: messageRecord.message_body,
      message_type: messageRecord.message_type,
      trigger_type: 'keyword',
      trigger_data: {
        referral: messageRecord.referral || null,
        message_body: messageRecord.message_body || null,
        message_id: messageRecord.message_id,
        wa_number: messageRecord.wa_number,
        phone_number_id: messageRecord.phone_number_id,
        timestamp: messageRecord.timestamp,
        media_url: messageRecord.media_url,
        media_mime_type: messageRecord.media_mime_type,
        status: messageRecord.status,
        conversation: messageRecord.conversation || null,
        pricing: messageRecord.pricing || null,
        errors: messageRecord.errors || null,
      },
    };

    // Try to load contact data
    try {
      const { rows: contactRows } = await client.query(
        `SELECT name, profile_name, tags, custom_fields
         FROM coexistence.contacts
         WHERE wa_number = $1 AND contact_number = $2
         LIMIT 1`,
        [messageRecord.wa_number, messageRecord.contact_number]
      );
      if (contactRows.length > 0) {
        context.contact = {
          name: contactRows[0].name,
          profile_name: contactRows[0].profile_name,
          contact_number: messageRecord.contact_number,
          tags: contactRows[0].tags || [],
          custom_fields: contactRows[0].custom_fields || {},
        };
      }
    } catch (e) {
      // Contact lookup failed, continue without contact data
    }

    // Field definitions for {{custom_field_name}} resolution + AI persistence.
    try {
      const { rows: fdRows } = await client.query(`SELECT id, name FROM coexistence.contact_field_definitions`);
      context.field_defs = fdRows;
    } catch (e) { context.field_defs = []; }

    // Which automations should fire for this message. Order of priority:
    //   1. New contact  — the contact's first-ever message on this number (welcome flows).
    //                     When one fires, nothing else runs for this message (no double replies).
    //   2. Keyword      — a specific word / phrase.
    //   3. Any message  — fallback when no keyword matched.
    const isIncoming = messageRecord.direction !== 'outgoing'
      && !['status', 'reaction'].includes(messageRecord.message_type);
    let firstEver = null;
    const isFirstEver = async () => {
      if (firstEver !== null) return firstEver;
      try { firstEver = await isNewCustomer(client, messageRecord); } catch (e) { console.error('[engine] new-customer check failed (treated as old):', e.message); firstEver = false; }
      return firstEver;
    };
    const inAnotherFlow = async () => {
      try {
        const { rows } = await client.query(
          `SELECT 1 FROM coexistence.automation_executions
            WHERE contact_number = $1 AND status IN ('running','paused','waiting')
              AND created_at > NOW() - INTERVAL '1 hour' LIMIT 1`, [messageRecord.contact_number]);
        return rows.length > 0;
      } catch (e) { return false; }
    };

    const buckets = { adClick: [], category: [], newContact: [], keyword: [], returningContact: [], anyMessage: [] };
    for (const automation of automations) {
      const config = automation.config || {};
      const nodes = config.nodes || [];
      const triggerNode = nodes.find(n => n.type === 'trigger');
      if (!triggerNode) continue;

      // WhatsApp-account filter: if the trigger node names specific accounts,
      // only fire when the inbound record arrived on one of them. Empty/missing
      // = listen on every account.
      const triggerAccounts = Array.isArray(triggerNode.triggerAccounts) ? triggerNode.triggerAccounts : [];
      if (triggerAccounts.length > 0 && !triggerAccounts.includes(messageRecord.wa_number)) continue;

      // Category audience: an automation can be only for customers in some categories,
      // or for everyone except them, so one category never gets another category's flow.
      if (!audienceAllows(triggerNode.audience, (context.contact && context.contact.tags) || [])) continue;

      const triggerKind = triggerNode.triggerKind || 'keyword';
      if (buckets[triggerKind]) buckets[triggerKind].push({ automation, triggerNode });
      // Other legacy kinds (link / qr / tagApplied / webhook / apiEvent) don't fire.
    }

    // Status receipts (sent/delivered/read) never start an automation.
    if (!isIncoming) return executions;

    // One customer message → at most ONE automation reply (no duplicates).
    const run = async (automation, triggerNode, kind, why) => {
      const limit = await checkRunLimits(client, automation, triggerNode, messageRecord.contact_number);
      if (!limit.ok) {
        console.log(`[engine] ${why}: automation=${automation.id} skipped (${limit.reason})`);
        executions.skipped = { automation_id: automation.id, reason: limit.reason };
        return false;
      }
      console.log(`[engine] ${why}: automation=${automation.id}`);
      const execution = await executeAutomation(client, automation, { ...context, trigger_type: kind });
      if (execution) executions.push(execution);
      return !!execution;
    };

    // 1. Meta ad (Click-to-WhatsApp): came from an ad (Meta `referral`), or the
    //    message contains the ad's prefilled text. Optional ad-ID filter.
    const referral = messageRecord.referral || null;
    // An automation made for this exact ad wins over a general "any ad" one.
    const hasAdIds = (n) => String(n.adIds || '').trim() !== '';
    buckets.adClick.sort((x, y) => Number(hasAdIds(y.triggerNode)) - Number(hasAdIds(x.triggerNode)));
    for (const { automation, triggerNode } of buckets.adClick) {
      const adIds = String(triggerNode.adIds || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean);
      const fromAd = !!referral && (adIds.length === 0 || adIds.includes(String(referral.source_id || '')));
      const kws = keywordList(triggerNode);
      const kwHit = kws.length > 0 && !!matchesAnyKeyword(messageRecord.message_body, { ...triggerNode, matchType: triggerNode.matchType || 'contains' });
      const fire = triggerNode.requireAdReferral ? (fromAd && (kws.length === 0 || kwHit)) : (fromAd || kwHit);
      if (fire && await run(automation, triggerNode, 'ad', fromAd ? `Meta ad ${referral.source_id || ''}` : 'Ad keyword')) return executions;
    }

    // 1b. Message category (marketing): the message matched a saved category
    //     (same pre-filled wording or keywords). A "Message category" trigger
    //     with no categories chosen listens to every category. A category can
    //     also name its automation directly (Marketing page → Categories).
    const catId = messageRecord.category_id != null ? String(messageRecord.category_id) : '';
    if (catId) {
      const why = `Category ${messageRecord.category_name || catId}`;
      for (const { automation, triggerNode } of buckets.category) {
        const ids = (Array.isArray(triggerNode.categoryIds) ? triggerNode.categoryIds : String(triggerNode.categoryIds || '').split(/[,\s]+/))
          .map(x => String(x).trim()).filter(Boolean);
        if (ids.length && !ids.includes(catId)) continue;
        if (await run(automation, triggerNode, 'category', why)) return executions;
      }
      const linkedId = messageRecord.category_automation_id != null ? String(messageRecord.category_automation_id) : '';
      const linked = linkedId && automations.find(a => String(a.id) === linkedId);
      if (linked && !buckets.category.some(b => b.automation === linked)) {
        const tn = ((linked.config || {}).nodes || []).find(n => n.type === 'trigger');
        const acc = tn && Array.isArray(tn.triggerAccounts) ? tn.triggerAccounts : [];
        if (tn && (!acc.length || acc.includes(messageRecord.wa_number)) && audienceAllows(tn.audience, (context.contact && context.contact.tags) || []) && await run(linked, tn, 'category', why + ' (linked)')) return executions;
      }
    }

    // 2. New contact (welcome) — first-ever message only.
    if (buckets.newContact.length && await isFirstEver()) {
      for (const { automation, triggerNode } of buckets.newContact) {
        if (await run(automation, triggerNode, 'newContact', 'New contact')) return executions;
      }
    }

    // 3. Keyword — if several automations match, only the best one replies:
    //    exact match > starts with > contains, then the longest keyword.
    const RANK = { exact: 3, starts: 2, contains: 1 };
    const hits = [];
    for (const { automation, triggerNode } of buckets.keyword) {
      const hit = matchesAnyKeyword(messageRecord.message_body, triggerNode);
      if (hit) hits.push({ automation, triggerNode, hit, score: (RANK[triggerNode.matchType || 'exact'] || 0) * 1000 + hit.length });
    }
    hits.sort((x, y) => y.score - x.score);
    for (const h of hits) {
      if (await run(h.automation, h.triggerNode, 'keyword', `Keyword match "${h.hit}"`)) return executions;
    }

    // 3b. Returning customer — has messaged this number before. After keywords so a
    //     specific keyword reply still wins; skipped while another flow is running.
    if (buckets.returningContact.length && !(await isFirstEver())) {
      for (const { automation, triggerNode } of buckets.returningContact) {
        if (triggerNode.skipIfInFlow !== false && await inAnotherFlow()) continue;
        if (await run(automation, triggerNode, 'returningContact', 'Returning customer')) return executions;
      }
    }

    // 4. Any message — optional fallback (only if you created one).
    for (const { automation, triggerNode } of buckets.anyMessage) {
      if (triggerNode.skipIfInFlow !== false && await inAnotherFlow()) continue;
      if (triggerNode.requireTag) {
        const tags = (context.contact && context.contact.tags) || [];
        if (!tags.includes(triggerNode.requireTag)) continue;
      }
      if (await run(automation, triggerNode, 'anyMessage', 'Any message')) return executions;
    }

  } catch (err) {
    console.error('[engine] evaluateTriggers error:', err.message);
  } finally {
    client.release();
  }

  return executions;
}

module.exports = {
  audienceAllows,
  stopWaitingFlows,
  isNewCustomer,
  hasAnyWord,
  resumeDueDelays,
  executeActionNode,
  retryExecution,
  evaluateTriggers,
  executeAutomation,
  resumeAutomation,
  matchesKeyword,
  matchesAnyKeyword,
  keywordList,
  checkRunLimits,
  resolveVariables,
  evaluateConditions,
};
