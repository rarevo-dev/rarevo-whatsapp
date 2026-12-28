// Marketing page API: repeated-message detection, message categories, Meta ads
// (with your own names) and the customer number list.
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { requireAction } = require('../middleware/access');
const { detectFormats, matchCategory } = require('../services/messageCategories');
const store = require('../services/categoryStore');
const { safeCell } = require('../util/spreadsheet');

const VIEW = requireAction(['automations.view', 'campaigns.view']);
const EDIT = requireAction(['automations.edit']);
const EXPORT = requireAction(['customers.export']);

const days = (v, d = 30) => Math.min(365, Math.max(1, parseInt(v, 10) || d));
const KINDS = ['marketing', 'enquiry', 'support', 'customer', 'other'];
const MODES = ['similar', 'exact', 'keywords'];
const list = (v, max, len) => (Array.isArray(v) ? v : String(v || '').split(/\n|,/))
  .map(x => String(x).trim().slice(0, len)).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).slice(0, max);

function cleanCategory(b, partial = false) {
  const o = {};
  if (!partial || b.name !== undefined) {
    o.name = String(b.name || '').trim().slice(0, 80);
    if (!o.name) throw Object.assign(new Error('Give the category a name'), { status: 400 });
  }
  if (!partial || b.kind !== undefined) o.kind = KINDS.includes(b.kind) ? b.kind : 'marketing';
  if (!partial || b.color !== undefined) o.color = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#2563eb';
  if (!partial || b.match_mode !== undefined) o.match_mode = MODES.includes(b.match_mode) ? b.match_mode : 'similar';
  if (!partial || b.threshold !== undefined) { const t = Number(b.threshold); o.threshold = Number.isFinite(t) ? Math.min(1, Math.max(0.5, t)) : 0.8; }
  if (!partial || b.samples !== undefined) o.samples = list(b.samples, 50, 1000);
  if (!partial || b.keywords !== undefined) o.keywords = list(b.keywords, 50, 80);
  if (!partial || b.priority !== undefined) o.priority = Math.min(100, Math.max(-100, parseInt(b.priority, 10) || 0));
  if (!partial || b.active !== undefined) o.active = b.active !== false;
  if (!partial || b.automation_id !== undefined) o.automation_id = b.automation_id ? parseInt(b.automation_id, 10) || null : null;
  if (!partial || b.notes !== undefined) o.notes = b.notes ? String(b.notes).slice(0, 500) : null;
  const mode = o.match_mode, s = o.samples, k = o.keywords;
  if (!partial && mode !== 'keywords' && !s.length && !k.length) throw Object.assign(new Error('Add at least one example message or keyword'), { status: 400 });
  if (!partial && mode === 'keywords' && !k.length) throw Object.assign(new Error('Add at least one keyword'), { status: 400 });
  return o;
}
const fail = (res, err, what) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.code === '23505') return res.status(409).json({ error: 'A category with this name already exists' });
  if (err.code === '23503') return res.status(400).json({ error: 'That automation no longer exists' });
  console.error(`[marketing] ${what}:`, err.message);
  res.status(500).json({ error: `Could not ${what}` });
};

// ── Overview numbers for the page header ─────────────────────────────────
router.get('/marketing/summary', VIEW, async (req, res) => {
  try {
    const d = days(req.query.days);
    const { rows: [s] } = await pool.query(
      `SELECT COUNT(*)::int AS messages,
              COUNT(DISTINCT contact_number)::int AS contacts,
              COUNT(*) FILTER (WHERE category_id IS NOT NULL)::int AS categorised,
              COUNT(DISTINCT contact_number) FILTER (WHERE category_id IS NOT NULL)::int AS categorised_contacts
         FROM coexistence.chat_history
        WHERE direction = 'incoming' AND message_type NOT IN ('status','reaction')
          AND timestamp > NOW() - ($1::int * INTERVAL '1 day')`, [d]);
    const { rows: [a] } = await pool.query(
      `SELECT COUNT(DISTINCT contact_number)::int AS ad_contacts, COUNT(DISTINCT source_id)::int AS ads
         FROM coexistence.ad_referrals WHERE created_at > NOW() - ($1::int * INTERVAL '1 day')`, [d]);
    const { rows: [c] } = await pool.query(`SELECT COUNT(*)::int AS categories FROM coexistence.message_categories WHERE active`);
    res.json({ days: d, ...s, ...a, ...c });
  } catch (err) { fail(res, err, 'load the summary'); }
});

