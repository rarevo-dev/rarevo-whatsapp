// For every option of a business: does it work now, if not why, and what to do.
//   ok = works (may carry a note)   limited = partly works   setup = something must be set up first   off = does not work
const pool = require('../db');
const { getBusinessId, runAsPlatform } = require('../tenant');
const { FEATURES, featureSet } = require('../features');
const RATES = require('../library/metaRates');

const S = (state, why = null, fix = null, extra = {}) => ({ state, why, fix, page: null, link: null, ...extra });

/** Pure rules, so they can be tested. `f` = the facts gathered below. */
function decide(f) {
  const all = Object.fromEntries(FEATURES.map(x => [x.key, S('ok')]));
  const meta = f.meta || {}; const why = (meta.reasons || []).find(r => r.blocks) || (meta.reasons || [])[0];
  const fromMeta = why ? { why: `${why.title}.`, fix: why.fix, link: why.link } : { why: 'Meta is blocking this number.', fix: 'Check the status on the Businesses page.', link: null };
  const metaS = (state, lead) => S(state, `${lead} ${fromMeta.why}`, fromMeta.fix, { link: fromMeta.link });

  // Set up first?
  if (!f.approvedTemplates) all['bulk-message'] = f.waitingTemplates
    ? S('setup', 'Your message templates are waiting for Meta.', 'Wait for Meta to approve one. Rarevo checks every 10 minutes.', { page: 'template-builder' })
    : S('setup', 'There is no approved message template.', 'Create a template and submit it to Meta.', { page: 'template-builder' });
  if (f.rejectedTemplates) all['template-builder'] = S('limited', `Meta rejected ${f.rejectedTemplates} template${f.rejectedTemplates === 1 ? '' : 's'}.`, 'Open it, read the reason, change the wording and submit it again.');
  else if (f.waitingTemplates) all['template-builder'] = S('ok', `${f.waitingTemplates} waiting for Meta to approve.`);
  if (!f.activeAutomations) all['chatbot-builder'] = S('setup', f.automations ? 'All automations are switched off.' : 'There is no automation yet.', f.automations ? 'Switch one on.' : 'Create one, or pick a ready-made one.');
  if (!f.activeAgents) all['ai-agent-builder'] = !f.aiModels
    ? S('setup', 'No AI key is connected.', 'Add an AI key in Integrations, then create an agent.')
    : S('setup', f.agents ? 'All AI agents are switched off.' : 'There is no AI agent yet.', f.agents ? 'Switch one on.' : 'Create an agent.');
  if (!f.activeFollowUps) all['follow-ups'] = S('setup', f.followUps ? 'All follow-ups are switched off.' : 'There is no follow-up yet.', f.followUps ? 'Switch one on.' : 'Create a follow-up.');
  if (!f.shopProducts && !f.shopSite) all.shop = S('setup', 'There are no products and no website yet.', 'Add a product, or type the website address in Shop, Set up.');
  else if (!f.shopUpi) all.shop = S('limited', 'Customers can order, but the payment QR needs a UPI ID.', 'Type the UPI ID in Shop, Set up.');
  if (!f.otpTemplate) all.integrations = S('setup', 'Website login codes need an approved template.', 'Add the Login code (OTP) template and submit it to Meta.', { page: 'template-builder' });
  else if (!f.otpConnected) all.integrations = S('setup', 'Website login codes are not switched on.', 'Open Integrations, WhatsApp login codes, and create a key.');

  // Something stops messages. This matters more than set-up, so it replaces it.
  const starts = ['bulk-message']; const talks = ['chats', 'support-desk', 'chatbot-builder', 'ai-agent-builder', 'follow-ups', 'bulk-message', 'shop'];
  const codes = (s) => { if (f.otpConnected || f.otpTemplate) all.integrations = s; };
  const everything = (s) => { talks.forEach(k => { all[k] = s; }); codes(s); };
  if (meta.level === 'partial') {
    starts.forEach(k => { all[k] = metaS('off', 'Broadcasts are blocked.'); });
    codes(metaS('off', 'Login codes are blocked. Google Sheets and AI keys still work.'));
    if (f.activeFollowUps) all['follow-ups'] = metaS('limited', 'Only messages within 24 hours of the customer writing are sent.');
    const freeGone = f.freeUsed != null && f.freeUsed >= RATES.freeReplies;
    if (freeGone) ['chats', 'support-desk', 'chatbot-builder', 'ai-agent-builder'].forEach(k => { all[k] = metaS('off', `The ${RATES.freeReplies.toLocaleString('en-IN')} free replies this month are used up.`); });
    else ['chats', 'support-desk'].forEach(k => { all[k] = S('ok', 'You can reply within 24 hours of the customer writing. Starting a new chat is blocked until the payment is fixed.'); });
  }
  if (f.dailyLimitReached) everything(S('off', 'Today\'s message limit for this business is used up.', 'It starts again at midnight. The Rarevo admin can raise the limit.'));
  if (meta.level === 'blocked') everything(metaS('off', 'No message can be sent.'));
  if (!f.connected) everything(S('off', 'No WhatsApp number is connected.', 'The Rarevo admin connects it: Businesses, menu, Connect WhatsApp.'));
  if (f.paused) everything(S('off', 'This business is paused.', 'The Rarevo admin can resume it on the Businesses page.'));
  return all;
}

