// File safety for uploads and for serving stored files from the app's own address.
//  - checkUpload(file): refuses web pages, scripts and programs, and files whose bytes do not
//    match the image type they claim (e.g. an .html renamed to .jpg).
//  - serveHeaders(res, mime, filename, { download }): only plain media and PDFs are shown inline;
//    everything else is sent as a download with a neutral type, so a stored file can never run
//    as a page on this site (protects staff opening files that customers sent on WhatsApp).
const path = require('path');

const BLOCKED_EXT = new Set(['.html', '.htm', '.xhtml', '.shtml', '.svg', '.svgz', '.xml', '.xsl', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.php', '.phtml', '.asp', '.aspx', '.jsp',
  '.exe', '.msi', '.dll', '.com', '.scr', '.bat', '.cmd', '.ps1', '.vbs', '.vbe', '.wsf', '.hta', '.jar', '.sh', '.bash', '.app', '.dmg', '.apk', '.lnk', '.reg', '.cpl', '.swf']);
const BLOCKED_MIME = /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|application\/(x-)?javascript|text\/javascript|application\/x-(msdownload|msdos-program|sh|php|httpd-php)|application\/java-archive|application\/vnd\.microsoft\.portable-executable|application\/x-executable)/i;
const INLINE_OK = /^(image\/(jpeg|png|gif|webp|bmp|heic|heif|avif)|video\/(mp4|3gpp|webm|quicktime|ogg)|audio\/(mpeg|mp4|aac|ogg|opus|amr|wav|x-wav|webm)|application\/pdf)$/i;

function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.slice(0, 2).toString('ascii') === 'BM') return 'image/bmp';
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') return 'image/heic-or-video';
  return null;
}
const looksLikeMarkup = (buf) => /^\s*(<!doctype|<html|<script|<svg|<\?xml|<\?php)/i.test(buf.slice(0, 512).toString('utf8'));

/** Returns null if OK, or a readable reason. */
function checkUpload(file) {
  if (!file) return null;
  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();
  if (BLOCKED_EXT.has(ext)) return `Files of type ${ext} are not allowed (web pages, scripts and programs are blocked).`;
  if (BLOCKED_MIME.test(mime)) return `This file type (${mime}) is not allowed.`;
  const buf = file.buffer;
  if (buf && buf.length) {
    if (looksLikeMarkup(buf)) return 'This file contains web-page or script code and is not allowed.';
    if (/^image\/(jpeg|png|gif|webp|bmp)$/.test(mime) && !sniffImage(buf)) return 'The file says it is an image but its contents are not a valid image.';
  }
  return null;
}

/** Express middleware placed after multer: rejects unsafe files with 400. */
function rejectUnsafeUpload(req, res, next) {
  const reason = checkUpload(req.file);
  if (reason) return res.status(400).json({ error: reason, code: 'UNSAFE_FILE' });
  next();
}

function serveHeaders(res, mime, filename, { download = false } = {}) {
  const safeName = String(filename || 'file').replace(/[^\w.\- ]/g, '_').slice(0, 150) || 'file';
  const inline = !download && INLINE_OK.test(String(mime || ''));
  res.setHeader('Content-Type', inline ? mime : (INLINE_OK.test(String(mime || '')) ? mime : 'application/octet-stream'));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`);
  if (!inline) res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  return inline;
}

module.exports = { checkUpload, rejectUnsafeUpload, serveHeaders, sniffImage, INLINE_OK };
