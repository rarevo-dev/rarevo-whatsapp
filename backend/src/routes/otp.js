// WhatsApp login codes (OTP) for the business's own website or app.
//   adminRouter (inside a business):  GET/POST/DELETE /otp-connection, PUT /otp-connection/limit, GET /otp-usage
//   apiRouter (/api/otp/v1, Authorization: Bearer <key>):
//     POST /send   { "phone": "919876543210" }               -> { ok, expiresInSeconds }
//     GET  /usage                                             -> this month's numbers
//     POST /verify { "phone": "919876543210", "code": "…" }  -> { ok, verified }
// Call it from a server only: the key must never be in a web page or app.
const { Router } = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { hashApiKey, encrypt } = require('../util/crypto');
const { runInBusiness, runAsPlatform, getBusinessId } = require('../tenant');
const { safeTz } = require('../util/timezone');
const { requireAction } = require('../middleware/access');

const adminRouter = Router();
const apiRouter = Router();
const TTL_MIN = 5; const MAX_ATTEMPTS = 5; const WAIT_SEC = 60; const PER_HOUR = 5;
const digits = (s) => String(s || '').replace(/\D/g, '');
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error('[otp]', e.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
};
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
adminRouter.get('/otp-usage', requireAction('integrations.manage'), wrap(async (req, res) => res.json(await usage())));
adminRouter.put('/otp-connection/limit', requireAction('limits.edit'), wrap(async (req, res) => {
  const { freePerMonth, atLimit } = req.body || {};
  const n = freePerMonth === null || freePerMonth === '' ? null : Number(freePerMonth);
  if (n !== null && (!Number.isInteger(n) || n < 0 || n > 10000000)) return res.status(400).json({ error: 'Type a whole number, or leave it empty for no limit' });
  if (!['continue', 'stop'].includes(atLimit)) return res.status(400).json({ error: 'Choose what happens when the free codes are used up' });
  const { rowCount } = await pool.query('UPDATE coexistence.otp_connections SET free_per_month = $1, at_limit = $2', [n, atLimit]);
  if (!rowCount) return res.status(409).json({ error: 'Turn on login codes first' });
  return res.json(await usage());
}));
adminRouter.get('/otp-connection', requireAction('integrations.manage'), wrap(async (req, res) => {
  const [c, t] = await Promise.all([
    pool.query('SELECT template_id::int AS "templateId", key_last4 AS last4, created_at AS "createdAt", last_used_at AS "lastUsedAt" FROM coexistence.otp_connections'),
    pool.query(`SELECT t.id::int, t.name, t.language, t.status FROM coexistence.message_templates t WHERE t.category = 'AUTHENTICATION' ORDER BY t.name`),
  ]);
  res.json({ connection: c.rows[0] || null, templates: t.rows });
}));
// Creates the key, or replaces it. The key is shown only in this answer.
adminRouter.post('/otp-connection', requireAction('integrations.manage'), wrap(async (req, res) => {
  const { rows: t } = await pool.query(`SELECT t.id FROM coexistence.message_templates t WHERE t.id = $1 AND ${READY}`, [parseInt(req.body?.templateId, 10) || 0]);
  if (!t[0]) return res.status(400).json({ error: 'Choose a login code template that Meta has approved' });
  const key = `rvo_live_${crypto.randomBytes(24).toString('base64url')}`;
  await pool.query(
    `INSERT INTO coexistence.otp_connections (template_id, key_hash, key_last4) VALUES ($1,$2,$3)
     ON CONFLICT (business_id) DO UPDATE SET template_id = EXCLUDED.template_id, key_hash = EXCLUDED.key_hash, key_last4 = EXCLUDED.key_last4, created_at = NOW(), last_used_at = NULL`,
    [t[0].id, hashApiKey(key), key.slice(-4)]);
  return res.status(201).json({ apiKey: key });
}));
adminRouter.delete('/otp-connection', requireAction('integrations.manage'), wrap(async (req, res) => {
  await pool.query('DELETE FROM coexistence.otp_connections');
  res.json({ ok: true });
}));

