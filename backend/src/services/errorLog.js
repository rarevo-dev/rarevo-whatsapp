// Stored error log (system_error_logs) for problems no other table records: server errors in
// API routes, webhook processing, schedulers, follow-ups, e-mail, exports.
// The same problem in the same business is one row with a count and first/last time.
// Secrets are masked before storing. Never throws, never recurses.
const pool = require('../db');
const { runAsPlatform, getBusinessId } = require('../tenant');

const origError = console.error.bind(console);
const recent = new Map();             // fingerprint → last write time (in-memory throttle)
const THROTTLE_MS = parseInt(process.env.ERROR_LOG_THROTTLE_MS || '30000', 10);

const SECRET_PATTERNS = [
  [/(Bearer\s+)[A-Za-z0-9._\-]+/gi, '$1***'],
  [/(access_token|token|password|passwd|pass|secret|api[_-]?key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',&]+/gi, '$1$2***'],
  [/EAA[A-Za-z0-9]{20,}/g, 'EAA***'],                  // Meta tokens
  [/sk-[A-Za-z0-9_\-]{16,}/g, 'sk-***'],               // API keys
];
function mask(s) { let out = String(s == null ? '' : s); for (const [re, rep] of SECRET_PATTERNS) out = out.replace(re, rep); return out.slice(0, 2000); }
// Numbers, ids and quoted values vary between occurrences of the same problem.
const fingerprintOf = (source, message) => `${source}:${String(message).toLowerCase().replace(/wamid\.[\w=+-]+/g, 'wamid').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, 'uuid').replace(/\d+/g, '#').replace(/"[^"]{0,80}"/g, '"…"').slice(0, 200)}`;

async function logError({ businessId, source = 'api', message, details = {} }) {
  if (!message) return;
  const bid = businessId === undefined ? (getBusinessId() || null) : businessId;
  const msg = mask(message);
  const fp = fingerprintOf(source, msg);
  const key = `${bid || 0}|${fp}`;
  const now = Date.now();
  if (recent.has(key) && now - recent.get(key) < THROTTLE_MS) return;   // count still bumps next time
  recent.set(key, now);
  if (recent.size > 5000) recent.clear();
  try {
    const det = JSON.parse(mask(JSON.stringify(details || {})) || '{}');
    await runAsPlatform(() => pool.query(
      `INSERT INTO coexistence.system_error_logs (business_id, source, message, details, fingerprint)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (COALESCE(business_id, 0), fingerprint)
       DO UPDATE SET count = coexistence.system_error_logs.count + 1, last_at = NOW(), message = EXCLUDED.message, details = EXCLUDED.details`,
      [bid, String(source).slice(0, 40), msg.slice(0, 1000), JSON.stringify(det), fp]));
  } catch (e) { origError('[errorLog] could not store error:', e.message); }
}

// Capture "[tag] message" lines written with console.error anywhere in the app.
// The tag becomes the source; the current business (if any) is taken from the request context.
const TAG_SOURCES = { webhook: 'webhook', 'follow-ups': 'follow_up', followups: 'follow_up', scheduler: 'scheduler', engine: 'automation', mailer: 'email',
  notify: 'notifications', exports: 'export', export: 'export', import: 'import', imports: 'import', reports: 'api', storage: 'storage' };
function installConsoleCapture() {
  if (console.error.__captured) return;
  const wrapped = (...args) => {
    origError(...args);
    try {
      if (process.env.ERROR_LOG_CAPTURE === 'false') return;
      const first = String(args[0] == null ? '' : args[0]);
      const m = first.match(/^\[([\w-]+)\]\s*(.*)$/);
      if (!m) return;
      const rest = args.slice(1).map(a => (a instanceof Error ? a.message : typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
      const text = `${m[2]} ${rest}`.trim();
      if (!text || m[1] === 'errorLog') return;            // never log the logger's own failures
      if (/^WARNING|deprecat/i.test(text)) return;
      logError({ source: TAG_SOURCES[m[1].toLowerCase()] || m[1].toLowerCase().slice(0, 40), message: text, details: { tag: m[1] } });
    } catch { /* never break logging */ }
  };
  wrapped.__captured = true;
  console.error = wrapped;
}

// Express middleware: any 5xx response inside a business is stored with method + route.
function captureServerErrors(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    try {
      if (res.statusCode >= 500) logError({ source: 'api', message: `${req.method} ${String(req.originalUrl || '').split('?')[0]} → ${res.statusCode} ${(body && body.error) || ''}`.trim(), details: { userId: req.user && req.user.id } });
    } catch { /* ignore */ }
    return json(body);
  };
  next();
}

module.exports = { logError, installConsoleCapture, captureServerErrors, mask, fingerprintOf };