// ── Repeated messages (auto-detected formats) ────────────────────────────
router.get('/marketing/formats', VIEW, async (req, res) => {
  try {
    const d = days(req.query.days);
    const min = Math.min(100, Math.max(2, parseInt(req.query.min, 10) || 3));
    const th = Math.min(1, Math.max(0.5, Number(req.query.threshold) || 0.8));
    const { rows } = await pool.query(
      `SELECT h.message_body AS text, h.contact_number AS contact, h.timestamp AS at, (r.message_id IS NOT NULL) AS from_ad
         FROM coexistence.chat_history h
         LEFT JOIN coexistence.ad_referrals r ON r.message_id = h.message_id
        WHERE h.direction = 'incoming' AND h.message_type = 'text' AND h.message_body IS NOT NULL
          AND h.timestamp > NOW() - ($1::int * INTERVAL '1 day')
        ORDER BY h.timestamp DESC LIMIT 20000`, [d]);
    const formats = detectFormats(rows.map(r => ({ text: r.text, contact: r.contact, at: r.at, fromAd: r.from_ad })), { minContacts: min, threshold: th });
    const cats = await store.loadActive(true);
    for (const f of formats) {
      const m = matchCategory(f.sample, cats);
      const c = m && cats.find(x => String(x.id) === String(m.id));
      f.category = c ? { id: c.id, name: c.name, color: c.color } : null;
    }
    res.json({ days: d, scanned: rows.length, formats });
  } catch (err) { fail(res, err, 'find repeated messages'); }
});

// ── Categories ───────────────────────────────────────────────────────────
router.get('/marketing/categories', VIEW, async (req, res) => {
  try {
    const d = days(req.query.days);
    const { rows } = await pool.query(
      `SELECT mc.id, mc.name, mc.kind, mc.color, mc.match_mode, mc.threshold::float AS threshold, mc.samples, mc.keywords,
              mc.priority, mc.active, mc.automation_id, mc.notes, mc.created_at, mc.updated_at,
              a.name AS automation_name, a.status AS automation_status,
              COALESCE(s.messages, 0) AS messages, COALESCE(s.contacts, 0) AS contacts, s.last_at
         FROM coexistence.message_categories mc
         LEFT JOIN coexistence.chatbots a ON a.id = mc.automation_id
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS messages, COUNT(DISTINCT h.contact_number)::int AS contacts, MAX(h.timestamp) AS last_at
             FROM coexistence.chat_history h
            WHERE h.category_id = mc.id AND h.timestamp > NOW() - ($1::int * INTERVAL '1 day')) s ON TRUE
        ORDER BY mc.active DESC, mc.priority DESC, lower(mc.name)`, [d]);
    res.json({ days: d, categories: rows });
  } catch (err) { fail(res, err, 'load categories'); }
});

