const { Router } = require('express');
const { serveHeaders } = require('../util/uploadGuard');
const fs = require('fs');
const path = require('path');
const pool = require('../db');
const { Readable } = require('stream');
const { spawn } = require('child_process');
const { downloadOne, openRemote, MEDIA_DIR } = require('../services/mediaDownloader');
const { assertContactAccess } = require('../middleware/access');

const router = Router();

// Safari on older iPhones and Macs cannot play WhatsApp voice notes, so they are converted while playing.
const isSafari = (ua) => /safari/i.test(ua || '') && !/chrome|chromium|crios|android|edg/i.test(ua || '');

/** Send a file straight from WhatsApp to the person. It passes through and is not saved here. */
async function sendRemote(req, res, row) {
  let file;
  const toMp3 = ['audio', 'voice'].includes(row.message_type) && isSafari(req.headers['user-agent']) && /^audio\/(ogg|opus|amr|3gpp)/i.test(row.media_mime_type || 'audio/ogg');
  try { file = await openRemote(row, toMp3 ? null : req.headers.range); }
  catch (err) {
    if (err.gone) return res.status(410).type('text').send('This file is no longer available. WhatsApp keeps received files for 7 days.');
    console.error('[media] WhatsApp did not give the file:', err.message);
    return res.status(502).type('text').send('WhatsApp did not answer. Please try again in a minute.');
  }
  const mime = toMp3 ? 'audio/mpeg' : String(file.mime || 'application/octet-stream').split(';')[0];
  serveHeaders(res, mime, downloadName({ ...row, media_mime_type: mime }), { download: req.query.download === '1' });
  res.setHeader('Cache-Control', 'private, max-age=3600');
  const body = Readable.fromWeb(file.res.body);
  const stop = () => body.destroy();
  res.on('close', stop); body.on('error', () => res.destroy());
  if (toMp3) {
    const ff = spawn('ffmpeg', ['-loglevel', 'error', '-i', 'pipe:0', '-vn', '-f', 'mp3', '-b:a', '64k', 'pipe:1']);
    ff.on('error', () => res.destroy()); ff.stdin.on('error', () => {}); res.on('close', () => ff.kill());
    body.pipe(ff.stdin); return ff.stdout.pipe(res);
  }
  const length = file.res.headers.get('content-length'); const range = file.res.headers.get('content-range');
  if (file.res.status === 206 && range) { res.status(206); res.setHeader('Content-Range', range); }
  res.setHeader('Accept-Ranges', 'bytes');
  if (length && !file.res.headers.get('content-encoding')) res.setHeader('Content-Length', length);
  return body.pipe(res);
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'application/pdf': 'pdf' };
/** The name a saved file gets: the customer's own file name, else "photo 919876543210 2026-12-28.jpg". */
function downloadName(row) {
  if (row.media_filename) return row.media_filename;
  const ext = EXT[String(row.media_mime_type || '').split(';')[0].trim().toLowerCase()];
  if (row.message_type === 'document' && row.message_body) return /\.\w{2,5}$/.test(row.message_body) || !ext ? row.message_body : `${row.message_body}.${ext}`;
  const kind = { image: 'photo', sticker: 'sticker', video: 'video', audio: 'audio', voice: 'voice' }[row.message_type] || 'file';
  const day = row.timestamp ? new Date(row.timestamp).toISOString().slice(0, 10) : '';
  return `${[kind, row.contact_number, day].filter(Boolean).join(' ')}${ext ? `.${ext}` : ''}`;
}

function resolveSafe(absPath) {
  if (!absPath) return null;
  const resolved = path.resolve(absPath);
  if (!resolved.startsWith(path.resolve(MEDIA_DIR) + path.sep)) return null;
  return resolved;
}

// GET /api/media/:messageId — stream stored media bytes, auth required.
router.get('/media/:messageId', async (req, res) => {
  try {
    const { messageId } = req.params;
    const { rows } = await pool.query(
      `SELECT message_id, message_type, media_storage_path, media_mime_type,
              media_status, media_filename, message_body, wa_number, contact_number, timestamp, media_url
         FROM coexistence.chat_history
        WHERE message_id = $1`,
      [messageId]
    );
    const row = rows[0];
    if (!row) return res.status(404).json({ error: 'Message not found' });
    // Per-conversation access: non-admins may only stream media from
    // conversations they're assigned to (admins bypass). Prevents downloading
    // any message's media by guessing a message_id (IDOR).
    if (!(await assertContactAccess(req, res, row.wa_number, row.contact_number))) return;
    if (row.media_status === 'expired') return res.status(410).type('text').send('This file is no longer available. WhatsApp keeps received files for 7 days.');
    if (row.media_status !== 'stored' && row.media_url && ['image', 'video', 'audio', 'voice', 'document', 'sticker'].includes(row.message_type)) return await sendRemote(req, res, row);
    if (row.media_status !== 'stored' || !row.media_storage_path) {
      return res.status(404).json({ error: 'Media not available', status: row.media_status });
    }
    const abs = resolveSafe(row.media_storage_path);
    if (!abs || !fs.existsSync(abs)) {
      return res.status(404).json({ error: 'File missing on disk' });
    }
    const mime = row.media_mime_type || 'application/octet-stream';
    const total = fs.statSync(abs).size;
    const fname0 = downloadName(row);
    // Only plain media/PDF are shown inline; anything else (e.g. an HTML file a customer sent)
    // downloads with a neutral type so it can never run as a page on this site.
    const inline = serveHeaders(res, mime, fname0, { download: req.query.download === '1' });
    res.setHeader('Cache-Control', 'private, max-age=86400');
    // Advertise byte-range support so browsers can seek/scrub AND scan to the
    // end to compute Ogg/Opus duration (otherwise audio.duration === Infinity).
    res.setHeader('Accept-Ranges', 'bytes');
    if (inline && row.message_type === 'document') {
      const fname = row.media_filename || row.message_body || `${messageId}`;
      res.setHeader('Content-Disposition',
        `inline; filename="${fname.replace(/[^\w. -]/g, '_')}"`);
    }

    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] !== '' ? parseInt(m[1], 10) : 0;
      let end = m && m[2] !== '' ? parseInt(m[2], 10) : total - 1;
      if (!Number.isFinite(start)) start = 0;
      if (!Number.isFinite(end) || end >= total) end = total - 1;
      if (start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`);
        return res.end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      return fs.createReadStream(abs, { start, end }).pipe(res);
    }

    res.setHeader('Content-Length', total);
    fs.createReadStream(abs).pipe(res);
  } catch (err) {
    console.error('[media] GET error:', err.message);
    res.status(500).json({ error: 'Failed to read media' });
  }
});

// POST /api/media/:messageId/retry — re-attempt download
router.post('/media/:messageId/retry', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT wa_number, contact_number FROM coexistence.chat_history WHERE message_id = $1`,
      [req.params.messageId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Message not found' });
    if (!(await assertContactAccess(req, res, rows[0].wa_number, rows[0].contact_number))) return;
    const result = await downloadOne(req.params.messageId);
    res.json(result);
  } catch (err) {
    console.error('[media] retry error:', err.message);
    res.status(500).json({ error: 'Retry failed' });
  }
});

module.exports = { router, downloadName };
