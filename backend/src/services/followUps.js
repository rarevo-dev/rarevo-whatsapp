// Follow-up sequences: timed WhatsApp follow-ups for leads/customers.
// Rules: business working hours + time zone; stop when the customer replies, when the lead
// reaches a stop status (won/lost by default) or when the customer opts out (STOP);
// WhatsApp's 24-hour rule: free text only inside the window, otherwise an approved template.
const pool = require('../db');

const UNIT = { minutes: 60000, hours: 3600000, days: 86400000 };
const OPT_OUT = /^\s*(stop|unsubscribe|opt[\s-]?out|stop all|cancel|band karo|बंद)\s*[.!]*\s*$/i;
const OPT_IN = /^\s*(start|subscribe|unstop)\s*[.!]*\s*$/i;
// Same normalisation as leads/imports: 10-digit numbers get the country code (default 91).
const digits = (p) => {
  const r = require('./leadImport').normalizePhone(p, process.env.DEFAULT_COUNTRY_CODE || '91');
  return r.value || String(p || '').replace(/\D/g, '');
};

// ── Time helpers ─────────────────────────────────────────────────────────
function localParts(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(date).map(x => [x.type, x.value]));
  const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
  return { minutes: Number(p.hour) * 60 + Number(p.minute), dow };
}
const toMin = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
/** Earliest moment ≥ date that falls inside working hours (business time zone). */
function nextWorkingTime(date, wh, tz) {
  if (!wh || wh.enabled === false) return date;
  const days = Array.isArray(wh.days) && wh.days.length ? wh.days.map(Number) : [1, 2, 3, 4, 5, 6];
  const start = toMin(wh.start || '09:00'); const end = toMin(wh.end || '19:00');
  let t = new Date(Math.ceil(date.getTime() / 60000) * 60000);
  for (let i = 0; i < 8 * 24 * 4; i++) { // at most ~8 days of 15-minute probes
    const { minutes, dow } = localParts(t, tz);
    if (days.includes(dow) && minutes >= start && minutes < end) return t;
    if (days.includes(dow) && minutes < start) { t = new Date(t.getTime() + (start - minutes) * 60000); continue; }
    t = new Date(t.getTime() + ((1440 - minutes) + start) * 60000); // next day at start
  }
  return date;
}
function stepDelayMs(step) { return Math.max(0, Number(step.delayValue) || 0) * (UNIT[step.delayUnit] || UNIT.hours); }

async function bizTz(client) {
  const { rows } = await client.query(`SELECT timezone FROM coexistence.businesses WHERE id = coexistence.current_business_id()`).catch(() => ({ rows: [] }));
  return (rows[0] && rows[0].timezone) || 'Asia/Kolkata';
}

// ── Enrolment ────────────────────────────────────────────────────────────
async function enroll(client, { sequence, leadId = null, phone, name = null, by = null }) {
  const p = digits(phone);
  if (!p) return { ok: false, reason: 'no phone' };
  if (!sequence.active) return { ok: false, reason: 'sequence is paused' };
  const steps = sequence.steps || [];
  if (!steps.length) return { ok: false, reason: 'sequence has no steps' };
  const { rows: opt } = await client.query(`SELECT 1 FROM coexistence.contacts WHERE contact_number = $1 AND opted_out LIMIT 1`, [p]);
  if (opt.length) return { ok: false, reason: 'customer opted out' };
  const tz = await bizTz(client);
  const runAt = nextWorkingTime(new Date(Date.now() + stepDelayMs(steps[0])), sequence.working_hours, tz);
  const { rows } = await client.query(
    `INSERT INTO coexistence.follow_up_enrollments (sequence_id, lead_id, phone, name, step_index, next_run_at, enrolled_by)
     VALUES ($1,$2,$3,$4,0,$5,(SELECT id FROM coexistence.forgecrm_users WHERE id = $6)) ON CONFLICT (sequence_id, phone) WHERE status = 'active' DO NOTHING RETURNING id`,
    [sequence.id, leadId, p, name, runAt.toISOString(), by]);
  return rows[0] ? { ok: true, enrollmentId: Number(rows[0].id), nextRunAt: runAt } : { ok: false, reason: 'already enrolled' };
}

