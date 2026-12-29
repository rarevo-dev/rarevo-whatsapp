// What can the signed-in user do in the CURRENT business?  (X-Business-Id selects the business.)
// The UI uses this to hide actions the backend would refuse anyway. It is a convenience only —
// every action is still enforced server-side by requireAction().
const { Router } = require('express');
const { isAdmin, ACTIONS } = require('../permissions');

const { visibleFeatures, approved } = require('../features');
const router = Router();

router.get('/me/permissions', async (req, res) => {
  const admin = isAdmin(req.user);
  const ok = approved(req.business?.features, 'shop');
  res.json({
    businessId: req.business?.id ? Number(req.business.id) : null,
    role: admin ? 'platform_admin' : req.businessRole,
    actions: admin ? ACTIONS : [...(req.businessActions || [])],
    // Options approved for this business; null = no limit (see features.js).
    features: admin ? null : visibleFeatures(req.business?.features),
    // Shop opens in the menu only when the Super Admin approved it and the business switched it on.
    shop: { approved: ok, on: ok && !!(await require('../services/shop').connection())?.enabled },
  });
});

module.exports = { router };
