const { Router } = require('express');
const pool = require('../db');
const { requirePermission, requireAction } = require('../middleware/access');

const router = Router();

// Helper to generate IDs
function genId(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

/* ------------------------------------------------------------------ */
/*  Categories                                                         */
/* ------------------------------------------------------------------ */

// GET /api/categories
router.get('/categories', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, name, description, created_at, updated_at FROM coexistence.categories ORDER BY name ASC'
    );
    res.json(rows);
  } catch (err) {
    console.error('[categories] GET /categories error:', err.message);
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

// POST /api/categories
router.post('/categories', requireAction('settings.edit'), async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const id = genId('cat');
    const { rows } = await pool.query(
      `INSERT INTO coexistence.categories (id, name, description)
       VALUES ($1, $2, $3)
       RETURNING id, name, description, created_at, updated_at`,
      [id, name.trim(), (description || '').trim()]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('[categories] POST /categories error:', err.message);
    res.status(500).json({ error: 'Failed to create category' });
  }
});

// PUT /api/categories/:id
router.put('/categories/:id', requireAction('settings.edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const { rows } = await pool.query(
      `UPDATE coexistence.categories
       SET name = $1, description = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, name, description, created_at, updated_at`,
      [name.trim(), (description || '').trim(), id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Category not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[categories] PUT /categories/:id error:', err.message);
    res.status(500).json({ error: 'Failed to update category' });
  }
});

// DELETE /api/categories/:id
router.delete('/categories/:id', requireAction('settings.edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const { rowCount } = await pool.query(
      'DELETE FROM coexistence.categories WHERE id = $1',
      [id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Category not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[categories] DELETE /categories/:id error:', err.message);
    res.status(500).json({ error: 'Failed to delete category' });
  }
});

/* ------------------------------------------------------------------ */
/*  Tags                                                               */
/* ------------------------------------------------------------------ */

// Keywords: a list or a comma-separated string → lowercased, trimmed, unique. null = not sent.
function cleanKeywords(raw) {
  if (raw == null) return null;
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,\n]/);
  return [...new Set(list.map(k => String(k || '').trim().toLowerCase()).filter(Boolean))].slice(0, 50);
}

// Which category tags this chat looks like, from the customer's recent messages.
// A tag matches when a message has one of its keywords (or the tag's own name) as a word.
function suggestTags(tags, messages, current) {
  const have = new Set((current || []).map(t => String(t && t.id)));
  const text = messages.map(m => String(m || '').toLowerCase());
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out = [];
  for (const t of tags) {
    if (have.has(String(t.id))) continue;
    const words = [...new Set([...(t.keywords || []), String(t.name || '').toLowerCase()].map(w => String(w).trim()).filter(Boolean))];
    let hits = 0; const matched = new Set();
    for (const w of words) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}($|[^\\p{L}\\p{N}])`, 'iu');
      for (const m of text) if (re.test(m)) { hits++; matched.add(w); }
    }
    if (hits) out.push({ id: t.id, name: t.name, color: t.color, category_id: t.category_id, category_name: t.category_name, matched: [...matched].slice(0, 5), score: hits });
  }
  // Best per category only (a contact has one tag per category).
  out.sort((a, b) => b.score - a.score);
  const seen = new Set();
  return out.filter(s => (seen.has(s.category_id) ? false : seen.add(s.category_id))).slice(0, 3);
}

// GET /api/tags/suggest?waNumber=&contactNumber=
router.get('/tags/suggest', async (req, res) => {
  try {
    const { waNumber, contactNumber } = req.query;
    if (!waNumber || !contactNumber) return res.status(400).json({ error: 'waNumber and contactNumber required' });
    const { assertContactAccess } = require('../middleware/access');
    if (!(await assertContactAccess(req, res, waNumber, contactNumber))) return;
    const [{ rows: tags }, { rows: msgs }, { rows: c }] = await Promise.all([
      pool.query(`SELECT t.id, t.name, t.color, t.category_id, t.keywords, c.name AS category_name
                    FROM coexistence.tags t LEFT JOIN coexistence.categories c ON c.id = t.category_id`),
      pool.query(`SELECT message_body FROM coexistence.chat_history
                   WHERE wa_number = $1 AND contact_number = $2 AND direction = 'incoming' AND COALESCE(message_body, '') <> ''
                   ORDER BY timestamp DESC LIMIT 30`, [waNumber, contactNumber]),
      pool.query(`SELECT tags FROM coexistence.contacts WHERE wa_number = $1 AND contact_number = $2`, [waNumber, contactNumber]),
    ]);
    res.json({ suggestions: suggestTags(tags, msgs.map(m => m.message_body), c[0] && c[0].tags) });
  } catch (err) {
    console.error('[categories] GET /tags/suggest error:', err.message);
    res.status(500).json({ error: 'Failed to suggest categories' });
  }
});

// GET /api/tags
router.get('/tags', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.name, t.color, t.category_id, t.keywords, t.auto_apply, t.created_at, t.updated_at,
              c.name as category_name
       FROM coexistence.tags t
       LEFT JOIN coexistence.categories c ON c.id = t.category_id
       ORDER BY t.name ASC`
    );
    res.json(rows);
  } catch (err) {
    console.error('[categories] GET /tags error:', err.message);
    res.status(500).json({ error: 'Failed to fetch tags' });
  }
});

// POST /api/tags
router.post('/tags', requireAction(['settings.edit', 'chats.assign']), async (req, res) => {
  try {
    const { name, color, categoryId } = req.body;
    const keywords = cleanKeywords(req.body.keywords);
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    if (!categoryId) {
      return res.status(400).json({ error: 'Category is required' });
    }
    const id = genId('tag');
    const { rows } = await pool.query(
      `INSERT INTO coexistence.tags (id, name, color, category_id, keywords, auto_apply)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, color, category_id, keywords, auto_apply, created_at, updated_at`,
      [id, name.trim(), color || '#dc2626', categoryId, keywords || [], req.body.autoApply === true]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('[categories] POST /tags error:', err.message);
    res.status(500).json({ error: 'Failed to create tag' });
  }
});

// PUT /api/tags/:id
router.put('/tags/:id', requireAction(['settings.edit', 'chats.assign']), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, color, categoryId } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const { rows } = await pool.query(
      `UPDATE coexistence.tags
       SET name = $1, color = $2, category_id = $3, keywords = COALESCE($5, keywords), auto_apply = COALESCE($6, auto_apply), updated_at = NOW()
       WHERE id = $4
       RETURNING id, name, color, category_id, keywords, auto_apply, created_at, updated_at`,
      [name.trim(), color || '#dc2626', categoryId, id, cleanKeywords(req.body.keywords), typeof req.body.autoApply === 'boolean' ? req.body.autoApply : null]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Tag not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error('[categories] PUT /tags/:id error:', err.message);
    res.status(500).json({ error: 'Failed to update tag' });
  }
});

// DELETE /api/tags/:id
router.delete('/tags/:id', requireAction(['settings.edit', 'chats.assign']), async (req, res) => {
  try {
    const { id } = req.params;
    const { rowCount } = await pool.query(
      'DELETE FROM coexistence.tags WHERE id = $1',
      [id]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Tag not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[categories] DELETE /tags/:id error:', err.message);
    res.status(500).json({ error: 'Failed to delete tag' });
  }
});

module.exports = { router, suggestTags, cleanKeywords };
