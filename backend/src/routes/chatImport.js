// Get old WhatsApp chats into Rarevo, by date. Runs inside one business; managers and admins only.
//   GET  /chat-import/status     connected numbers, Meta sync progress, dates available
//   POST /chat-import/request    ask Meta for the phone's old chats (works once per connection)
//   GET  /chat-import/preview    chats available for the chosen dates
//   POST /chat-import/add        add the chosen dates to Chats
//   POST /chat-import/file       read (mode=check) or add (mode=add) one exported chat
const { Router } = require('express');
const multer = require('multer');
const pool = require('../db');
const { decrypt } = require('../util/crypto');
const { safeTz } = require('../util/timezone');
const { requireAction } = require('../middleware/access');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { parseChatExport } = require('../util/chatExport');
const S = require('../services/chatImport');

const { bad, digits } = S;
const MAX_FILE = 10 * 1024 * 1024;
const MAX_TEXT = 40 * 1024 * 1024;
const router = Router();
const allow = requireAction('whatsapp.connect');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE } }).single('file');
const withFile = (req, res, next) => upload(req, res, (err) => (err
  ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is too big (10 MB at most). Export the chat without media.' : 'Could not read the file' })
  : next()));
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e.expose) return res.status(e.status || 400).json({ error: e.message });
    console.error('[chat-import]', e.message);
    res.status(500).json({ error: 'Could not get the chats. Please try again.' });
  }
};

async function timezone() {
  const id = getBusinessId();
  const { rows } = await runAsPlatform(() => pool.query('SELECT timezone FROM coexistence.businesses WHERE id = $1', [id]));
  return safeTz(rows[0]?.timezone);
}
async function account(waNumber) {
  const { rows } = await pool.query(
    `SELECT phone_number_id, access_token_encrypted FROM coexistence.whatsapp_accounts
      WHERE is_active AND regexp_replace(display_phone_number, '[^0-9]', '', 'g') = $1 LIMIT 1`, [digits(waNumber)]);
  if (!rows[0]) throw bad(404, 'This WhatsApp number is not connected');
  return rows[0];
}

router.get('/chat-import/status', allow, wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT a.wa AS "waNumber", s.status, s.progress, s.error_message AS error, s.requested_at AS "requestedAt",
            m.first_at AS "firstAt", m.last_at AS "lastAt", COALESCE(m.n, 0)::int AS messages
       FROM (SELECT phone_number_id, is_default, id, regexp_replace(display_phone_number, '[^0-9]', '', 'g') AS wa
               FROM coexistence.whatsapp_accounts WHERE is_active) a
       LEFT JOIN coexistence.history_syncs s ON s.phone_number_id = a.phone_number_id
       LEFT JOIN LATERAL (SELECT MIN(timestamp) first_at, MAX(timestamp) last_at, COUNT(*) n
                            FROM coexistence.history_messages WHERE wa_number = a.wa) m ON TRUE
      WHERE a.wa <> '' ORDER BY a.is_default DESC, a.id`);
  res.json({ numbers: rows, timezone: await timezone() });
}));

router.post('/chat-import/request', allow, wrap(async (req, res) => {
  const acc = await account(req.body?.waNumber);
  const token = decrypt(acc.access_token_encrypted);
  const ask = async (syncType) => {
    const r = await fetch(`https://graph.facebook.com/${process.env.META_API_VERSION || 'v21.0'}/${encodeURIComponent(acc.phone_number_id)}/smb_app_data`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: syncType }), signal: AbortSignal.timeout(30000),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw bad(400, json.error?.error_user_msg || json.error?.error_data?.details || json.error?.message || `Meta answered ${r.status}`);
    return json.request_id || null;
  };
  // Names are a nice extra: a refusal here must not stop the chats.
  try { await ask('smb_app_state_sync'); } catch (e) { console.warn('[chat-import] contact names not requested:', e.message); }
  let requestId;
  try { requestId = await ask('history'); } catch (e) {
    throw bad(400, `Meta did not accept the request: ${e.expose ? e.message : 'no answer from Meta'}. Old chats can be requested only once, within 24 hours of connecting the number with chat history sharing turned on.`);
  }
  // Meta's first part can arrive before this line: keep what it already reported.
  await pool.query(
    `INSERT INTO coexistence.history_syncs (phone_number_id, status, request_id, requested_at) VALUES ($1,'requested',$2,NOW())
     ON CONFLICT (business_id, phone_number_id) DO UPDATE SET request_id = EXCLUDED.request_id, requested_at = NOW(), updated_at = NOW(),
       status = CASE WHEN history_syncs.updated_at > NOW() - INTERVAL '2 minutes' THEN history_syncs.status ELSE 'requested' END,
       progress = CASE WHEN history_syncs.updated_at > NOW() - INTERVAL '2 minutes' THEN history_syncs.progress ELSE 0 END,
       error_message = CASE WHEN history_syncs.updated_at > NOW() - INTERVAL '2 minutes' THEN history_syncs.error_message END`,
    [acc.phone_number_id, requestId]);
  res.json({ ok: true });
}));

