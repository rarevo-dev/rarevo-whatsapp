// Automations and the team's own chats (services/teamChats.js).
//   GET/PUT /automation-settings  { quietInTeamChats }                    the business's setting
//   GET/PUT /chat-automation      { waNumber, contactNumber, mode }       one chat; mode: 'on' | 'off'
const { Router } = require('express');
const { assertContactAccess, requireAction } = require('../middleware/access');
const T = require('../services/teamChats');
const router = Router();
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error('[team-chats]', e.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); } };

router.get('/automation-settings', requireAction(['automations.view', 'campaigns.view']), wrap(async (req, res) => res.json({ quietInTeamChats: await T.quietSetting(), days: T.TALKING_DAYS })));
router.put('/automation-settings', requireAction('automations.edit'), wrap(async (req, res) => {
  if (typeof req.body?.quietInTeamChats !== 'boolean') return res.status(400).json({ error: 'Choose on or off' });
  await T.setQuiet(req.body.quietInTeamChats);
  return res.json({ quietInTeamChats: await T.quietSetting(), days: T.TALKING_DAYS });
}));

const chat = (from) => ({ wa: String(from?.waNumber || '').replace(/\D/g, ''), contact: String(from?.contactNumber || '').replace(/\D/g, '') });
router.get('/chat-automation', requireAction('chats.view'), wrap(async (req, res) => {
  const { wa, contact } = chat(req.query);
  if (!wa || !contact) return res.status(400).json({ error: 'Choose a chat' });
  if (!(await assertContactAccess(req, res, wa, contact))) return undefined;
  return res.json(await T.automationState(wa, contact));
}));
router.put('/chat-automation', requireAction('chats.reply'), wrap(async (req, res) => {
  const { wa, contact } = chat(req.body);
  if (!wa || !contact || !['on', 'off'].includes(req.body?.mode)) return res.status(400).json({ error: 'Choose a chat, and on or off' });
  if (!(await assertContactAccess(req, res, wa, contact))) return undefined;
  await T.setChatMode(wa, contact, req.body.mode);
  return res.json(await T.automationState(wa, contact));
}));
module.exports = { router };