router.post('/marketing/categories', EDIT, async (req, res) => {
  try {
    const c = cleanCategory(req.body || {});
    const { rows: [row] } = await pool.query(
      `INSERT INTO coexistence.message_categories
         (name, kind, color, match_mode, threshold, samples, keywords, priority, active, automation_id, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [c.name, c.kind, c.color, c.match_mode, c.threshold, c.samples, c.keywords, c.priority, c.active, c.automation_id, c.notes, req.user?.id || null]);
    store.invalidate();
    const scan = await store.rescan(req.body.apply_days || 30);
    res.status(201).json({ id: row.id, scan });
  } catch (err) { fail(res, err, 'save the category'); }
});

router.put('/marketing/categories/:id', EDIT, async (req, res) => {
  try {
    const c = cleanCategory(req.body || {}, true);
    const keys = Object.keys(c);
    if (!keys.length) return res.status(400).json({ error: 'Nothing to change' });
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    const { rowCount } = await pool.query(
      `UPDATE coexistence.message_categories SET ${sets}, updated_at = NOW() WHERE id = $1`,
      [req.params.id, ...keys.map(k => c[k])]);
    if (!rowCount) return res.status(404).json({ error: 'Category not found' });
    store.invalidate();
    const scan = await store.rescan(req.body.apply_days || 30);
    res.json({ ok: true, scan });
  } catch (err) { fail(res, err, 'save the category'); }
});

router.delete('/marketing/categories/:id', EDIT, async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM coexistence.message_categories WHERE id = $1`, [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Category not found' });
    store.invalidate();
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'delete the category'); }
});

router.post('/marketing/categories/rescan', EDIT, async (req, res) => {
  try { store.invalidate(); res.json(await store.rescan((req.body || {}).days || 30)); }
  catch (err) { fail(res, err, 're-check messages'); }
});

// Test a message against the saved categories (the "Try a message" box).
router.post('/marketing/categories/test', VIEW, async (req, res) => {
  try {
    const cats = await store.loadActive(true);
    const m = matchCategory(String((req.body || {}).text || ''), cats);
    const c = m && cats.find(x => String(x.id) === String(m.id));
    res.json({ match: m ? { ...m, name: c && c.name, color: c && c.color } : null });
  } catch (err) { fail(res, err, 'test the message'); }
});

// Customers whose messages fell in a category.
router.get('/marketing/categories/:id/contacts', VIEW, async (req, res) => {
  try {
    const d = days(req.query.days);
    const { rows } = await pool.query(
      `SELECT h.contact_number, MAX(h.wa_number) AS wa_number, COUNT(*)::int AS messages,
              MIN(h.timestamp) AS first_at, MAX(h.timestamp) AS last_at,
              (ARRAY_AGG(h.message_body ORDER BY h.timestamp DESC))[1] AS last_text,
              (SELECT COALESCE(c.name, c.profile_name) FROM coexistence.contacts c
                WHERE c.contact_number = h.contact_number ORDER BY c.updated_at DESC LIMIT 1) AS name
         FROM coexistence.chat_history h
        WHERE h.category_id = $1 AND h.timestamp > NOW() - ($2::int * INTERVAL '1 day')
        GROUP BY h.contact_number ORDER BY MAX(h.timestamp) DESC LIMIT 1000`, [req.params.id, d]);
    res.json({ days: d, contacts: rows });
  } catch (err) { fail(res, err, 'load customers'); }
});

// ── Meta ads (Click-to-WhatsApp) with your own names ─────────────────────
// Give every ad without a category one, from the words in the ad.
router.post('/marketing/ads/sort', EDIT, async (req, res) => {
  try { res.json(await require('../services/adLeads').sortAds()); } catch (err) { fail(res, err, 'sort the ads'); }
});

router.get('/marketing/ads', VIEW, async (req, res) => {
  try {
    const d = days(req.query.days);
    const { rows: ads } = await pool.query(
      `SELECT COALESCE(r.source_id, '') AS ad_id, an.name, an.campaign, an.notes,
              t.id AS tag_id, t.name AS tag_name, t.color AS tag_color, COALESCE(ac.auto, FALSE) AS tag_auto, (ac.ad_id IS NULL) AS unsorted,
              MAX(r.headline) AS headline, MAX(r.body) AS body, MAX(r.source_url) AS url,
              MAX(r.source_type) AS source_type, MAX(r.media_type) AS media_type,
              COUNT(*)::int AS messages, COUNT(DISTINCT r.contact_number)::int AS contacts,
              MIN(r.created_at) AS first_at, MAX(r.created_at) AS last_at,
              (ARRAY_AGG(r.message_body ORDER BY r.created_at DESC) FILTER (WHERE r.message_body IS NOT NULL))[1] AS sample_text
         FROM coexistence.ad_referrals r
         LEFT JOIN coexistence.ad_names an ON an.source_id = r.source_id
         LEFT JOIN coexistence.ad_categories ac ON ac.ad_id = r.source_id
         LEFT JOIN coexistence.tags t ON t.id = ac.tag_id
        WHERE r.created_at > NOW() - ($1::int * INTERVAL '1 day')
        GROUP BY 1, an.name, an.campaign, an.notes, t.id, t.name, t.color, ac.auto, ac.ad_id ORDER BY contacts DESC LIMIT 200`, [d]);
    const { rows: [tot] } = await pool.query(
      `SELECT COUNT(*)::int AS messages, COUNT(DISTINCT contact_number)::int AS contacts
         FROM coexistence.ad_referrals WHERE created_at > NOW() - ($1::int * INTERVAL '1 day')`, [d]);
    res.json({ days: d, totals: tot, ads });
  } catch (err) { fail(res, err, 'load ads'); }
});

router.put('/marketing/ads/:adId', EDIT, async (req, res) => {
  try {
    const adId = String(req.params.adId || '').trim().slice(0, 64);
    const name = String((req.body || {}).name || '').trim().slice(0, 120);
    if (!adId) return res.status(400).json({ error: 'Missing ad ID' });
    if (!name) { await pool.query(`DELETE FROM coexistence.ad_names WHERE source_id = $1`, [adId]); return res.json({ ok: true, cleared: true }); }
    await pool.query(
      `INSERT INTO coexistence.ad_names (source_id, name, campaign, notes) VALUES ($1,$2,$3,$4)
       ON CONFLICT (business_id, source_id) DO UPDATE SET name = EXCLUDED.name, campaign = EXCLUDED.campaign, notes = EXCLUDED.notes, updated_at = NOW()`,
      [adId, name, String(req.body.campaign || '').trim().slice(0, 120) || null, String(req.body.notes || '').trim().slice(0, 500) || null]);
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'save the ad name'); }
});

