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

module.exports = { stampTags, withTag, applyTag };