router.get('/chat-import/preview', allow, wrap(async (req, res) => {
  const [start, end] = S.dayRange(req.query.from, req.query.to, await timezone());
  res.json({ chats: await S.previewRange({ waNumber: digits(req.query.waNumber), start, end }) });
}));

router.post('/chat-import/add', allow, wrap(async (req, res) => {
  const { waNumber, from, to, contacts } = req.body || {};
  if (contacts !== undefined && (!Array.isArray(contacts) || !contacts.length)) throw bad(400, 'Choose at least one chat');
  const [start, end] = S.dayRange(from, to, await timezone());
  res.json(await S.importRange({ waNumber: digits(waNumber), start, end, contacts }));
}));

async function readText(file) {
  if (!file) throw bad(400, 'Choose the exported chat file');
  if (file.buffer.slice(0, 2).toString('latin1') !== 'PK') return file.buffer.toString('utf8');
  try {
    const zip = await require('jszip').loadAsync(file.buffer);
    const entry = Object.values(zip.files).filter(f => !f.dir && /\.txt$/i.test(f.name)).sort((a, b) => a.name.length - b.name.length)[0];
    if (!entry) throw bad(400, 'There is no chat text in this zip file');
    // Stop while unpacking, so a tiny zip cannot expand into gigabytes.
    return await new Promise((resolve, reject) => {
      const parts = []; let size = 0;
      const s = entry.nodeStream();
      s.on('data', (b) => { size += b.length; if (size > MAX_TEXT) { s.pause(); reject(bad(400, 'The chat in this zip is too big')); } else parts.push(b); });
      s.on('error', reject);
      s.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    });
  } catch (e) { throw e.expose ? e : bad(400, 'This zip file could not be opened'); }
}

router.post('/chat-import/file', allow, withFile, wrap(async (req, res) => {
  const b = req.body || {};
  const tz = await timezone();
  const chat = parseChatExport(await readText(req.file), { tz });
  if (!chat.messages.length) throw bad(400, 'No WhatsApp messages found. Use the file made with "Export chat" in WhatsApp.');
  if (chat.senders.length > 2) throw bad(400, 'This looks like a group chat. Only chats with one customer can be added.');
  if (b.mode !== 'add') {
    const times = chat.messages.map(m => m.timestamp.getTime());
    const day = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
    return res.json({ senders: chat.senders, messages: chat.messages.length,
      from: day(times.reduce((a, x) => Math.min(a, x))), to: day(times.reduce((a, x) => Math.max(a, x))) });
  }
  const acc = await account(b.waNumber);
  const waNumber = digits(b.waNumber);
  const contactNumber = digits(b.contactNumber);
  if (!/^[1-9]\d{9,14}$/.test(contactNumber)) throw bad(400, 'Enter the customer\'s number with country code, for example 919876543210');
  if (contactNumber === waNumber) throw bad(400, 'Enter the customer\'s number, not your own');
  // "" means the business never wrote in this chat.
  if (b.businessSender === undefined || (b.businessSender && !chat.senders.includes(b.businessSender)) || (!b.businessSender && chat.senders.length > 1)) throw bad(400, 'Choose which name is your business');
  const [start, end] = S.dayRange(b.from, b.to, tz);
  const records = S.fileRecords(chat.messages, { waNumber, contactNumber, businessSender: b.businessSender, start, end });
  if (!records.length) throw bad(400, 'This chat has no messages on the chosen dates');
  const customer = chat.senders.find(s => s !== b.businessSender);
  res.json(await S.importFile({
    waNumber, phoneNumberId: acc.phone_number_id, contactNumber, records,
    contactName: customer && /[^\d\s+()-]/.test(customer) ? customer : null,
  }));
}));

module.exports = { router };
