// Background exports with progress and history (inside a business).
//   POST   /exports { kind: 'records'|'report', format: 'xlsx'|'csv', params }   start a job → 202 { job }
//   GET    /exports                       history (own jobs; Business Admin / Manager / platform admin see all)
//   GET    /exports/:id                   one job (status, progress %, rows, size, error)
//   GET    /exports/:id/download          the finished file
//   DELETE /exports/:id                   delete the job and its file
// The job runs the same code as the direct download (Records export / Reports export), keeps the
// file for EXPORT_KEEP_DAYS (default 1) and counts it in the business's storage until it expires.
// When it finishes the person who started it gets a notification.
const express = require('express');
const { PassThrough } = require('stream');
const pool = require('../db');
const { requireAction } = require('../middleware/access');
const { runInBusiness, getBusinessId, runAsPlatform } = require('../tenant');
const storage = require('../services/storage');
const { notify } = require('../services/notifications');
const router = express.Router();
const bad = (s, m) => Object.assign(new Error(m), { status: s, expose: true });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (e.expose) return res.status(e.status).json({ error: e.message }); console.error('[exports]', e.message); res.status(500).json({ error: 'Export request failed' }); } };
const MAX_BYTES = () => (parseInt(process.env.EXPORT_MAX_MB || '200', 10) || 200) * 1024 * 1024;
const KINDS = { records: 'customers.export', report: 'reports.export' };
const SEE_ALL = ['business_admin', 'business_manager', 'manager', 'platform_admin'];
const view = (j) => ({ id: Number(j.id), kind: j.kind, format: j.format, params: j.params, status: j.status, progress: j.progress, rows: j.rows,
  filename: j.filename, sizeBytes: j.size_bytes == null ? null : Number(j.size_bytes), error: j.error, userId: j.user_id && Number(j.user_id), userName: j.user_name,
  createdAt: j.created_at, startedAt: j.started_at, finishedAt: j.finished_at, expiresAt: j.expires_at, expired: j.status === 'done' && !j.has_file });

// A response object the existing export handlers can write to; collects the bytes in memory.
function captureResponse(limit) {
  const s = new PassThrough(); const chunks = []; let size = 0; let failed = null;
  s.on('data', c => { size += c.length; if (size > limit) { failed = failed || new Error(`The file is larger than ${Math.round(limit / 1048576)} MB. Narrow the filter or date range.`); s.destroy(failed); } else chunks.push(c); });
  const done = new Promise((resolve, reject) => { s.on('end', () => (failed ? reject(failed) : resolve())); s.on('close', () => (failed ? reject(failed) : resolve())); s.on('error', e => reject(failed || e)); });
  Object.assign(s, { statusCode: 200, headers: {}, headersSent: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; this.headersSent = true; },
    status(c) { this.statusCode = c; return this; },
    json(b) { failed = new Error((b && b.error) || `Export failed (${this.statusCode})`); s.end(); return this; },
    send(b) { if (b != null) s.write(Buffer.isBuffer(b) ? b : Buffer.from(String(b))); s.end(); return this; },
    set() { return this; } });
  return { res: s, done, body: () => Buffer.concat(chunks) };
}

