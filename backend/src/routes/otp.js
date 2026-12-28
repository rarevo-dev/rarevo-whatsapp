// WhatsApp login codes (OTP) for the business's own website or app.
//   adminRouter (inside a business):  GET/POST/DELETE /otp-connection
//   apiRouter (/api/otp/v1, Authorization: Bearer <key>):
//     POST /send   { "phone": "919876543210" }               -> { ok, expiresInSeconds }
//     POST /verify { "phone": "919876543210", "code": "…" }  -> { ok, verified }
// Call it from a server only: the key must never be in a web page or app.
const { Router } = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { hashApiKey, encrypt } = require('../util/crypto');
const { runInBusiness, runAsPlatform } = require('../tenant');
const { requireAction } = require('../middleware/access');

const adminRouter = Router();
const apiRouter = Router();
const TTL_MIN = 5; const MAX_ATTEMPTS = 5; const WAIT_SEC = 60; const PER_HOUR = 5;
const digits = (s) => String(s || '').replace(/\D/g, '');
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error('[otp]', e.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
};
const READY = `t.category = 'AUTHENTICATION' AND t.status = 'APPROVED' AND t.whatsapp_account_id IS NOT NULL`;

/* ---------- settings ---------- */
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

apiRouter.post('/send', wrap(async (req, res) => {
  const phone = digits(req.body?.phone);
  if (!/^[1-9]\d{9,14}$/.test(phone)) return res.status(400).json({ error: 'phone must include the country code, for example 919876543210' });
  const { rows: t } = await pool.query(`SELECT t.* FROM coexistence.message_templates t WHERE t.id = $1 AND ${READY}`, [req.otp.template_id]);
  if (!t[0]) return res.status(409).json({ error: 'The login code template is not approved' });
  const S = require('../services/messageSender');
  const { account, error } = await S.resolveAccount({ accountId: t[0].whatsapp_account_id });
  if (error) return res.status(409).json({ error });

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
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
    await client.query(`INSERT INTO coexistence.otp_codes (phone, code_hash, expires_at) VALUES ($1,$2,NOW() + INTERVAL '${TTL_MIN} minutes')`, [phone, hashCode(req.otp.business_id, phone, code)]);
    await client.query(`DELETE FROM coexistence.otp_codes WHERE created_at < NOW() - INTERVAL '1 day'`);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }

  // The team sees that a code was sent, never the code itself.
  const localId = await S.insertPendingRow({ account, toNumber: phone, messageType: 'template', messageBody: 'Login code sent' });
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
    ok = (await pool.query('UPDATE coexistence.otp_codes SET used_at = NOW() WHERE id = $1 AND used_at IS NULL', [rows[0].id])).rowCount === 1;
  }
  return res.status(ok ? 200 : 400).json(ok ? { ok: true, verified: true } : { ok: false, verified: false, error: 'Wrong or expired code' });
}));

module.exports = { adminRouter, apiRouter };
