// WhatsApp login codes (OTP) for the business's own websites, apps and backends.
//   adminRouter (inside a business):  /otp-panel/…  overview, codes, apps, template, test code; /otp-usage, /otp-connection/limit
//   apiRouter (/api/otp/v1, Authorization: Bearer <key of one app>):
//     POST /send    { "phone": "919876543210", "code": "482913" } -> { ok, id }   their backend made the code and checks it; we only deliver it
//     POST /send    { "phone": "919876543210" }               -> { ok, id, expiresInSeconds }   Rarevo makes the code
//     POST /verify  { "phone": "919876543210", "code": "…" }  -> { ok, verified }   only for a code Rarevo made
//     GET  /codes/:id                                         -> did it reach WhatsApp?
//     GET  /usage                                             -> this month's numbers
// Call it from a server only: the key must never be in a web page or app.
const { Router } = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { hashApiKey, encrypt } = require('../util/crypto');
const { runInBusiness, runAsPlatform, getBusinessId } = require('../tenant');
const { safeTz } = require('../util/timezone');
const { requireAction, auditLog } = require('../middleware/access');
const { isAdmin } = require('../permissions');

const adminRouter = Router();
const apiRouter = Router();
const TTL_MIN = 5; const MAX_ATTEMPTS = 5; const WAIT_SEC = 60; const PER_HOUR = 5;
const digits = (s) => String(s || '').replace(/\D/g, '');
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    console.error('[otp]', e.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
};
const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const READY = `t.category = 'AUTHENTICATION' AND t.status = 'APPROVED' AND t.whatsapp_account_id IS NOT NULL`;

