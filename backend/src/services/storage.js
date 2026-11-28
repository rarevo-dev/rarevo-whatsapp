// Per-business storage accounting.
//
// Usage is the SUM of exact file sizes in coexistence.storage_files (the ledger),
// which DB triggers keep in step with the tables that own files (migration 067).
// This module reads usage, enforces the allocation before storage-consuming
// uploads, records files that are not owned by a triggered table (imports,
// exports) and reconciles the ledger against the real stored objects.

const fs = require('fs');
const pool = require('../db');
const { getBusinessId, runAsPlatform } = require('../tenant');

const GB = 1024 ** 3;
const DEFAULT_LIMIT_BYTES = Math.round((parseFloat(process.env.DEFAULT_STORAGE_LIMIT_GB) || 5) * GB);
const CATEGORIES = ['excel', 'csv', 'pdf', 'image', 'video', 'audio', 'document', 'other'];
const SOURCES = ['whatsapp', 'media_library', 'import', 'export', 'attachment', 'other'];

function level(pct, warnPcts) {
  const w = (Array.isArray(warnPcts) && warnPcts.length ? warnPcts : [80, 90]).map(Number).sort((a, b) => a - b);
  if (pct >= 100) return 'full';
  if (w[1] != null && pct >= w[1]) return 'critical';
  if (pct >= w[0]) return 'warning';
  return 'ok';
}

function summarise(limitBytes, usedBytes, warnPcts) {
  const limit = Number(limitBytes) || 0;
  const used = Number(usedBytes) || 0;
  const pct = limit > 0 ? Math.round((used / limit) * 1000) / 10 : 0;
  return { limitBytes: limit, usedBytes: used, remainingBytes: Math.max(0, limit - used), pct, level: level(pct, warnPcts), warnPcts: warnPcts || [80, 90] };
}

/** Usage of one business. Inside a business context the id comes from that context. */
async function getUsage(businessId = getBusinessId()) {
  const { rows: [b] } = await pool.query(
    `SELECT b.id, b.storage_limit_bytes, b.storage_warn_pcts, b.storage_reconciled_at,
            COALESCE((SELECT SUM(size_bytes) FROM coexistence.storage_files f WHERE f.business_id = b.id), 0)::bigint AS used,
            (SELECT COUNT(*) FROM coexistence.storage_files f WHERE f.business_id = b.id)::int AS files
       FROM coexistence.businesses b WHERE b.id = $1`, [businessId]);
  if (!b) return null;
  return { businessId: Number(b.id), files: b.files, reconciledAt: b.storage_reconciled_at, ...summarise(b.storage_limit_bytes, b.used, b.storage_warn_pcts) };
}

/** Throws a 413-style error when `incomingBytes` would not fit. */
async function assertCanStore(incomingBytes, businessId = getBusinessId()) {
  const u = await getUsage(businessId);
  if (!u) return null;
  const need = Math.max(0, Number(incomingBytes) || 0);
  if (u.usedBytes + need > u.limitBytes) {
    const err = new Error(
      `Storage full: this business uses ${fmt(u.usedBytes)} of its ${fmt(u.limitBytes)} allocation, so a ${fmt(need)} file cannot be stored. ` +
      `Delete files you no longer need (Storage page) or ask the platform admin to increase the allocation.`);
    err.status = 413; err.code = 'STORAGE_LIMIT'; err.usage = u;
    throw err;
  }
  return u;
}

/** Express middleware: rejects the upload if the file (req.file.size) does not fit. */
function requireStorageFor(sizeOf = (req) => req.file && req.file.size) {
  return async (req, res, next) => {
    try { await assertCanStore(sizeOf(req) || 0); next(); }
    catch (e) {
      if (e.code === 'STORAGE_LIMIT') return res.status(413).json({ error: e.message, code: e.code, storage: e.usage });
      next(e);
    }
  };
}

/** Record a file not owned by a triggered table (imports, exports, attachments). */
async function recordFile({ source, ref, filename, mime, sizeBytes, location, businessId = getBusinessId() }) {
  await pool.query(`SELECT coexistence.storage_upsert($1,$2,$3,$4,$5,$6,$7)`,
    [businessId, source, String(ref), filename || null, mime || null, sizeBytes, location || null]);
}
async function removeFile(source, ref) {
  await pool.query(`SELECT coexistence.storage_remove($1,$2)`, [source, String(ref)]);
}