async function runJob(jobId, businessId, actor) {
  await runInBusiness(businessId, async () => {
    const { rows: [job] } = await pool.query(`UPDATE coexistence.export_jobs SET status = 'running', started_at = NOW(), progress = 1 WHERE id = $1 AND status = 'queued' RETURNING *`, [jobId]);
    if (!job) return;
    let last = 0, rowsTotal = null;
    const progress = (done, total) => {
      rowsTotal = total;
      const pct = total ? Math.max(1, Math.min(99, Math.floor((done / total) * 100))) : 50;
      if (Date.now() - last < 800 && pct < 99) return; last = Date.now();
      pool.query(`UPDATE coexistence.export_jobs SET progress = $2, rows = $3 WHERE id = $1 AND status = 'running'`, [jobId, pct, total]).catch(() => {});
    };
    const cap = captureResponse(MAX_BYTES());
    try {
      const req = { user: actor.user, method: 'GET', query: { ...(job.params || {}), format: job.format }, params: {}, headers: {}, ip: actor.ip,
        business: actor.business, businessRole: actor.businessRole, businessActions: actor.businessActions, canSeeAll: actor.canSeeAll, onExportProgress: progress, originalUrl: '/api/exports' };
      if (job.kind === 'records') {
        await require('./recordsExport').recordsExportHandler(req, cap.res);
      } else {
        const R = require('./reports');
        await R.businessExport(req, cap.res);
      }
      if (!cap.res.writableEnded) cap.res.end();
      await cap.done;
      const file = cap.body();
      const disp = String(cap.res.headers['content-disposition'] || '');
      const filename = (disp.match(/filename="([^"]+)"/) || [])[1] || `export-${jobId}.${job.format}`;
      await pool.query(`UPDATE coexistence.export_jobs SET status = 'done', progress = 100, rows = COALESCE($6, rows), file = $2, size_bytes = $3, filename = $4, mime = $5, finished_at = NOW(),
                          expires_at = NOW() + ($7::int * INTERVAL '1 day') WHERE id = $1`,
        [jobId, file, file.length, filename, cap.res.headers['content-type'] || 'application/octet-stream', rowsTotal, parseInt(process.env.EXPORT_KEEP_DAYS || '1', 10) || 1]);
      await storage.recordFile({ source: 'export', ref: String(jobId), filename, mime: cap.res.headers['content-type'], sizeBytes: file.length, location: 'db' }).catch(e => console.error('[exports] storage record:', e.message));
      await notify({ businessId, userIds: [actor.user.id], kind: 'export', title: `Your export is ready: ${filename}`, body: `${rowsTotal != null ? `${rowsTotal.toLocaleString()} rows · ` : ''}${Math.ceil(file.length / 1024)} KB. Download it within ${process.env.EXPORT_KEEP_DAYS || 1} day(s).`, link: 'records', email: false, dedupeKey: `export:${jobId}` });
    } catch (e) {
      await pool.query(`UPDATE coexistence.export_jobs SET status = 'failed', error = $2, finished_at = NOW() WHERE id = $1`, [jobId, String(e.message).slice(0, 500)]);
      console.error('[exports] job', jobId, 'failed:', e.message);
      await notify({ businessId, userIds: [actor.user.id], kind: 'export', severity: 'warning', title: 'Your export failed', body: String(e.message).slice(0, 300), link: 'records', email: false, dedupeKey: `export:${jobId}` });
    }
  });
}

router.post('/exports', wrap(async (req, res) => {
  const kind = String((req.body && req.body.kind) || '');
  if (!KINDS[kind]) throw bad(400, 'Unknown export type');
  const acts = req.businessActions;
  if (!(req.user.role === 'admin' || (acts && acts.has && acts.has(KINDS[kind])))) throw bad(403, 'You do not have permission to export this');
  if (req.user.role !== 'admin' && !require('../features').routeAllowed('GET', kind === 'records' ? '/records' : '/reports', req.business?.features)) throw bad(403, 'This option is not switched on for your business.');
  const format = (req.body.format === 'csv') ? 'csv' : 'xlsx';
  const params = Object.fromEntries(Object.entries((req.body && req.body.params) || {}).filter(([k, v]) => /^[a-zA-Z]{1,30}$/.test(k) && ['string', 'number'].includes(typeof v)).map(([k, v]) => [k, String(v).slice(0, 200)]));
  const { rows: [active] } = await pool.query(`SELECT COUNT(*)::int AS n FROM coexistence.export_jobs WHERE status IN ('queued','running')`);
  if (active.n >= (parseInt(process.env.EXPORT_MAX_ACTIVE || '3', 10) || 3)) throw bad(429, 'Other exports are still running for this business. Try again when they finish.');
  const { rows: [job] } = await pool.query(
    `INSERT INTO coexistence.export_jobs (user_id, kind, params, format) VALUES ((SELECT id FROM coexistence.forgecrm_users WHERE id = $1), $2, $3, $4) RETURNING *`,
    [req.user.id, kind, JSON.stringify(params), format]);
  const actor = { user: req.user, ip: req.ip, business: req.business, businessRole: req.businessRole, businessActions: req.businessActions, canSeeAll: req.canSeeAll };
  const bid = getBusinessId();
  const p = runAsPlatform(() => new Promise(r => setImmediate(r))).then(() => runJob(job.id, bid, actor)).catch(e => console.error('[exports] runner:', e.message));
  if (req.__awaitJobs) req.__awaitJobs.push(p);   // tests wait for completion
  res.status(202).json({ job: view(job) });
}));

