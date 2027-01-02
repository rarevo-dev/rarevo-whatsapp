// CSRF defence in depth (the login cookie is already SameSite=strict).
// A request that changes data (POST/PUT/PATCH/DELETE) and carries the login cookie must come from
// this app: its Origin (or, when a browser sends no Origin, its Referer) has to be the app's own
// address, CORS_ORIGIN, APP_URL, or localhost. Requests without the cookie (Meta webhooks, the
// public lead-form endpoint, API-key clients) are not affected.
const COOKIE = 'forgecrm_token';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT = [/^\/api\/webhook/, /^\/api\/public\//, /^\/api\/mcp\/v1/, /^\/api\/crm\/v1/, /^\/api\/otp\/v1/, /^\/api\/messages\/v1/];

function allowedOrigins() {
  return [process.env.CORS_ORIGIN, process.env.APP_URL, ...(process.env.EXTRA_ALLOWED_ORIGINS || '').split(',')]
    .map(s => String(s || '').trim().replace(/\/+$/, '')).filter(Boolean);
}
const isLocal = (o) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

function originCheck(req, res, next) {
  if (SAFE.has(req.method) || String(process.env.CSRF_ORIGIN_CHECK) === 'false') return next();
  if (EXEMPT.some(re => re.test(req.originalUrl || req.url || ''))) return next();
  const hasCookie = (req.cookies && req.cookies[COOKIE]) || /(?:^|;\s*)forgecrm_token=/.test(String(req.headers.cookie || ''));
  if (!hasCookie) return next();
  let origin = req.headers.origin;
  if (!origin && req.headers.referer) { try { origin = new URL(req.headers.referer).origin; } catch { origin = 'invalid'; } }
  if (!origin) return next();            // non-browser client with a cookie (e.g. curl); SameSite still applies to browsers
  origin = String(origin).replace(/\/+$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const own = host ? [`https://${host}`, `http://${host}`] : [];
  if (own.includes(origin) || allowedOrigins().includes(origin) || isLocal(origin)) return next();
  console.warn(`[security] blocked cross-site ${req.method} ${req.originalUrl} from ${origin}`);
  return res.status(403).json({ error: 'Request blocked: it did not come from this app.', code: 'BAD_ORIGIN' });
}

module.exports = { originCheck };