/** Business storage dashboard data (scoped to the current business by RLS + explicit filter). */
async function getDashboard(businessId = getBusinessId()) {
  const usage = await getUsage(businessId);
  const { rows: byCat } = await pool.query(
    `SELECT category, COUNT(*)::int AS files, SUM(size_bytes)::bigint AS bytes
       FROM coexistence.storage_files WHERE business_id = $1 GROUP BY category`, [businessId]);
  const { rows: bySrc } = await pool.query(
    `SELECT source, COUNT(*)::int AS files, SUM(size_bytes)::bigint AS bytes
       FROM coexistence.storage_files WHERE business_id = $1 GROUP BY source`, [businessId]);
  const { rows: largest } = await pool.query(
    `SELECT id, source, source_ref, category, filename, mime_type, size_bytes, created_at
       FROM coexistence.storage_files WHERE business_id = $1 ORDER BY size_bytes DESC, id DESC LIMIT 10`, [businessId]);
  const { rows: recent } = await pool.query(
    `SELECT id, source, source_ref, category, filename, mime_type, size_bytes, created_at
       FROM coexistence.storage_files WHERE business_id = $1 ORDER BY created_at DESC, id DESC LIMIT 10`, [businessId]);
  const cat = Object.fromEntries(byCat.map(r => [r.category, r]));
  const src = Object.fromEntries(bySrc.map(r => [r.source, r]));
  return {
    ...usage,
    byCategory: CATEGORIES.map(c => ({ category: c, files: cat[c]?.files || 0, bytes: Number(cat[c]?.bytes || 0) })),
    bySource: SOURCES.map(s => ({ source: s, files: src[s]?.files || 0, bytes: Number(src[s]?.bytes || 0) })),
    largest: largest.map(r => ({ ...r, size_bytes: Number(r.size_bytes) })),
    recent: recent.map(r => ({ ...r, size_bytes: Number(r.size_bytes) })),
  };
}

/** Super Admin: every business with its allocation and usage. Platform level. */
async function getPlatformOverview() {
  return runAsPlatform(async () => {
    const { rows } = await pool.query(
      `SELECT b.id, b.name, b.slug, b.status, b.storage_limit_bytes, b.storage_warn_pcts,
              COALESCE(u.used, 0)::bigint AS used, COALESCE(u.files, 0)::int AS files
         FROM coexistence.businesses b
         LEFT JOIN (SELECT business_id, SUM(size_bytes) AS used, COUNT(*) AS files
                      FROM coexistence.storage_files GROUP BY business_id) u ON u.business_id = b.id
        WHERE b.deleted_at IS NULL
        ORDER BY used DESC, b.name`);
    const businesses = rows.map(r => ({ id: Number(r.id), name: r.name, slug: r.slug, status: r.status, files: r.files,
      ...summarise(r.storage_limit_bytes, r.used, r.storage_warn_pcts) }));
    const allocated = businesses.reduce((a, b) => a + b.limitBytes, 0);
    const used = businesses.reduce((a, b) => a + b.usedBytes, 0);
    const capacity = process.env.PLATFORM_STORAGE_CAPACITY_GB ? parseFloat(process.env.PLATFORM_STORAGE_CAPACITY_GB) * GB : null;
    return {
      totals: { platformCapacityBytes: capacity, allocatedBytes: allocated, usedBytes: used,
        remainingBytes: Math.max(0, allocated - used), businesses: businesses.length,
        overAllocatedBytes: capacity != null ? Math.max(0, allocated - capacity) : null },
      top: businesses.slice(0, 5),
      warnings: businesses.filter(b => b.level !== 'ok'),
      businesses,
    };
  });
}

/** Super Admin: change a business allocation (bytes). */
async function setLimit(businessId, limitBytes, warnPcts) {
  return runAsPlatform(async () => {
    const { rows } = await pool.query(
      `UPDATE coexistence.businesses
          SET storage_limit_bytes = $2, storage_warn_pcts = COALESCE($3::int[], storage_warn_pcts), updated_at = NOW()
        WHERE id = $1 AND deleted_at IS NULL RETURNING id`,
      [businessId, Math.round(limitBytes), warnPcts || null]);
    return rows.length ? getUsage(businessId) : null;
  });
}

/**
 * Rebuild the ledger from the owning tables and check the real objects.
 * Fixes: missing rows, rows whose owner is gone, wrong sizes. Reports missing
 * objects and orphan objects (bytes stored but owned by nothing).
 */
