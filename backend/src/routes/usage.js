// Message usage for the business Storage & usage page.
//   GET /usage/messages → { daily:{limit,used,pct}, monthly:{...}, warnPcts, series:[{day, sent}] (30 days) }
const express = require('express');
const { requireAction } = require('../middleware/access');
const { getBusinessId } = require('../tenant');
const { messageUsage } = require('../services/usageAlerts');
const router = express.Router();
router.get('/usage/messages', requireAction(['usage.view', 'settings.view', 'dashboard.view']), async (req, res) => {
  try { res.json(await messageUsage(getBusinessId(), Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 30)))); }
  catch (e) { console.error('[usage] messages:', e.message); res.status(500).json({ error: 'Could not load message usage' }); }
});
module.exports = { router };