/* ---------- counting ---------- */
/** Start of the month `back` months ago, in the business's own time zone. */
const MONTH = (tz, back = 0) => `(date_trunc('month', NOW() AT TIME ZONE ${tz}) - INTERVAL '${back} months') AT TIME ZONE ${tz}`;
async function businessTz() {
  const id = getBusinessId();
  const { rows } = await runAsPlatform(() => pool.query('SELECT timezone FROM coexistence.businesses WHERE id = $1', [id]));
  return safeTz(rows[0]?.timezone);
}
/** A code counts once WhatsApp accepted it; codes that failed to send are shown separately and are never counted. */
const FAILED = `EXISTS (SELECT 1 FROM coexistence.chat_history h WHERE h.status = 'failed' AND (h.message_id = o.local_message_id OR h.local_message_id = o.local_message_id))`;
async function usedThisMonth(db, tz) {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS n FROM coexistence.otp_codes o WHERE o.created_at >= ${MONTH('$1')} AND NOT ${FAILED}`, [tz]);
  return rows[0].n;
}
async function usage() {
  const tz = await businessTz();
  const [{ rows: months }, { rows: c }] = await Promise.all([
    pool.query(
      `SELECT to_char(date_trunc('month', o.created_at AT TIME ZONE $1), 'YYYY-MM') AS month,
              COUNT(*) FILTER (WHERE NOT f.failed)::int AS sent, COUNT(o.verified_at)::int AS verified,
              COUNT(*) FILTER (WHERE f.failed)::int AS failed, COUNT(DISTINCT o.phone)::int AS people
         FROM coexistence.otp_codes o CROSS JOIN LATERAL (SELECT ${FAILED} AS failed) f
        WHERE o.created_at >= ${MONTH('$1', 5)} GROUP BY 1 ORDER BY 1 DESC`, [tz]),
    pool.query('SELECT free_per_month AS free, at_limit AS "atLimit" FROM coexistence.otp_connections'),
  ]);
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
  const now = months.find(m => m.month === key) || { month: key, sent: 0, verified: 0, failed: 0, people: 0 };
  const free = c[0] ? c[0].free : null;
  return { ...now, free, freeLeft: free == null ? null : Math.max(0, free - now.sent), extra: free == null ? 0 : Math.max(0, now.sent - free),
    atLimit: c[0]?.atLimit || 'continue', months };
}

/* ---------- settings ---------- */
// In a business that only sends codes, its whole team may look; elsewhere only people who manage integrations.
const view = (req, res, next) => requireAction(req.business?.category === 'otp' ? ['integrations.manage', 'dashboard.view'] : 'integrations.manage')(req, res, next);
const manage = requireAction('integrations.manage');
adminRouter.get('/otp-usage', view, wrap(async (req, res) => res.json(await usage())));
adminRouter.put('/otp-connection/limit', requireAction('limits.edit'), wrap(async (req, res) => {
  const { freePerMonth, atLimit } = req.body || {};
  const n = freePerMonth === null || freePerMonth === '' ? null : Number(freePerMonth);
  if (n !== null && (!Number.isInteger(n) || n < 0 || n > 10000000)) return res.status(400).json({ error: 'Type a whole number, or leave it empty for no limit' });
  if (!['continue', 'stop'].includes(atLimit)) return res.status(400).json({ error: 'Choose what happens when the free codes are used up' });
  await pool.query(`INSERT INTO coexistence.otp_connections (free_per_month, at_limit) VALUES ($1,$2) ON CONFLICT (business_id) DO UPDATE SET free_per_month = EXCLUDED.free_per_month, at_limit = EXCLUDED.at_limit`, [n, atLimit]);
  return res.json(await usage());
}));
/* ---------- the panel ---------- */
const newKey = () => `rvo_live_${crypto.randomBytes(24).toString('base64url')}`;
const KINDS = ['website', 'app', 'backend'];
/** What WhatsApp said about the message of a code. */
const MESSAGE = `LEFT JOIN LATERAL (SELECT h.status, h.error_message FROM coexistence.chat_history h WHERE o.local_message_id IS NOT NULL AND (h.message_id = o.local_message_id OR h.local_message_id = o.local_message_id) LIMIT 1) h ON TRUE`;
const STATE = `CASE WHEN h.status IN ('failed','delivered','read') THEN h.status WHEN o.verified_at IS NOT NULL THEN 'delivered' WHEN h.status = 'sent' THEN 'sent' WHEN o.created_at < NOW() - INTERVAL '10 minutes' THEN 'unknown' ELSE 'sending' END`;
const RESULT = `CASE WHEN o.own_code THEN 'own' WHEN o.verified_at IS NOT NULL THEN 'used' WHEN o.expires_at < NOW() OR o.used_at IS NOT NULL THEN 'not_used' ELSE 'waiting' END`;
const codeJson = (r) => ({ id: Number(r.id), phone: r.phone, app: r.is_test ? 'Test from Rarevo' : r.app || 'Deleted app', at: r.created_at, state: r.state, result: r.result, usedAt: r.verified_at,
  reason: r.state === 'failed' ? r.error_message || 'WhatsApp did not say why' : null, fix: r.state === 'failed' ? require('../services/healthIssues').suggestion('message', r.error_message || '', '') : null });

const template = async () => (await pool.query(`SELECT t.id, t.status, t.name, (${READY}) AS ready FROM coexistence.message_templates t WHERE t.category = 'AUTHENTICATION'
   ORDER BY (${READY}) DESC, (t.id = (SELECT template_id FROM coexistence.otp_connections)) DESC NULLS LAST, t.id DESC LIMIT 1`)).rows[0] || null;

/** The steps before codes can be sent, in order. The first one not done is what to do now. */
async function setupSteps() {
  const [{ rows: [w] }, t, { rows: [a] }, lim] = await Promise.all([
    pool.query('SELECT display_phone_number AS phone, meta_status FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id LIMIT 1'), template(),
    pool.query('SELECT COUNT(*)::int AS n, MAX(last_used_at) AS used FROM coexistence.otp_apps WHERE deleted_at IS NULL AND is_active'),
    require('../services/messageSender').dailyLimitStatus().catch(() => ({ reached: false })),
  ]);
  const meta = w?.meta_status || {}; const why = (meta.reasons || []).find(x => x.blocks) || (meta.reasons || [])[0]; const blocked = ['partial', 'blocked'].includes(meta.level);
  const steps = [
    { key: 'number', label: 'WhatsApp number', done: !!w, text: w ? `+${digits(w.phone)}` : 'No number is connected. Your Rarevo admin connects it.' },
    { key: 'meta', label: 'Allowed by Meta', done: !!w && !blocked, text: !w ? 'Checked after a number is connected.' : blocked ? `${why?.title || 'Meta is blocking login codes'}. ${why?.fix || ''}`.trim() : 'Meta allows this number to send codes.', link: blocked ? why?.link || null : null },
    { key: 'template', label: 'Code message', done: !!t?.ready, text: t?.ready ? 'Approved by Meta.' : !t ? 'Meta must approve the message once.' : t.status === 'SUBMITTED' ? 'Waiting for Meta. Rarevo checks every 10 minutes.' : t.status === 'REJECTED' ? 'Meta rejected it. Ask your Rarevo admin.' : 'Not sent to Meta yet.', canSubmit: !!w && (!t || t.status === 'DRAFT') },
    { key: 'app', label: 'Your website or app', done: a.n > 0, text: a.n ? (a.used ? `${a.n} connected.` : `${a.n} added. No code sent yet.`) : 'Add your website, app or backend and get its key.' },
  ];
  if (lim.reached) steps.push({ key: 'limit', label: 'Message limit', done: false, text: 'The message limit of this business is used up. Your Rarevo admin can raise it.' });
  return { ready: steps.every(x => x.done), steps };
}
const APP = `a.id::int, a.name, a.kind, a.key_last4 AS last4, a.is_active AS "isActive", a.last_used_at AS "lastUsedAt", a.created_at AS "createdAt"`;

adminRouter.get('/otp-panel/overview', view, wrap(async (req, res) => {
  const tz = await businessTz(); const day = (n) => `(date_trunc('day', NOW() AT TIME ZONE $1) - INTERVAL '${n} days') AT TIME ZONE $1`;
  const counts = (since) => `COUNT(*) FILTER (WHERE x.at >= ${since})::int`;
  const [setup, { rows: [n] }, { rows: days }, { rows: apps }, month] = await Promise.all([
    setupSteps(),
    pool.query(`SELECT ${counts(day(0))} AS today, ${counts(day(6))} AS week,
        COUNT(*) FILTER (WHERE x.at >= ${day(6)} AND x.state IN ('delivered','read'))::int AS reached, COUNT(*) FILTER (WHERE x.at >= ${day(6)} AND x.state = 'failed')::int AS failed,
        COUNT(*) FILTER (WHERE x.at >= ${day(6)} AND x.used)::int AS used, COUNT(*) FILTER (WHERE x.at >= ${day(6)} AND NOT x.own)::int AS checked
      FROM (SELECT o.created_at AS at, ${STATE} AS state, o.verified_at IS NOT NULL AS used, o.own_code AS own FROM coexistence.otp_codes o ${MESSAGE} WHERE o.created_at >= ${day(6)}) x`, [tz]),
    pool.query(`SELECT to_char(d, 'YYYY-MM-DD') AS day, COUNT(o.id)::int AS sent FROM generate_series(date_trunc('day', NOW() AT TIME ZONE $1) - INTERVAL '13 days', date_trunc('day', NOW() AT TIME ZONE $1), '1 day') d
        LEFT JOIN coexistence.otp_codes o ON (o.created_at AT TIME ZONE $1) >= d AND (o.created_at AT TIME ZONE $1) < d + INTERVAL '1 day' AND o.created_at > NOW() - INTERVAL '16 days' GROUP BY d ORDER BY d`, [tz]),
    pool.query(`SELECT ${APP}, (SELECT COUNT(*)::int FROM coexistence.otp_codes o WHERE o.app_id = a.id AND o.created_at > NOW() - INTERVAL '30 days') AS "sent30" FROM coexistence.otp_apps a WHERE a.deleted_at IS NULL ORDER BY a.id`),
    usage(),
  ]);
  res.json({ ...setup, numbers: n, days, apps, month: { sent: month.sent, free: month.free, freeLeft: month.freeLeft, atLimit: month.atLimit } });
}));

adminRouter.get('/otp-panel/codes', view, wrap(async (req, res) => {
  const p = []; const w = ['TRUE']; const add = (sql, v) => { p.push(v); w.push(sql.replace('?', `$${p.length}`)); };
  const { app, state, q } = req.query; const page = Math.max(1, parseInt(req.query.page, 10) || 1); const SIZE = 50;
  if (app === 'test') w.push('o.is_test'); else if (/^\d+$/.test(String(app || ''))) add('o.app_id = ?', app);
  if (digits(q)) add('o.phone LIKE ?', `%${digits(q).slice(0, 15)}%`);
  if (['sending', 'sent', 'delivered', 'read', 'failed', 'unknown'].includes(state)) add(`${STATE} = ?`, state); else if (state === 'reached') w.push(`${STATE} IN ('delivered','read')`);
  const from = `FROM coexistence.otp_codes o LEFT JOIN coexistence.otp_apps a ON a.id = o.app_id ${MESSAGE} WHERE ${w.join(' AND ')}`;
  const [{ rows }, { rows: [c] }] = await Promise.all([
    pool.query(`SELECT o.id, o.phone, o.created_at, o.verified_at, o.is_test, a.name AS app, h.error_message, ${STATE} AS state, ${RESULT} AS result ${from} ORDER BY o.id DESC LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, p),
    pool.query(`SELECT COUNT(*)::int AS n ${from}`, p)]);
  res.json({ codes: rows.map(codeJson), total: c.n, pageSize: SIZE });
}));