async function stopForPhone(client, phone, reason, { sequenceId = null, onlyStopOnReply = false } = {}) {
  const { rowCount } = await client.query(
    `UPDATE coexistence.follow_up_enrollments e SET status = 'stopped', stop_reason = $2, next_run_at = NULL, updated_at = NOW()
      WHERE e.status = 'active' AND e.phone = $1 AND ($3::bigint IS NULL OR e.sequence_id = $3)
        AND (NOT $4 OR EXISTS (SELECT 1 FROM coexistence.follow_up_sequences s WHERE s.id = e.sequence_id AND s.stop_on_reply))`,
    [digits(phone), reason, sequenceId, onlyStopOnReply]);
  return rowCount;
}

// Incoming WhatsApp message: opt-out / opt-in keywords, stop sequences on reply.
async function onInbound(record) {
  if (!record || record.direction === 'outgoing' || ['status', 'reaction'].includes(record.message_type)) return;
  const client = await pool.connect();
  try {
    const body = String(record.message_body || '');
    if (OPT_OUT.test(body)) {
      await client.query(
        `INSERT INTO coexistence.contacts (wa_number, contact_number, opted_out, opted_out_at) VALUES ($1,$2,TRUE,NOW())
         ON CONFLICT (wa_number, contact_number) DO UPDATE SET opted_out = TRUE, opted_out_at = NOW()`, [record.wa_number, record.contact_number]);
      await stopForPhone(client, record.contact_number, 'customer opted out (STOP)');
      return { optedOut: true };
    }
    if (OPT_IN.test(body)) await client.query(`UPDATE coexistence.contacts SET opted_out = FALSE, opted_out_at = NULL WHERE wa_number = $1 AND contact_number = $2`, [record.wa_number, record.contact_number]);
    const n = await stopForPhone(client, record.contact_number, 'customer replied', { onlyStopOnReply: true });
    return { stopped: n };
  } finally { client.release(); }
}

async function onLeadCreated(client, lead) {
  if (!lead || !lead.phone) return [];
  const { rows: seqs } = await client.query(`SELECT * FROM coexistence.follow_up_sequences WHERE active AND trigger = 'lead_created'`);
  const out = [];
  for (const s of seqs) {
    if ((s.trigger_sources || []).length && !(s.trigger_sources || []).map(x => x.toLowerCase()).includes(String(lead.source || '').toLowerCase())) continue;
    out.push({ sequenceId: Number(s.id), ...(await enroll(client, { sequence: s, leadId: lead.id, phone: lead.phone, name: lead.name })) });
  }
  return out;
}

async function onLeadStatus(client, leadId, status) {
  const { rowCount } = await client.query(
    `UPDATE coexistence.follow_up_enrollments e SET status = 'stopped', stop_reason = 'lead ' || $2, next_run_at = NULL, updated_at = NOW()
      FROM coexistence.follow_up_sequences s
     WHERE e.sequence_id = s.id AND e.status = 'active' AND e.lead_id = $1 AND $2 = ANY(s.stop_on_status)`, [leadId, status]);
  return rowCount;
}