// ── Numbers: every customer who chatted, with message counts per chat ────
function numbersQuery(q) {
  const d = q.days === 'all' ? 0 : days(q.days, 90);
  const search = String(q.q || '').trim().slice(0, 60);
  const source = String(q.source || 'all').slice(0, 80);
  const minMsgs = Math.min(10000, Math.max(0, parseInt(q.min, 10) || 0));
  const sort = { last: 'a.last_at DESC', first: 'a.first_at ASC', most: 'a.total DESC, a.last_at DESC', in: 'a.msgs_in DESC, a.last_at DESC' }[q.sort] || 'a.last_at DESC';
  const sql = `
    WITH agg AS (
      SELECT h.contact_number, MAX(h.wa_number) AS wa_number,
             COUNT(*) FILTER (WHERE h.direction = 'incoming')::int AS msgs_in,
             COUNT(*) FILTER (WHERE h.direction = 'outgoing')::int AS msgs_out,
             COUNT(*)::int AS total,
             MIN(h.timestamp) AS first_at, MAX(h.timestamp) AS last_at,
             (ARRAY_AGG(h.category_id ORDER BY h.timestamp DESC) FILTER (WHERE h.category_id IS NOT NULL))[1] AS category_id
        FROM coexistence.chat_history h
       WHERE h.message_type NOT IN ('status', 'reaction')
         AND ($1::int = 0 OR h.timestamp > NOW() - ($1::int * INTERVAL '1 day'))
       GROUP BY h.contact_number
    )
    SELECT a.contact_number, a.wa_number, a.msgs_in, a.msgs_out, a.total, a.first_at, a.last_at,
           ct.name, ar.ad_id, an.name AS ad_name, a.category_id, mc.name AS category_name, mc.color AS category_color,
           COUNT(*) OVER()::int AS total_rows
      FROM agg a
      LEFT JOIN LATERAL (SELECT COALESCE(c.name, c.profile_name) AS name FROM coexistence.contacts c
                          WHERE c.contact_number = a.contact_number ORDER BY c.updated_at DESC LIMIT 1) ct ON TRUE
      LEFT JOIN LATERAL (SELECT r.source_id AS ad_id FROM coexistence.ad_referrals r
                          WHERE r.contact_number = a.contact_number ORDER BY r.created_at LIMIT 1) ar ON TRUE
      LEFT JOIN coexistence.ad_names an ON an.source_id = ar.ad_id
      LEFT JOIN coexistence.message_categories mc ON mc.id = a.category_id
     WHERE ($2 = '' OR a.contact_number ILIKE '%' || $2 || '%' OR COALESCE(ct.name, '') ILIKE '%' || $2 || '%')
       AND ($3 = 'all'
            OR ($3 = 'ad' AND ar.ad_id IS NOT NULL)
            OR ($3 = 'organic' AND ar.ad_id IS NULL)
            OR ($3 = 'categorised' AND a.category_id IS NOT NULL)
            OR ($3 = 'uncategorised' AND a.category_id IS NULL)
            OR ($3 LIKE 'cat:%' AND a.category_id::text = substr($3, 5))
            OR ($3 LIKE 'ad:%' AND ar.ad_id = substr($3, 4)))
       AND a.msgs_in >= $4
     ORDER BY ${sort}`;
  return { sql, params: [d, search, source, minMsgs], d };
}