// A key is shown only in the answer that creates it.
adminRouter.post('/otp-panel/apps', manage, wrap(async (req, res) => {
  const name = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (!name) throw bad('Type a name, for example My website');
  const kind = KINDS.includes(req.body?.kind) ? req.body.kind : 'website';
  const { rows: [n] } = await pool.query('SELECT COUNT(*)::int AS n, BOOL_OR(lower(name) = lower($1)) AS taken FROM coexistence.otp_apps WHERE deleted_at IS NULL', [name]);
  if (n.taken) throw bad('You already have an app with this name'); if (n.n >= 20) throw bad('At most 20 apps');
  await pool.query('INSERT INTO coexistence.otp_connections DEFAULT VALUES ON CONFLICT (business_id) DO NOTHING');
  const key = newKey(); const { rows } = await pool.query(`INSERT INTO coexistence.otp_apps AS a (name, kind, key_hash, key_last4) VALUES ($1,$2,$3,$4) RETURNING ${APP}`, [name, kind, hashApiKey(key), key.slice(-4)]);
  auditLog({ actor: req.user, action: 'otp.app_added', targetType: 'otp_app', targetId: rows[0].id, payload: { name } });
  res.status(201).json({ app: rows[0], apiKey: key });
}));
adminRouter.patch('/otp-panel/apps/:id', manage, wrap(async (req, res) => {
  const { rows } = await pool.query(`UPDATE coexistence.otp_apps a SET is_active = $2 WHERE a.id = $1 AND a.deleted_at IS NULL RETURNING ${APP}`, [parseInt(req.params.id, 10) || 0, req.body?.isActive === true]);
  if (!rows[0]) throw bad('This app was not found', 404); res.json({ app: rows[0] });
}));
adminRouter.post('/otp-panel/apps/:id/key', manage, wrap(async (req, res) => {
  const key = newKey(); const { rows } = await pool.query(`UPDATE coexistence.otp_apps a SET key_hash = $2, key_last4 = $3, last_used_at = NULL WHERE a.id = $1 AND a.deleted_at IS NULL RETURNING ${APP}`, [parseInt(req.params.id, 10) || 0, hashApiKey(key), key.slice(-4)]);
  if (!rows[0]) throw bad('This app was not found', 404);
  auditLog({ actor: req.user, action: 'otp.new_key', targetType: 'otp_app', targetId: rows[0].id }); res.json({ app: rows[0], apiKey: key });
}));
adminRouter.delete('/otp-panel/apps/:id', manage, wrap(async (req, res) => {
  const { rowCount } = await pool.query(`UPDATE coexistence.otp_apps SET deleted_at = NOW(), is_active = FALSE WHERE id = $1 AND deleted_at IS NULL`, [parseInt(req.params.id, 10) || 0]);
  if (!rowCount) throw bad('This app was not found', 404); auditLog({ actor: req.user, action: 'otp.app_deleted', targetType: 'otp_app', targetId: req.params.id }); res.json({ ok: true });
}));

