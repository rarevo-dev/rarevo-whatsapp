// Test server: real backend route handlers + tenantMiddleware on real Postgres.
// The signed-in user comes from the X-Test-User header (no JWT in this test).
const http = require('http'); const fs = require('fs'); const path = require('path'); const { EventEmitter } = require('events');
const B = process.argv[2]; process.env.FORGECRM_ENCRYPTION_KEY = 'e2e-key';
const Module = require('module'); const o = Module._resolveFilename;
Module._resolveFilename = function (r, ...a) { try { return o.call(this, r, ...a); } catch (e) { if (!r.startsWith('.') && !r.startsWith('/')) return '/home/claude/harness/stub.js'; throw e; } };
const R = (p) => require(path.join(B, 'src', p));
const { tenantMiddleware } = R('tenant.js'); const team = R('routes/businessTeam.js'); const leads = R('routes/leads.js'); const fu = R('routes/followUps.js'); const bots = R('routes/chatbots.js'); const rep = R('routes/reports.js'); const cus = R('routes/customers.js'); const exr = R('routes/exports.js'); const usg = R('routes/usage.js'); const ntf = R('routes/notifications.js'); const hl = R('routes/health.js'); const sto = R('routes/storage.js'); const botR = bots.router || bots; const tenant = tenantMiddleware();
const tplRouter = { routes: [{ m: 'get', path: '/templates' }], call: async (m, p, req, res) => { const pool = R('db.js'); const { rows } = await pool.query(`SELECT id, name, language, category, status FROM coexistence.message_templates WHERE status = 'APPROVED'`).catch(() => ({ rows: [] })); res.json(rows); } };
const routes = [...[cus.router, exr.router, usg.router, sto.router].flatMap(rt => rt.routes.map(x => ({ ...x, rt }))), ...[ntf.router, hl.router].flatMap(rt => rt.routes.map(x => ({ ...x, platform: true, rt }))), ...rep.router.routes.map(x => ({ ...x, rt: rep.router })), ...rep.platformRouter.routes.map(x => ({ ...x, platform: true, rt: rep.platformRouter })), ...botR.routes.map(x => ({ ...x, rt: botR })), ...fu.router.routes.map(x => ({ ...x, rt: fu.router })), ...tplRouter.routes.map(x => ({ ...x, rt: tplRouter })), ...team.router.routes.map(x => ({ ...x, rt: team.router })), ...leads.router.routes.map(x => ({ ...x, rt: leads.router })),
  ...team.publicRouter.routes.map(x => ({ ...x, public: true, rt: team.publicRouter })), ...leads.publicRouter.routes.map(x => ({ ...x, public: true, rt: leads.publicRouter }))];
function multipart(buf, ct) {
  const b = '--' + ct.split('boundary=')[1]; const parts = []; let i = buf.indexOf(b);
  while (i >= 0) { const j = buf.indexOf(b, i + b.length); if (j < 0) break; const part = buf.slice(i + b.length + 2, j - 2); const h = part.indexOf('\r\n\r\n');
    const head = part.slice(0, h).toString(); const body = part.slice(h + 4); const fn = /filename="([^"]*)"/.exec(head); if (fn) parts.push({ originalname: fn[1], buffer: body, size: body.length }); i = j; }
  return parts[0];
}
function match(method, url) {
  for (const r of routes) {
    if (r.m !== method) continue;
    const keys = []; const re = new RegExp('^' + r.path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    const m = url.match(re); if (m) return { r, params: Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}
http.createServer(async (q, s) => {
  const u = new URL(q.url, 'http://x');
  if (!u.pathname.startsWith('/api/')) { const f = path.join(__dirname, 'out', u.pathname === '/' ? 'index.html' : u.pathname); if (fs.existsSync(f)) { s.end(fs.readFileSync(f)); } else { s.statusCode = 404; s.end(); } return; }
  const chunks = []; for await (const c of q) chunks.push(c); const rawBuf = Buffer.concat(chunks); const raw = rawBuf.toString();
  const sub = u.pathname.slice(4); const method = q.method.toLowerCase();
  const hit = match(method, sub);
  const res = new EventEmitter(); let done; res.__finished = new Promise(r => { done = r; });
  Object.assign(res, { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { s.statusCode = this.statusCode; s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(b)); done(); setImmediate(() => this.emit('finish')); return this; }, send(b) { s.statusCode = this.statusCode; s.end(b); done(); return this; }, end() { s.statusCode = this.statusCode; s.end(); done(); return this; }, set() { return this; }, setHeader(k, v) { s.setHeader(k, v); } });
  if (!hit) return res.status(404).json({ error: 'no route ' + sub });
  const tu = q.headers['x-test-user'] ? JSON.parse(q.headers['x-test-user']) : (u.searchParams.get('testUser') ? JSON.parse(u.searchParams.get('testUser')) : null);
  const ct = q.headers['content-type'] || '';
  const req = { user: tu, method: q.method, headers: q.headers, originalUrl: u.pathname, query: Object.fromEntries(u.searchParams), params: hit.params, body: ct.startsWith('multipart') ? {} : (raw && ct.includes('json') ? JSON.parse(raw) : {}), file: ct.startsWith('multipart') ? multipart(rawBuf, ct) : undefined, ip: '127.0.0.1' };
  const router = hit.r.rt;
  if (hit.r.public || hit.r.platform) return router.call(method, hit.r.path, req, res);
  tenant(req, res, () => router.call(method, hit.r.path, req, res));
}).listen(5181, () => console.log('test server on 5181'));
