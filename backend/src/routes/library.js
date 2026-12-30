// Ready-made automations and message templates.
const { Router } = require('express');
const pool = require('../db');
const { requireAction } = require('../middleware/access');
const { LIBRARY, build, headers } = require('../library/automations');
const { TEMPLATES } = require('../library/templates');
const { validateWorkflow } = require('../engine/extraNodes');

const router = Router();
const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error('[library]', e.message); res.status(500).json({ error: 'Could not do that. Please try again.' }); }
};

router.get('/automation-library', requireAction(['automations.view', 'automations.edit']), (req, res) => res.json({
  items: LIBRARY.map(i => ({ key: i.key, name: i.name, group: i.group, description: i.description, keyword: i.keyword || null, startsText: i.startsText || null, columns: headers(i) })),
}));

// Always a draft: the team checks the wording, then turns it on.
router.post('/automation-library', requireAction('automations.edit'), wrap(async (req, res) => {
  const { key, name, keyword, sheet } = req.body || {};
  const item = LIBRARY.find(i => i.key === key);
  if (!item) return res.status(404).json({ error: 'This ready-made flow does not exist' });
  if (sheet) {
    const { rows } = await pool.query('SELECT 1 FROM coexistence.google_oauth_credentials WHERE id = $1', [parseInt(sheet.googleAccountId, 10) || 0]).catch(() => ({ rows: [] }));
    if (!rows[0] || !sheet.spreadsheetId || !sheet.sheetName) return res.status(400).json({ error: 'Choose the Google account, spreadsheet and tab' });
  }
  const { rows: tags } = await pool.query('SELECT name FROM coexistence.tags');
  const config = build(item, { keyword: String(keyword || '').trim().slice(0, 300), sheet, tags: tags.map(t => t.name) });
  const { rows } = await pool.query(
    `INSERT INTO coexistence.chatbots (name, description, status, trigger_type, config) VALUES ($1,$2,'draft',$4,$3) RETURNING *`,
    [String(name || item.name).trim().slice(0, 200) || item.name, item.description, JSON.stringify(config), item.start || 'keyword']);
  await pool.query(`INSERT INTO coexistence.automation_versions (automation_id, version, config, note, saved_by) VALUES ($1,1,$2,'Created',(SELECT id FROM coexistence.forgecrm_users WHERE id = $3)) ON CONFLICT DO NOTHING`,
    [rows[0].id, JSON.stringify(config), req.user && req.user.id]);
  return res.status(201).json({ ...rows[0], validation: validateWorkflow(config, { automationId: rows[0].id }) });
}));

router.get('/template-library', requireAction(['campaigns.create', 'settings.edit']), (req, res) => res.json({
  items: TEMPLATES.map(({ key, title, category, body, buttons, samples }) => ({ key, title, category, buttons: buttons.map(b => b.text),
    preview: body.replace(/\{\{(\d+)\}\}/g, (m, n) => samples[n] || m) })),
}));

router.post('/template-library', requireAction(['campaigns.create', 'settings.edit']), wrap(async (req, res) => {
  const { keys, whatsappAccountId, language = 'en' } = req.body || {};
  const chosen = TEMPLATES.filter(t => Array.isArray(keys) && keys.includes(t.key));
  if (!chosen.length) return res.status(400).json({ error: 'Choose at least one template' });
  const { rows: acc } = await pool.query('SELECT id FROM coexistence.whatsapp_accounts WHERE id = $1 AND is_active', [parseInt(whatsappAccountId, 10) || 0]);
  if (!acc[0]) return res.status(400).json({ error: 'Choose the WhatsApp number' });
  const added = []; const skipped = [];
  for (const t of chosen) (await addTemplate(t, acc[0].id, language) ? added : skipped).push(t.title);
  return res.status(201).json({ added, skipped });
}));

/** Add one ready-made template as a draft. false = this number already has it. */
async function addTemplate(t, accountId, language = 'en') {
  const { rows } = await pool.query(
      `INSERT INTO coexistence.message_templates (name, category, language, header_type, body, footer, buttons, samples, security_recommendation, code_expiry_minutes, allow_category_change, status, whatsapp_account_id, template_group_key)
       SELECT $1::text,$2,$3::text,'NONE',$4,$5,$6::jsonb,$7::jsonb,$8::boolean,$9::int,TRUE,'DRAFT',$10::bigint,$1::text
        WHERE NOT EXISTS (SELECT 1 FROM coexistence.message_templates WHERE whatsapp_account_id = $10::bigint AND lower(name) = $1::text AND language = $3::text) RETURNING id`,
      [t.key, t.category, String(language).slice(0, 10), t.body, t.footer, JSON.stringify(t.buttons), JSON.stringify(t.samples), !!t.security_recommendation, t.code_expiry_minutes || null, accountId]);
  return !!rows[0];
}

module.exports = { router, addTemplate };