// One press: add the ready-made code message and send it to Meta for approval.
adminRouter.post('/otp-panel/template', manage, wrap(async (req, res) => {
  let t = await template();
  if (t && t.status !== 'DRAFT') throw bad(t.ready ? 'The code message is already approved' : 'The code message is already with Meta', 409);
  if (!t) {
    const { rows: [acc] } = await pool.query('SELECT id FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id LIMIT 1'); if (!acc) throw bad('Connect a WhatsApp number first', 409);
    await require('./library').addTemplate(require('../library/templates').TEMPLATES.find(x => x.key === 'login_code'), acc.id); t = await template();
  }
  const [code, body] = await require('./templates').submitById(t.id);
  if (code >= 400) throw bad(body.error, code < 500 ? code : 502); res.json({ ok: true, ...(await setupSteps()) });
}));
adminRouter.post('/otp-panel/test', manage, wrap(async (req, res) => { const { id } = await sendCode(digits(req.body?.phone), { test: true }); res.json({ ok: true, id }); }));

/* ---------- API ---------- */
async function auth(req, res, next) {
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'Send the header Authorization: Bearer <API key>' });
    const hash = hashApiKey(m[1]);
    const { rows } = await runAsPlatform(() => pool.query(
      `SELECT a.id AS app_id, a.business_id, a.is_active FROM coexistence.otp_apps a JOIN coexistence.businesses b ON b.id = a.business_id
        WHERE a.key_hash = $1 AND a.deleted_at IS NULL AND b.deleted_at IS NULL AND b.status = 'active'`, [hash]));
    if (!rows[0]) return res.status(401).json({ error: 'Invalid API key' });
    if (!rows[0].is_active) return res.status(403).json({ error: 'This app is switched off in Rarevo' });
    runAsPlatform(() => pool.query('UPDATE coexistence.otp_apps SET last_used_at = NOW() WHERE id = $1', [rows[0].app_id])).catch(() => {});
    req.otp = rows[0];
    return runInBusiness(rows[0].business_id, next);
  } catch (e) { console.error('[otp] auth:', e.message); return res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
}
apiRouter.use(auth);

