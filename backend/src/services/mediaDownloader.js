// Files in chats are NOT kept on this server. They stay at WhatsApp, and are opened from there when
// someone views or downloads them. WhatsApp keeps a received file 7 days and a sent file 30 days.
// media_status: 'remote' = at WhatsApp, 'stored' = an older file still on this server, 'expired' = gone.

const fs = require('fs');
const path = require('path');
const os = require('os');
const pool = require('../db');
const { getMediaInfo, downloadMediaBinary, openMediaStream } = require('../integrations/metaMedia');
const { decrypt } = require('../util/crypto');

// Resolve the per-account Meta access token for a business number. `wa_number`
// on chat_history is the account's own display phone; match it (digits-only, to
// tolerate '+'/spaces) or the phone_number_id. Returns null when not found, so
// metaMedia falls back to the META_ACCESS_TOKEN env var if one is set.
async function resolveAccountToken(waNumber) {
  if (!waNumber) return null;
  const { rows } = await pool.query(
    `SELECT access_token_encrypted FROM coexistence.whatsapp_accounts
      WHERE regexp_replace(display_phone_number, '[^0-9]', '', 'g') = regexp_replace($1, '[^0-9]', '', 'g')
         OR phone_number_id = $1
      LIMIT 1`,
    [String(waNumber)]
  );
  if (!rows[0]?.access_token_encrypted) return null;
  try { return decrypt(rows[0].access_token_encrypted) || null; } catch { return null; }
}
const MEDIA_DIR = process.env.MEDIA_DIR || '/app/media';
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'voice', 'document', 'sticker']);
const EXT_BY_MIME = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'audio/ogg': 'ogg', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/amr': 'amr', 'audio/mp4': 'm4a',
  'application/pdf': 'pdf', 'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip', 'text/plain': 'txt', 'text/csv': 'csv',
};

async function markStatus(messageId, status, fields = {}) {
  const sets = ['media_status = $1'];
  const params = [status];
  let i = 2;
  for (const [k, v] of Object.entries(fields)) {
    sets.push(`${k} = $${i++}`);
    params.push(v);
  }
  params.push(messageId);
  await pool.query(
    `UPDATE coexistence.chat_history SET ${sets.join(', ')} WHERE message_id = $${i}`,
    params
  );
}

const KEPT_DAYS = { incoming: 7, outgoing: 30 }; // how long Meta keeps a file (its media documentation)

async function mediaRow(messageId) {
  const { rows } = await pool.query(
    `SELECT message_id, wa_number, message_type, media_url, media_mime_type, media_status, media_storage_path, media_filename
       FROM coexistence.chat_history WHERE message_id = $1`, [messageId]);
  return rows[0] || null;
}
// Meta answers 400 (code 100) or 404 for a file it no longer has.
const isGone = (err) => err.status === 404 || err.status === 410 || (err.status === 400 && /"code":100\b|does not exist|cannot be loaded/i.test(err.message));

/** The file's current address at WhatsApp. Marks the message when WhatsApp no longer has the file. */
async function locate(row) {
  const token = await resolveAccountToken(row.wa_number);
  try { return { token, info: await getMediaInfo(row.media_url, token) }; }
  catch (err) {
    if (isGone(err)) { await markStatus(row.message_id, 'expired', { media_error: null }).catch(() => {}); err.gone = true; }
    throw err;
  }
}

/** Open the file straight from WhatsApp for one viewer. Nothing is written to the server. */
async function openRemote(row, range) {
  const { token, info } = await locate(row);
  const res = await openMediaStream(info.url, token, range);
  return { res, mime: info.mime_type || res.headers.get('content-type') || row.media_mime_type, size: Number(info.file_size) || null };
}

/** The file's bytes, for the AI agent (reading a photo, writing down a voice note). */
async function fetchBuffer(messageId) {
  const row = await mediaRow(messageId);
  if (!row || !MEDIA_TYPES.has(row.message_type)) return { ok: false, error: 'not a media message' };
  if (row.media_status === 'stored' && row.media_storage_path && fs.existsSync(row.media_storage_path)) {
    return { ok: true, buffer: fs.readFileSync(row.media_storage_path), mime: row.media_mime_type };
  }
  if (!row.media_url) return { ok: false, error: 'no media id' };
  try {
    const { token, info } = await locate(row);
    const bin = await downloadMediaBinary(info.url, token);
    return { ok: true, buffer: bin.buffer, mime: info.mime_type || bin.contentType };
  } catch (err) { return { ok: false, error: err.message }; }
}

/** Run fn with a temporary copy of the file, which is always deleted afterwards. */
async function withTempFile(messageId, fn) {
  const got = await fetchBuffer(messageId);
  if (!got.ok) return got;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rv-'));
  try {
    const file = path.join(dir, `file.${EXT_BY_MIME[String(got.mime || '').split(';')[0].toLowerCase()] || 'bin'}`);
    fs.writeFileSync(file, got.buffer);
    return { ok: true, value: await fn(file) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** "Try again" in the chat: is the file there now? */
async function downloadOne(messageId) {
  const row = await mediaRow(messageId);
  if (!row) return { ok: false, error: 'row not found' };
  if (row.media_status === 'stored') return { ok: true };
  if (!MEDIA_TYPES.has(row.message_type) || !row.media_url) return { ok: false, error: 'not a media message' };
  try {
    const { info } = await locate(row);
    await markStatus(messageId, 'remote', { media_error: null, media_size_bytes: Number(info.file_size) || null, media_mime_type: info.mime_type || row.media_mime_type });
    return { ok: true };
  } catch (err) {
    if (!err.gone) await markStatus(messageId, 'failed', { media_error: err.message.slice(0, 500) }).catch(() => {});
    return { ok: false, error: err.message };
  }
}

/** A received or sent file stays at WhatsApp; the message only remembers its media id. */
async function markRemote(messageId, { mediaId, mime, filename, size } = {}, db = pool) {
  await db.query(
    `UPDATE coexistence.chat_history SET media_status = 'remote', media_error = NULL, media_url = COALESCE($2, media_url),
            media_mime_type = COALESCE(media_mime_type, $3), media_filename = COALESCE($4, media_filename), media_size_bytes = COALESCE($5, media_size_bytes)
      WHERE message_id = $1 AND media_status IS DISTINCT FROM 'stored'`, [messageId, mediaId || null, mime || null, filename || null, size || null]);
}

module.exports = { downloadOne, markRemote, openRemote, fetchBuffer, withTempFile, KEPT_DAYS, MEDIA_DIR, MEDIA_TYPES };