const canSeeAll = (req) => req.user.role === 'admin' || SEE_ALL.includes(req.businessRole);
router.get('/exports', wrap(async (req, res) => {
  const all = canSeeAll(req);
  const { rows } = await pool.query(
    `SELECT j.id, j.kind, j.format, j.params, j.status, j.progress, j.rows, j.filename, j.size_bytes, j.error, j.user_id, u.display_name AS user_name,
            j.created_at, j.started_at, j.finished_at, j.expires_at, (j.file IS NOT NULL) AS has_file
       FROM coexistence.export_jobs j LEFT JOIN coexistence.forgecrm_users u ON u.id = j.user_id
      ${all ? '' : 'WHERE j.user_id = $1'} ORDER BY j.created_at DESC LIMIT 100`, all ? [] : [req.user.id]);
  res.json({ jobs: rows.map(view) });
}));
async function findJob(req) {
  const { rows: [j] } = await pool.query(
    `SELECT j.id, j.kind, j.format, j.params, j.status, j.progress, j.rows, j.filename, j.size_bytes, j.error, j.user_id, j.created_at, j.started_at, j.finished_at, j.expires_at, (j.file IS NOT NULL) AS has_file
       FROM coexistence.export_jobs j WHERE j.id = $1`, [Number(req.params.id)]);
  if (!j || (!canSeeAll(req) && Number(j.user_id) !== Number(req.user.id))) throw bad(404, 'Export not found');
  return j;
}
router.get('/exports/:id', wrap(async (req, res) => { res.json({ job: view(await findJob(req)) }); }));
router.get('/exports/:id/download', wrap(async (req, res) => {
  const j = await findJob(req);
  if (j.status !== 'done') throw bad(409, 'This export is not finished');
  const { rows: [f] } = await pool.query(`SELECT file, mime, filename FROM coexistence.export_jobs WHERE id = $1`, [j.id]);
  if (!f.file) throw bad(410, 'This export has expired. Start a new one.');
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${String(f.filename).replace(/[^\w.\- ]/g, '_')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(f.file);
}));
router.delete('/exports/:id', wrap(async (req, res) => {
  const j = await findJob(req);
  if (['queued', 'running'].includes(j.status)) throw bad(409, 'Wait until the export finishes');
  await pool.query(`DELETE FROM coexistence.export_jobs WHERE id = $1`, [j.id]);
  await storage.removeFile('export', String(j.id)).catch(() => {});
  res.json({ ok: true });
}));

/** Scheduler: drop expired files (keep the history row). Inside a business context. */
async function expireOld() {
  const { rows } = await pool.query(`UPDATE coexistence.export_jobs SET file = NULL WHERE file IS NOT NULL AND expires_at < NOW() RETURNING id`);
  for (const r of rows) await storage.removeFile('export', String(r.id)).catch(() => {});
  return rows.length;
}
/** At start-up: jobs that were running when the server stopped can never finish. */
async function failInterrupted() {
  return runAsPlatform(() => pool.query(`UPDATE coexistence.export_jobs SET status = 'failed', error = 'Stopped by a server restart. Start the export again.', finished_at = NOW()
                                          WHERE status IN ('queued','running')`)).then(r => r.rowCount);
}

module.exports = { router, runJob, expireOld, failInterrupted, captureResponse };