// The hash includes the business and phone, and a server secret, so a database copy alone cannot reveal a code.
const hashCode = (bid, phone, code) => crypto.createHmac('sha256', `otp:${process.env.JWT_SECRET || ''}`).update(`${bid}:${phone}:${code}`).digest('hex');

apiRouter.get('/usage', wrap(async (req, res) => {
  const { month, sent, verified, failed, free, freeLeft, extra } = await usage();
  res.json({ month, sent, verified, failed, free, freeLeft, extra });
}));

/** The code their backend made. Text, so a zero at the start is not lost. */
function ownCode(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw bad('Send code as text, in quotes, for example "048213". As a number it can lose a zero at the start.');
  if (!/^[A-Za-z0-9]{4,10}$/.test(v)) throw bad('code must have 4 to 10 letters or digits');
  return v;
}
/** Send a code: the one their backend made (own), or a new one. What is kept: the number, the app and the status, never the code. */
async function sendCode(phone, { appId = null, test = false, own = null } = {}) {
  if (!/^[1-9]\d{9,14}$/.test(phone)) throw bad('phone must include the country code, for example 919876543210');
  const bid = getBusinessId();
  const { rows: t } = await pool.query(`SELECT t.* FROM coexistence.message_templates t WHERE ${READY} ORDER BY (t.id = (SELECT template_id FROM coexistence.otp_connections)) DESC NULLS LAST, t.id DESC LIMIT 1`);
  if (!t[0]) throw bad('The login code template is not approved', 409);
  const S = require('../services/messageSender');
  const { account, error } = await S.resolveAccount({ accountId: t[0].whatsapp_account_id });
  if (error) throw bad(error, 409);

  const code = own || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const tz = await businessTz();
  let codeId;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: lim } = await client.query('SELECT free_per_month AS free, at_limit FROM coexistence.otp_connections');
    if (lim[0] && lim[0].free != null && lim[0].at_limit === 'stop') {
      // One at a time per business while a hard limit is on, so the last free code cannot be used twice.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`otp-limit:${bid}`]);
      if (await usedThisMonth(client, tz) >= lim[0].free) {
        throw bad('The login codes for this month are used up.', 402, 'MONTHLY_LIMIT');
      }
    }
    // One request at a time per phone, so parallel calls cannot get around the limits.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`otp:${bid}:${phone}`]);
    const { rows: r } = await client.query(
      `SELECT COUNT(*)::int AS n, COALESCE(EXTRACT(EPOCH FROM NOW() - MAX(created_at)), 1e9)::int AS ago
         FROM coexistence.otp_codes WHERE phone = $1 AND created_at > NOW() - INTERVAL '1 hour'`, [phone]);
    if (r[0].ago < WAIT_SEC || r[0].n >= PER_HOUR) {
      throw bad(r[0].n >= PER_HOUR ? 'Too many codes for this phone. Try again in an hour.' : 'Wait a minute before asking for another code.', 429);
    }
    await client.query('UPDATE coexistence.otp_codes SET used_at = NOW() WHERE phone = $1 AND used_at IS NULL', [phone]); // older codes stop working
    ({ rows: [{ id: codeId }] } = await client.query(`INSERT INTO coexistence.otp_codes (phone, code_hash, expires_at, app_id, is_test, own_code) VALUES ($1,$2,NOW() + INTERVAL '${TTL_MIN} minutes',$3,$4,$5) RETURNING id`, [phone, own ? '' : hashCode(bid, phone, code), appId, test, !!own]));
    // Kept only for counting: the code itself is wiped after a day, the row after 13 months.
    await client.query(`UPDATE coexistence.otp_codes SET code_hash = '', used_at = COALESCE(used_at, NOW()) WHERE code_hash <> '' AND created_at < NOW() - INTERVAL '1 day'`);
    await client.query(`DELETE FROM coexistence.otp_codes WHERE created_at < NOW() - INTERVAL '13 months'`);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }

  // The team sees that a code was sent, never the code itself.
  const localId = await S.insertPendingRow({ account, toNumber: phone, messageType: 'template', messageBody: 'Login code sent', templateMeta: { otp: true } });
  await pool.query('UPDATE coexistence.otp_codes SET local_message_id = $2 WHERE id = $1', [codeId, localId]);
  await require('../queue/sendQueue').enqueueSend({
    kind: 'template', accountId: account.id, to: phone, localMessageId: localId,
    payload: { name: t[0].name, languageCode: t[0].language || 'en', sealedCode: encrypt(code) },
  });
  return { id: Number(codeId) };
}
apiRouter.post('/send', wrap(async (req, res) => { 
  const own = ownCode(req.body?.code); const { id } = await sendCode(digits(req.body?.phone), { appId: req.otp.app_id, own });
  res.json({ ok: true, id, ...(own ? {} : { expiresInSeconds: TTL_MIN * 60 }) });
}));
// state: sending, sent, delivered, read, failed, or unknown (no report from WhatsApp after 10 minutes)
apiRouter.get('/codes/:id', wrap(async (req, res) => {
  const { rows: [r] } = await pool.query(`SELECT o.id, h.error_message, ${STATE} AS state, ${RESULT} AS result FROM coexistence.otp_codes o ${MESSAGE} WHERE o.id = $1 AND o.app_id = $2`, [parseInt(req.params.id, 10) || 0, req.otp.app_id]);
  if (!r) throw bad('Code not found', 404); res.json({ id: Number(r.id), state: r.state, used: r.result === 'used', reason: r.state === 'failed' ? r.error_message || null : undefined, ...(r.result === 'own' ? { used: undefined } : {}) });
}));