/* ---------- API ---------- */
async function auth(req, res, next) {
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'Send the header Authorization: Bearer <API key>' });
    const hash = hashApiKey(m[1]);
    const { rows } = await runAsPlatform(() => pool.query(
      `SELECT c.business_id, c.template_id FROM coexistence.otp_connections c JOIN coexistence.businesses b ON b.id = c.business_id
        WHERE c.key_hash = $1 AND b.deleted_at IS NULL AND b.status = 'active'`, [hash]));
    if (!rows[0]) return res.status(401).json({ error: 'Invalid API key' });
    pool.query('UPDATE coexistence.otp_connections SET last_used_at = NOW() WHERE key_hash = $1', [hash]).catch(() => {});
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

apiRouter.post('/send', wrap(async (req, res) => {
  const phone = digits(req.body?.phone);
  if (!/^[1-9]\d{9,14}$/.test(phone)) return res.status(400).json({ error: 'phone must include the country code, for example 919876543210' });
  const { rows: t } = await pool.query(`SELECT t.* FROM coexistence.message_templates t WHERE t.id = $1 AND ${READY}`, [req.otp.template_id]);
  if (!t[0]) return res.status(409).json({ error: 'The login code template is not approved' });
  const S = require('../services/messageSender');
  const { account, error } = await S.resolveAccount({ accountId: t[0].whatsapp_account_id });
  if (error) return res.status(409).json({ error });

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const tz = await businessTz();
  let codeId;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: lim } = await client.query('SELECT free_per_month AS free, at_limit FROM coexistence.otp_connections');
    if (lim[0] && lim[0].free != null && lim[0].at_limit === 'stop') {
      // One at a time per business while a hard limit is on, so the last free code cannot be used twice.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`otp-limit:${req.otp.business_id}`]);
      if (await usedThisMonth(client, tz) >= lim[0].free) {
        await client.query('ROLLBACK');
        return res.status(402).json({ error: 'The login codes for this month are used up.', code: 'MONTHLY_LIMIT' });
      }
    }
    // One request at a time per phone, so parallel calls cannot get around the limits.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`otp:${req.otp.business_id}:${phone}`]);
    const { rows: r } = await client.query(
      `SELECT COUNT(*)::int AS n, COALESCE(EXTRACT(EPOCH FROM NOW() - MAX(created_at)), 1e9)::int AS ago
         FROM coexistence.otp_codes WHERE phone = $1 AND created_at > NOW() - INTERVAL '1 hour'`, [phone]);
    if (r[0].ago < WAIT_SEC || r[0].n >= PER_HOUR) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: r[0].n >= PER_HOUR ? 'Too many codes for this phone. Try again in an hour.' : 'Wait a minute before asking for another code.' });
    }
    await client.query('UPDATE coexistence.otp_codes SET used_at = NOW() WHERE phone = $1 AND used_at IS NULL', [phone]); // older codes stop working
    ({ rows: [{ id: codeId }] } = await client.query(`INSERT INTO coexistence.otp_codes (phone, code_hash, expires_at) VALUES ($1,$2,NOW() + INTERVAL '${TTL_MIN} minutes') RETURNING id`, [phone, hashCode(req.otp.business_id, phone, code)]));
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
  return res.json({ ok: true, expiresInSeconds: TTL_MIN * 60 });
}));

apiRouter.post('/verify', wrap(async (req, res) => {
  const phone = digits(req.body?.phone); const code = digits(req.body?.code);
  if (!phone || code.length !== 6) return res.status(400).json({ error: 'phone and the 6-digit code are required' });
  // Counting the try and reading the hash is one step, so parallel guesses all count.
  const { rows } = await pool.query(
    `UPDATE coexistence.otp_codes SET attempts = attempts + 1
      WHERE id = (SELECT id FROM coexistence.otp_codes WHERE phone = $1 ORDER BY created_at DESC, id DESC LIMIT 1)
        AND used_at IS NULL AND expires_at > NOW() AND attempts < ${MAX_ATTEMPTS}
      RETURNING id, code_hash`, [phone]);
  let ok = false;
  if (rows[0] && crypto.timingSafeEqual(Buffer.from(rows[0].code_hash), Buffer.from(hashCode(req.otp.business_id, phone, code)))) {
    ok = (await pool.query('UPDATE coexistence.otp_codes SET used_at = NOW(), verified_at = NOW() WHERE id = $1 AND used_at IS NULL', [rows[0].id])).rowCount === 1;
  }
  return res.status(ok ? 200 : 400).json(ok ? { ok: true, verified: true } : { ok: false, verified: false, error: 'Wrong or expired code' });
}));

module.exports = { adminRouter, apiRouter };
