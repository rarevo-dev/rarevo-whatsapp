// Marketing message categories.
//
// 1. detectFormats(): finds messages that many different customers send in the
//    same (or nearly the same) words — the pre-filled text of an ad, an
//    Instagram bio link, a QR code or a website button. Each group is offered to
//    the admin as a possible category.
// 2. matchCategory(): decides which saved category an incoming message belongs
//    to, using the category's sample messages (similar wording) and/or keywords.
//
// Pure functions only (no database) so they can be unit-tested.

const MAX_TEXT = 1000;

// Lower-case, drop accents/emoji/punctuation, replace links and long numbers
// with placeholders so "Hi! I want the price 😊" and "hi i want the price" match.
function normalize(text) {
  return String(text || '')
    .slice(0, MAX_TEXT)
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/https?:\/\/\S+|www\.\S+/g, ' url ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\d{6,}/g, ' num ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(text) {
  return new Set(normalize(text).split(' ').filter(w => w.length > 1));
}

// Share of words in common, measured against the LONGER message, so a short
// "hi" never looks like a long pre-filled message.
function similarity(a, b) {
  const A = a instanceof Set ? a : tokens(a);
  const B = b instanceof Set ? b : tokens(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.max(A.size, B.size);
}

const clampThreshold = t => {
  const n = Number(t);
  return Number.isFinite(n) ? Math.min(1, Math.max(0.5, n)) : 0.8;
};

// Keyword hit on whole words (or a phrase), after normalising both sides.
function keywordHit(norm, kw) {
  const k = normalize(kw);
  if (!k) return false;
  return (' ' + norm + ' ').includes(' ' + k + ' ');
}

/**
 * Which category does this message belong to?
 * cats: [{ id, active, match_mode: 'similar'|'exact'|'keywords', threshold, samples:[], keywords:[], priority }]
 * Returns { id, score, by } or null.
 */
function matchCategory(text, cats) {
  const norm = normalize(text);
  if (!norm) return null;
  const T = tokens(text);
  let best = null;
  for (const c of cats || []) {
    if (!c || c.active === false) continue;
    let score = 0, by = '';
    for (const kw of c.keywords || []) if (keywordHit(norm, kw)) { score = 1; by = 'keyword'; break; }
    if (!score && c.match_mode !== 'keywords') {
      const th = clampThreshold(c.threshold);
      for (const s of c.samples || []) {
        if (c.match_mode === 'exact') { if (normalize(s) === norm) { score = 1; by = 'exact'; break; } continue; }
        const sim = similarity(T, tokens(s));
        if (sim >= th && sim > score) { score = sim; by = 'similar'; }
      }
    }
    if (score > 0) {
      const pr = Number(c.priority) || 0;
      if (!best || score > best.score || (score === best.score && pr > best.priority)) best = { id: c.id, score, by, priority: pr };
    }
  }
  return best ? { id: best.id, score: Math.round(best.score * 100) / 100, by: best.by } : null;
}

/**
 * Group incoming messages that are worded (almost) the same.
 * rows: [{ text, contact, at, fromAd }]
 * Only messages with 3+ words are considered (so "ok", "yes", "hi" are ignored).
 */
function detectFormats(rows, { minContacts = 3, threshold = 0.8, limit = 50 } = {}) {
  const th = clampThreshold(threshold);
  // 1. exact (normalised) buckets
  const byNorm = new Map();
  for (const r of rows || []) {
    const norm = normalize(r.text);
    if (norm.split(' ').filter(w => w.length > 1).length < 3) continue;
    let b = byNorm.get(norm);
    if (!b) byNorm.set(norm, b = { norm, raw: new Map(), contacts: new Set(), messages: 0, fromAd: 0, first: null, last: null });
    b.raw.set(r.text, (b.raw.get(r.text) || 0) + 1);
    if (r.contact) b.contacts.add(r.contact);
    b.messages++;
    if (r.fromAd) b.fromAd++;
    const at = r.at ? new Date(r.at).getTime() : null;
    if (at) { b.first = b.first == null ? at : Math.min(b.first, at); b.last = b.last == null ? at : Math.max(b.last, at); }
  }
  // 2. merge similar buckets into groups (most-sent wording first = the group's sample)
  const buckets = [...byNorm.values()].sort((a, b) => b.contacts.size - a.contacts.size || b.messages - a.messages).slice(0, 3000);
  const groups = [];
  for (const b of buckets) {
    const T = tokens(b.norm);
    const g = groups.find(x => similarity(T, x.tok) >= th);
    if (!g) { groups.push({ tok: T, buckets: [b] }); continue; }
    g.buckets.push(b);
  }
  const out = [];
  for (const g of groups) {
    const contacts = new Set(), raw = new Map();
    let messages = 0, fromAd = 0, first = null, last = null;
    for (const b of g.buckets) {
      b.contacts.forEach(c => contacts.add(c));
      b.raw.forEach((n, t) => raw.set(t, (raw.get(t) || 0) + n));
      messages += b.messages; fromAd += b.fromAd;
      if (b.first != null) first = first == null ? b.first : Math.min(first, b.first);
      if (b.last != null) last = last == null ? b.last : Math.max(last, b.last);
    }
    if (contacts.size < minContacts) continue;
    const variants = [...raw.entries()].sort((a, b) => b[1] - a[1]);
    out.push({
      key: g.buckets[0].norm,
      sample: variants[0][0],
      variants: variants.slice(0, 8).map(([text, count]) => ({ text, count })),
      variantCount: variants.length,
      contacts: contacts.size,
      messages,
      fromAd,
      first: first ? new Date(first).toISOString() : null,
      last: last ? new Date(last).toISOString() : null,
    });
  }
  out.sort((a, b) => b.contacts - a.contacts || b.messages - a.messages);
  return out.slice(0, limit);
}

module.exports = { normalize, tokens, similarity, matchCategory, detectFormats, keywordHit };