apiRouter.post('/verify', wrap(async (req, res) => {
  const phone = digits(req.body?.phone); const code = digits(req.body?.code);
  if (!phone || code.length !== 6) return res.status(400).json({ error: 'phone and the 6-digit code are required' });
  const { rows: [last] } = await pool.query('SELECT own_code FROM coexistence.otp_codes WHERE phone = $1 ORDER BY created_at DESC, id DESC LIMIT 1', [phone]);
  if (last?.own_code) throw bad('Your backend made this code, so check it there. Rarevo does not keep it.', 409);
  // Counting the try and reading the hash is one step, so parallel guesses all count.
  const { rows } = await pool.query(
    `UPDATE coexistence.otp_codes SET attempts = attempts + 1
      WHERE id = (SELECT id FROM coexistence.otp_codes WHERE phone = $1 ORDER BY created_at DESC, id DESC LIMIT 1)
        AND NOT own_code AND used_at IS NULL AND expires_at > NOW() AND attempts < ${MAX_ATTEMPTS}
      RETURNING id, code_hash`, [phone]);
  let ok = false;
  if (rows[0] && crypto.timingSafeEqual(Buffer.from(rows[0].code_hash), Buffer.from(hashCode(getBusinessId(), phone, code)))) {
    ok = (await pool.query('UPDATE coexistence.otp_codes SET used_at = NOW(), verified_at = NOW() WHERE id = $1 AND used_at IS NULL', [rows[0].id])).rowCount === 1;
  }
  return res.status(ok ? 200 : 400).json(ok ? { ok: true, verified: true } : { ok: false, verified: false, error: 'Wrong or expired code' });
}));

module.exports = { adminRouter, apiRouter };