async function reconcile(businessId) {
  return runAsPlatform(async () => {
    const client = await pool.connect();
    const report = { businessId: Number(businessId), added: 0, removed: 0, resized: 0, missingObjects: [], orphanObjects: 0, before: 0, after: 0 };
    try {
      await client.query('BEGIN');
      const sum = async () => Number((await client.query(
        `SELECT COALESCE(SUM(size_bytes),0)::bigint AS s FROM coexistence.storage_files WHERE business_id = $1`, [businessId])).rows[0].s);
      report.before = await sum();

      // Real sizes from the objects themselves.
      const lib = (await client.query(
        `SELECT ml.id, ml.original_name, ml.mime_type, ml.storage_key, octet_length(mo.data)::bigint AS real_size
           FROM coexistence.media_library ml
           LEFT JOIN coexistence.media_objects mo ON mo.object_key = ml.storage_key
          WHERE ml.business_id = $1 AND ml.deleted_at IS NULL`, [businessId])).rows;
      const wa = (await client.query(
        `SELECT id, message_id, media_filename, media_mime_type, media_storage_path, media_size_bytes
           FROM coexistence.chat_history
          WHERE business_id = $1 AND media_storage_path IS NOT NULL AND COALESCE(media_size_bytes,0) > 0`, [businessId])).rows;
      const want = new Map();
      for (const r of lib) {
        if (r.real_size == null) { report.missingObjects.push({ source: 'media_library', ref: String(r.id), filename: r.original_name }); continue; }
        want.set(`media_library|${r.id}`, { source: 'media_library', ref: String(r.id), filename: r.original_name, mime: r.mime_type, size: Number(r.real_size), location: 'postgres:' + r.storage_key });
      }
      for (const r of wa) {
        let size = Number(r.media_size_bytes);
        try { size = fs.statSync(r.media_storage_path).size; }
        catch { if (process.env.STORAGE_CHECK_DISK !== 'false') { report.missingObjects.push({ source: 'whatsapp', ref: String(r.id), filename: r.media_filename || r.message_id }); continue; } }
        want.set(`whatsapp|${r.id}`, { source: 'whatsapp', ref: String(r.id), filename: r.media_filename || r.message_id, mime: r.media_mime_type, size, location: 'disk:' + r.media_storage_path });
      }
      // Files recorded by the app itself (imports/exports): keep if the object still exists.
      const have = (await client.query(
        `SELECT source, source_ref, size_bytes, location FROM coexistence.storage_files WHERE business_id = $1`, [businessId])).rows;
      const haveKeys = new Set();
      for (const h of have) {
        const key = `${h.source}|${h.source_ref}`;
        haveKeys.add(key);
        if (h.source === 'media_library' || h.source === 'whatsapp') {
          const w = want.get(key);
          if (!w) { await client.query(`SELECT coexistence.storage_remove($1,$2)`, [h.source, h.source_ref]); report.removed++; }
          else if (Number(h.size_bytes) !== w.size) {
            await client.query(`SELECT coexistence.storage_upsert($1,$2,$3,$4,$5,$6,$7)`, [businessId, w.source, w.ref, w.filename, w.mime, w.size, w.location]);
            report.resized++;
          }
        } else if (h.location && h.location.startsWith('disk:')) {
          if (!fs.existsSync(h.location.slice(5))) { await client.query(`SELECT coexistence.storage_remove($1,$2)`, [h.source, h.source_ref]); report.removed++; }
        }
      }
      for (const [key, w] of want) {
        if (!haveKeys.has(key)) {
          await client.query(`SELECT coexistence.storage_upsert($1,$2,$3,$4,$5,$6,$7)`, [businessId, w.source, w.ref, w.filename, w.mime, w.size, w.location]);
          report.added++;
        }
      }
      report.after = await sum();
      await client.query(`UPDATE coexistence.businesses SET storage_reconciled_at = NOW() WHERE id = $1`, [businessId]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    // Bytes in media_objects that no Media Library row references (e.g. an upload that failed half-way).
    const { rows: [o] } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM coexistence.media_objects mo
        WHERE mo.object_key LIKE 'library/%'
          AND NOT EXISTS (SELECT 1 FROM coexistence.media_library ml WHERE ml.storage_key = mo.object_key)`);
    report.orphanObjects = o.n;
    return report;
  });
}

function fmt(bytes) {
  const b = Number(bytes) || 0;
  if (b >= GB) return `${(b / GB).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

module.exports = {
  GB, DEFAULT_LIMIT_BYTES, CATEGORIES, SOURCES,
  getUsage, assertCanStore, requireStorageFor, recordFile, removeFile,
  getDashboard, getPlatformOverview, setLimit, reconcile, level, fmt,
};