async function optionStatus(features) {
  const bid = getBusinessId();
  const [{ rows: [b] }, { rows: [f] }, { rows: accs }, lim] = await Promise.all([
    runAsPlatform(() => pool.query('SELECT status FROM coexistence.businesses WHERE id = $1', [bid])),
    pool.query(`SELECT
      (SELECT COUNT(*)::int FROM coexistence.message_templates WHERE status = 'APPROVED' AND category <> 'AUTHENTICATION') AS "approvedTemplates",
      (SELECT COUNT(*)::int FROM coexistence.message_templates WHERE status = 'SUBMITTED') AS "waitingTemplates",
      (SELECT COUNT(*)::int FROM coexistence.message_templates WHERE status = 'REJECTED') AS "rejectedTemplates",
      EXISTS (SELECT 1 FROM coexistence.message_templates WHERE status = 'APPROVED' AND category = 'AUTHENTICATION') AS "otpTemplate",
      EXISTS (SELECT 1 FROM coexistence.otp_connections) AS "otpConnected",
      EXISTS (SELECT 1 FROM coexistence.shop_products WHERE in_stock) AS "shopProducts",
      EXISTS (SELECT 1 FROM coexistence.shop_connections WHERE site_url IS NOT NULL) AS "shopSite",
      EXISTS (SELECT 1 FROM coexistence.shop_connections WHERE upi_id IS NOT NULL) AS "shopUpi",
      (SELECT COUNT(*)::int FROM coexistence.chatbots) AS automations, (SELECT COUNT(*)::int FROM coexistence.chatbots WHERE status = 'active') AS "activeAutomations",
      (SELECT COUNT(*)::int FROM coexistence.agents) AS agents, (SELECT COUNT(*)::int FROM coexistence.agents WHERE is_active AND status = 'active') AS "activeAgents",
      (SELECT COUNT(*)::int FROM coexistence.ai_models) AS "aiModels",
      (SELECT COUNT(*)::int FROM coexistence.follow_up_sequences) AS "followUps", (SELECT COUNT(*)::int FROM coexistence.follow_up_sequences WHERE active) AS "activeFollowUps"`),
    pool.query('SELECT meta_status, meta_billing, meta_checked_at FROM coexistence.whatsapp_accounts WHERE is_active ORDER BY is_default DESC, id'),
    require('./messageSender').dailyLimitStatus().catch(() => ({ reached: false })),
  ]);
  const all = decide({ ...f, paused: b?.status === 'paused', connected: accs.length > 0, meta: accs[0]?.meta_status, freeUsed: accs[0]?.meta_billing?.freeReplies ?? null, dailyLimitReached: !!lim.reached });
  const on = featureSet(features);
  return { checkedAt: accs[0]?.meta_checked_at || null, options: FEATURES.filter(x => (on ? on.has(x.key) : !x.optIn)).map(x => ({ key: x.key, label: x.label, ...all[x.key] })) };
}

module.exports = { optionStatus, decide };