// ── Sending due steps ────────────────────────────────────────────────────
async function sendStep(client, enr, step) {
  const { resolveAccount, insertPendingRow, secondsSinceLastIncoming } = require('./messageSender');
  const { enqueueSend } = require('../queue/sendQueue');
  const { account, error } = await resolveAccount({});
  if (error || !account) return { result: 'failed', error: error || 'No WhatsApp number connected' };
  let inWindow = false;
  try { const s = await secondsSinceLastIncoming({ accountPhoneNumberId: account.phoneNumberId, contactNumber: enr.phone }); inWindow = s != null && s < 86400; } catch { inWindow = false; }
  const fill = (t) => String(t || '').replace(/\{\{\s*(name|first_name)\s*\}\}/gi, (m, k) => (k.toLowerCase() === 'first_name' ? String(enr.name || '').split(' ')[0] : enr.name || ''));
  if (step.text && (inWindow || !step.template)) {
    if (!inWindow) return { result: 'failed', error: 'Outside the 24-hour WhatsApp window: add an approved template to this step' };
    const body = fill(step.text).slice(0, 4096);
    const localId = await insertPendingRow({ account, toNumber: enr.phone, messageType: 'text', messageBody: body });
    await enqueueSend({ kind: 'text', accountId: account.id, to: enr.phone, localMessageId: localId, payload: { body } });
    return { result: 'sent', kind: 'text', messageId: localId };
  }
  if (step.template) {
    const { rows } = await client.query(`SELECT name, language, status FROM coexistence.message_templates WHERE name = $1 ORDER BY (status = 'APPROVED') DESC LIMIT 1`, [step.template]);
    if (!rows[0] || String(rows[0].status).toUpperCase() !== 'APPROVED') return { result: 'failed', error: `Template "${step.template}" is not approved` };
    const localId = await insertPendingRow({ account, toNumber: enr.phone, messageType: 'template', messageBody: `[template] ${rows[0].name}` });
    await enqueueSend({ kind: 'template', accountId: account.id, to: enr.phone, localMessageId: localId,
      payload: { name: rows[0].name, languageCode: step.language || rows[0].language || 'en', components: [] } });
    return { result: 'sent', kind: 'template', messageId: localId };
  }
  return { result: 'failed', error: 'Step has no message' };
}

