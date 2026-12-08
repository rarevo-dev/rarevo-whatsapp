// Contact categories (a contact holds at most one tag per category).
// Each tag entry on a contact keeps `addedAt`: when the contact got it.
//   stampTags(prev, next)  keep the old date for tags the contact already had, stamp new ones now
//   withTag(prev, tag)     add/replace the tag for its category (one tag per category), stamped
//   applyTag(db, wa, contact, tag)  save it on the contact (creates the contact row if needed)

function stampTags(prev, next) {
  const before = new Map((Array.isArray(prev) ? prev : []).filter(Boolean).map(t => [String(t.id), t]));
  const now = new Date().toISOString();
  return (Array.isArray(next) ? next : []).filter(Boolean).map(t => {
    const old = before.get(String(t.id));
    // Kept tag: keep its date (older entries may have none). New tag: stamp it now.
    return { ...t, addedAt: old ? (old.addedAt || null) : now };
  });
}

function withTag(prev, tag) {
  const list = (Array.isArray(prev) ? prev : []).filter(Boolean);
  if (list.some(t => String(t.id) === String(tag.id))) return { tags: list, changed: false };
  const entry = { id: tag.id, name: tag.name, color: tag.color, category_id: tag.category_id, addedAt: new Date().toISOString() };
  return { tags: [...list.filter(t => String(t.category_id) !== String(tag.category_id)), entry], changed: true };
}

async function applyTag(db, waNumber, contactNumber, tag) {
  const { rows } = await db.query(
    'SELECT tags FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2', [waNumber, contactNumber]);
  const { tags, changed } = withTag(rows[0] && rows[0].tags, tag);
  if (!changed) return { tags, changed };
  await db.query(
    `INSERT INTO coexistence.contacts (wa_number, contact_number, tags, updated_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (wa_number, contact_number) DO UPDATE SET tags = EXCLUDED.tags, updated_at = NOW()`,
    [waNumber, contactNumber, JSON.stringify(tags)]);
  return { tags, changed };
}

// Auto-set categories from what the customer wrote or the button they tapped.
// Only tags marked "auto-set" (Settings → Tags) are used, and a category the
// contact already has is never overwritten — the team's choice stays.
async function autoTagFromMessage(db, record) {
  const body = String(record.message_body || '').trim();
  if (!body || !record.wa_number || !record.contact_number) return [];
  const { rows: tags } = await db.query(
    `SELECT t.id, t.name, t.color, t.category_id, t.keywords, c.name AS category_name
       FROM coexistence.tags t LEFT JOIN coexistence.categories c ON c.id = t.category_id
      WHERE t.auto_apply = TRUE`);
  if (!tags.length) return [];
  const { rows } = await db.query(
    'SELECT tags FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2', [record.wa_number, record.contact_number]);
  const current = (rows[0] && rows[0].tags) || [];
  const haveCats = new Set(current.map(t => String(t && t.category_id)));
  const { suggestTags } = require('../routes/categories');
  const picks = suggestTags(tags, [body], current).filter(s => !haveCats.has(String(s.category_id)));
  const applied = [];
  for (const p of picks) {
    if ((await applyTag(db, record.wa_number, record.contact_number, p)).changed) applied.push(p.name);
  }
  return applied;
}

module.exports = { stampTags, withTag, applyTag, autoTagFromMessage };
