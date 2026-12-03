// Database side of marketing message categories: loads the active categories
// (cached briefly per business), tags incoming messages, and re-scans older
// messages after a category is created or edited.
const pool = require('../db');
const { getBusinessId } = require('../tenant');
const { matchCategory } = require('./messageCategories');

const CACHE_MS = 60 * 1000;
const cache = new Map(); // businessId → { at, cats }

async function loadActive(force = false) {
  const bid = getBusinessId() || 0;
  const hit = cache.get(bid);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.cats;
  const { rows } = await pool.query(
    `SELECT id, name, kind, color, match_mode, threshold::float AS threshold, samples, keywords, priority, active, automation_id
       FROM coexistence.message_categories WHERE active = TRUE`);
  cache.set(bid, { at: Date.now(), cats: rows });
  return rows;
}

function invalidate() { cache.delete(getBusinessId() || 0); }

// Tag one incoming message. Sets record.category_id / category_name so the
// automation engine can start a "Message category" trigger for it.
async function tagMessage(record) {
  if (!record || record.direction !== 'incoming' || !record.message_body) return null;
  const cats = await loadActive();
  if (!cats.length) return null;
  const m = matchCategory(record.message_body, cats);
  if (!m) return null;
  await pool.query(
    `UPDATE coexistence.chat_history SET category_id = $1, category_score = $2 WHERE message_id = $3`,
    [m.id, m.score, record.message_id]);
  const cat = cats.find(c => String(c.id) === String(m.id));
  record.category_id = m.id;
  record.category_name = cat ? cat.name : null;
  record.category_automation_id = cat ? cat.automation_id : null;
  return m;
}

// Re-check incoming text messages from the last `days` days against the
// current categories (after a category is added, edited or deleted).
async function rescan(days = 30) {
  const d = Math.min(365, Math.max(1, parseInt(days, 10) || 30));
  const cats = await loadActive(true);
  const { rows } = await pool.query(
    `SELECT id, message_body, category_id FROM coexistence.chat_history
      WHERE direction = 'incoming' AND message_body IS NOT NULL AND message_body <> ''
        AND timestamp > NOW() - ($1::int * INTERVAL '1 day')
      ORDER BY timestamp DESC LIMIT 50000`, [d]);
  const ids = [], cids = [], scores = [];
  let tagged = 0;
  for (const r of rows) {
    const m = cats.length ? matchCategory(r.message_body, cats) : null;
    const next = m ? Number(m.id) : null;
    if (m) tagged++;
    if ((r.category_id == null ? null : Number(r.category_id)) === next) continue;
    ids.push(r.id); cids.push(next); scores.push(m ? m.score : null);
  }
  for (let i = 0; i < ids.length; i += 5000) {
    await pool.query(
      `UPDATE coexistence.chat_history h SET category_id = u.cid, category_score = u.score
         FROM unnest($1::bigint[], $2::bigint[], $3::real[]) AS u(id, cid, score)
        WHERE h.id = u.id`,
      [ids.slice(i, i + 5000), cids.slice(i, i + 5000), scores.slice(i, i + 5000)]);
  }
  return { checked: rows.length, tagged, changed: ids.length, days: d };
}

module.exports = { loadActive, invalidate, tagMessage, rescan };