/** Process due enrolments of the current business. Returns counts. */
async function runDue(limit = 200) {
  const client = await pool.connect();
  const out = { sent: 0, failed: 0, skipped: 0, completed: 0, stopped: 0 };
  try {
    const tz = await bizTz(client);
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT e.*, s.steps, s.working_hours, s.stop_on_status, s.active AS seq_active, s.name AS seq_name
         FROM coexistence.follow_up_enrollments e JOIN coexistence.follow_up_sequences s ON s.id = e.sequence_id
        WHERE e.status = 'active' AND e.next_run_at <= NOW()
        ORDER BY e.next_run_at LIMIT $1 FOR UPDATE OF e SKIP LOCKED`, [limit]);
    for (const e of rows) {
      const hist = Array.isArray(e.history) ? e.history : [];
      const stop = async (reason) => { await client.query(`UPDATE coexistence.follow_up_enrollments SET status='stopped', stop_reason=$2, next_run_at=NULL, updated_at=NOW() WHERE id=$1`, [e.id, reason]); out.stopped++; };
      if (!e.seq_active) { await client.query(`UPDATE coexistence.follow_up_enrollments SET next_run_at = NOW() + INTERVAL '1 hour' WHERE id = $1`, [e.id]); continue; }
      const { rows: opt } = await client.query(`SELECT 1 FROM coexistence.contacts WHERE contact_number = $1 AND opted_out LIMIT 1`, [e.phone]);
      if (opt.length) { await stop('customer opted out'); continue; }
      let leadStatus = null;
      if (e.lead_id) { const { rows: l } = await client.query(`SELECT status FROM coexistence.leads WHERE id = $1`, [e.lead_id]); leadStatus = l[0] && l[0].status; }
      if (leadStatus && (e.stop_on_status || []).includes(leadStatus)) { await stop(`lead ${leadStatus}`); continue; }
      // Outside working hours (e.g. the clock moved past closing time): move to the next slot.
      const slot = nextWorkingTime(new Date(), e.working_hours, tz);
      if (slot.getTime() - Date.now() > 60000) { await client.query(`UPDATE coexistence.follow_up_enrollments SET next_run_at=$2 WHERE id=$1`, [e.id, slot.toISOString()]); continue; }
      const steps = e.steps || [];
      const step = steps[e.step_index];
      let entry;
      if (!step) entry = { step: e.step_index, at: new Date().toISOString(), result: 'skipped', error: 'step no longer exists' };
      else if (Array.isArray(step.onlyIfStatus) && step.onlyIfStatus.length && !step.onlyIfStatus.includes(leadStatus)) {
        entry = { step: e.step_index, at: new Date().toISOString(), result: 'skipped', error: `lead status is ${leadStatus || 'unknown'}` }; out.skipped++;
      } else {
        try { entry = { step: e.step_index, at: new Date().toISOString(), ...(await sendStep(client, e, step)) }; }
        catch (err) { entry = { step: e.step_index, at: new Date().toISOString(), result: 'failed', error: err.message }; }
        if (entry.result === 'sent') out.sent++; else out.failed++;
      }
      // A failed send is retried up to 3 times (15 min apart) before moving on.
      if (entry.result === 'failed' && (e.attempts || 0) < 2 && !/24-hour|not approved|no message/i.test(entry.error || '')) {
        await client.query(`UPDATE coexistence.follow_up_enrollments SET attempts = attempts + 1, history = $2, next_run_at = NOW() + INTERVAL '15 minutes', updated_at = NOW() WHERE id = $1`,
          [e.id, JSON.stringify([...hist, { ...entry, retry: true }])]);
        continue;
      }
      const next = e.step_index + 1;
      if (next >= steps.length) {
        const anySent = [...hist, entry].some(h => h.result === 'sent');
        await client.query(`UPDATE coexistence.follow_up_enrollments SET status=$3, step_index=$2, history=$4, next_run_at=NULL, attempts=0, stop_reason=$5, updated_at=NOW() WHERE id=$1`,
          [e.id, next, anySent ? 'completed' : 'failed', JSON.stringify([...hist, entry]), anySent ? null : 'no step could be sent']);
        out.completed++;
      } else {
        const runAt = nextWorkingTime(new Date(Date.now() + stepDelayMs(steps[next])), e.working_hours, tz);
        await client.query(`UPDATE coexistence.follow_up_enrollments SET step_index=$2, history=$3, next_run_at=$4, attempts=0, updated_at=NOW() WHERE id=$1`,
          [e.id, next, JSON.stringify([...hist, entry]), runAt.toISOString()]);
      }
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); }
  return out;
}

// ── Automation actions that touch leads / sequences / subscription ───────
async function applyAutomationAction(client, a, context, resolveVariables) {
  const phone = digits(context.contact_number); const wa = context.trigger_data && context.trigger_data.wa_number;
  const val = resolveVariables(String(a.value || ''), context).trim();
  if (!phone) return { status: 'error', error: 'no customer phone in this run' };
  if (a.kind === 'Unsubscribe Contact' || a.kind === 'Subscribe Contact') {
    const out = a.kind === 'Unsubscribe Contact';
    await client.query(`INSERT INTO coexistence.contacts (wa_number, contact_number, opted_out, opted_out_at) VALUES ($1,$2,$3, CASE WHEN $3 THEN NOW() END)
       ON CONFLICT (wa_number, contact_number) DO UPDATE SET opted_out = $3, opted_out_at = CASE WHEN $3 THEN NOW() END`, [wa, phone, out]);
    if (out) await stopForPhone(client, phone, 'unsubscribed by automation');
    return { status: 'applied', note: out ? 'Customer unsubscribed; follow-ups stopped' : 'Customer subscribed again' };
  }
  const { rows: leads } = await client.query(`SELECT * FROM coexistence.leads WHERE phone = $1 ORDER BY id DESC LIMIT 1`, [phone]);
  let lead = leads[0];
  if (a.kind === 'Create Lead') {
    // Answers the flow collected say more than the customer's last message.
    const answers = ((context.vars && context.vars.__answers) || []).filter(x => x.value).map(x => `${x.label}: ${x.value}`).join('\n').slice(0, 2000);
    const typed = context.contact && context.contact.name; const profile = context.contact && context.contact.profile_name;
    if (lead) {
      if (!answers) return { status: 'skipped', note: `Lead already exists (#${lead.id})`, leadId: Number(lead.id) };
      // A lead is made automatically on first contact: add what the customer told us, without replacing the team's own entries.
      await client.query(
        `UPDATE coexistence.leads SET requirement = COALESCE(NULLIF(requirement, ''), $2),
                name = CASE WHEN $3::text IS NOT NULL AND (COALESCE(name, '') = '' OR name = $4) THEN $3 ELSE name END, updated_at = NOW() WHERE id = $1`,
        [lead.id, answers, typed || null, profile || null]);
      return { status: 'applied', leadId: Number(lead.id), note: `Answers added to lead #${lead.id}` };
    }
    const name = typed || profile;
    const { rows } = await client.query(`INSERT INTO coexistence.leads (name, phone, enquiry_at, source, requirement) VALUES ($1,$2,NOW(),$3,$4) RETURNING *`,
      [name || null, phone, val || 'WhatsApp', answers || context.message_body || null]);
    await onLeadCreated(client, rows[0]);
    return { status: 'applied', leadId: Number(rows[0].id), note: 'Lead created' };
  }
  if (a.kind === 'Update Lead Status') {
    const st = val.toLowerCase();
    if (!['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].includes(st)) return { status: 'error', error: `unknown status "${val}"` };
    if (!lead) return { status: 'skipped', note: 'No lead for this customer' };
    await client.query(`UPDATE coexistence.leads SET status = $2, updated_at = NOW() WHERE id = $1`, [lead.id, st]);
    await onLeadStatus(client, lead.id, st);
    return { status: 'applied', leadId: Number(lead.id), note: `Lead status → ${st}` };
  }
  if (a.kind === 'Update Lead Score') {
    if (!lead) return { status: 'skipped', note: 'No lead for this customer' };
    const n = Number(val);
    if (!Number.isFinite(n)) return { status: 'error', error: 'score must be a number' };
    // The builder sends a change ("+10" / "-5"), so add it to the current score.
    const { rows: sc } = await client.query(
      `UPDATE coexistence.leads SET custom = custom || jsonb_build_object('score', COALESCE(NULLIF(custom->>'score','')::numeric, 0) + $2::numeric), updated_at = NOW()
        WHERE id = $1 RETURNING custom->>'score' AS score`, [lead.id, n]);
    return { status: 'applied', note: `Lead score ${n >= 0 ? '+' : ''}${n} → ${sc[0] && sc[0].score}` };
  }
  // Sequences: value = sequence name or id
  const { rows: seqs } = await client.query(`SELECT * FROM coexistence.follow_up_sequences WHERE id::text = $1 OR lower(name) = lower($1) LIMIT 1`, [val]);
  const seq = seqs[0];
  if (a.kind === 'Start Sequence') {
    if (!seq) return { status: 'error', error: `sequence "${val}" not found` };
    const name = (context.contact && (context.contact.name || context.contact.profile_name)) || (lead && lead.name);
    const r = await enroll(client, { sequence: seq, leadId: lead ? lead.id : null, phone, name });
    return r.ok ? { status: 'applied', note: `Enrolled in "${seq.name}"`, enrollmentId: r.enrollmentId } : { status: 'skipped', note: r.reason };
  }
  if (a.kind === 'End Sequence' || a.kind === 'Pause Sequence') {
    const n = await stopForPhone(client, phone, 'stopped by automation', { sequenceId: seq ? seq.id : null });
    return { status: n ? 'applied' : 'skipped', note: n ? `Stopped ${n} follow-up(s)` : 'No active follow-ups' };
  }
  return { status: 'logged', note: 'Unknown action' };
}

module.exports = { enroll, stopForPhone, onInbound, onLeadCreated, onLeadStatus, runDue, applyAutomationAction, nextWorkingTime, OPT_OUT };
