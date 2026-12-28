//   GET /option-status      which of the business's options work now, why not, and what to do
//   GET /whatsapp-billing   Meta's prices, this month's free replies and charges, and the sending limit
const { Router } = require('express');
const { requireAction } = require('../middleware/access');
const { isAdmin } = require('../permissions');
const router = Router();
const wrap = (fn) => async (req, res) => { try { res.json(await fn(req)); } catch (e) { console.error('[option-status]', e.message); res.status(500).json({ error: 'Could not load the status' }); } };
router.get('/option-status', wrap((req) => require('../services/optionStatus').optionStatus(isAdmin(req.user) ? null : req.business.features)));
router.get('/whatsapp-billing', requireAction('campaigns.view'), wrap(() => require('../services/metaBilling').billing()));
module.exports = { router };