router.get('/marketing/numbers', VIEW, async (req, res) => {
  try {
    const { sql, params, d } = numbersQuery(req.query);
    const limit = Math.min(500, Math.max(10, parseInt(req.query.limit, 10) || 100));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const { rows } = await pool.query(`${sql} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    let total = rows[0] ? rows[0].total_rows : 0;
    if (!rows.length && page > 1) { const { rows: one } = await pool.query(`${sql} LIMIT 1`, params); total = one[0] ? one[0].total_rows : 0; }
    res.json({ days: d || 'all', page, limit, total, numbers: rows.map(({ total_rows, ...r }) => r) });
  } catch (err) { fail(res, err, 'load numbers'); }
});

// CSV of numbers only (no chat text). ?cols=basic → just the numbers.
router.get('/marketing/numbers.csv', EXPORT, async (req, res) => {
  try {
    const { sql, params } = numbersQuery(req.query);
    const { rows } = await pool.query(`${sql} LIMIT 200000`, params);
    const basic = req.query.cols === 'basic';
    const q = v => { const s = String(safeCell(v == null ? '' : v)); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = basic ? ['WhatsApp Number'] : ['WhatsApp Number', 'Name', 'Messages from customer', 'Messages sent', 'Total messages', 'First message', 'Last message', 'Came from ad', 'Category'];
    const lines = rows.map(r => basic ? [q('+' + String(r.contact_number).replace(/^\+/, ''))].join(',') : [
      '+' + String(r.contact_number).replace(/^\+/, ''), r.name, r.msgs_in, r.msgs_out, r.total,
      r.first_at ? new Date(r.first_at).toISOString() : '', r.last_at ? new Date(r.last_at).toISOString() : '',
      r.ad_id ? (r.ad_name || r.ad_id) : '', r.category_name || ''].map(q).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="whatsapp-numbers-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send('﻿' + head.join(',') + '\r\n' + lines.join('\r\n') + (lines.length ? '\r\n' : ''));
  } catch (err) { fail(res, err, 'export numbers'); }
});

module.exports = { router, cleanCategory, numbersQuery };
